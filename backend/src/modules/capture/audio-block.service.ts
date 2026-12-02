import { getPrisma, isSqliteDatabase } from '../../lib/prisma'
import { CONSULTATION_STATUS, normalizeConsultationStatus } from '../../lib/schedule'
import { addOutboxEvent, kickOutbox } from '../../platform/outbox/outbox'
import { JOB_TOPICS, type JobPayloads } from '../../platform/jobs/topics'
import type { JobContext } from '../../platform/jobs/queue'
import { publishConsultationEvent } from '../../platform/events/consultation-events'
import { readFullAudio, removeStoredAudio, saveAudioBlockFile, transcribeAudioBuffer } from '../../services/speech.service'
import { protectSensitiveText, revealSensitiveText } from '../../services/sensitive-data.service'
import { audioDeleteAtForUser, enqueuePendingAudioDeletion } from '../../services/retention.service'
import { ConsentRequiredError, assertDynamicRecordingConsent } from '../consultations/consultation-context'
import { announceNewSegments, insertTranscriptSegment } from '../consultations/transcript'
import {
  AUDIO_BLOCK_LIMITS,
  AudioBlockMetadata,
  clampSpokenAt,
  selectAppendableBlocks,
  sha256Hex,
} from './audio-blocks'

export class AudioBlockConflictError extends Error {
  statusCode = 409
  code = 'AUDIO_BLOCK_CONFLICT'
}

export class AudioBlockIntegrityError extends Error {
  statusCode = 422
  code = 'AUDIO_BLOCK_INTEGRITY'
}

export class AudioBlockTooLargeError extends Error {
  statusCode = 413
  code = 'AUDIO_BLOCK_TOO_LARGE'
}

const blockSummarySelect = {
  id: true,
  captureSessionId: true,
  sequence: true,
  status: true,
  sha256: true,
  appendedAt: true,
} as const

export function publicBlock(block: { id: string; captureSessionId: string; sequence: number; status: string }) {
  return { id: block.id, captureSessionId: block.captureSessionId, sequence: block.sequence, status: block.status }
}

function prismaErrorCode(error: unknown) {
  return typeof error === 'object' && error && 'code' in error
    ? String((error as { code?: unknown }).code)
    : ''
}

async function findExistingBlock(consultationId: string, metadata: AudioBlockMetadata) {
  return getPrisma().audioBlock.findUnique({
    where: {
      consultationId_captureSessionId_sequence: {
        consultationId,
        captureSessionId: metadata.captureSessionId,
        sequence: metadata.sequence,
      },
    },
    select: blockSummarySelect,
  })
}

function resolveDuplicate(
  existing: NonNullable<Awaited<ReturnType<typeof findExistingBlock>>>,
  sha256: string
) {
  if (existing.sha256 !== sha256) {
    throw new AudioBlockConflictError('Já existe outro áudio com esta posição na gravação')
  }
  return { block: publicBlock(existing), duplicate: true }
}

/**
 * Recebe um bloco: confere o hash, grava em disco com fsync e so entao registra o
 * bloco e a tarefa de transcricao na mesma transacao. Reenvio do mesmo bloco (mesmo
 * hash) devolve o registro existente; nada e gravado duas vezes.
 */
export async function receiveAudioBlock(input: {
  consultationId: string
  userId: string
  consultationStartedAt: Date | null
  metadata: AudioBlockMetadata
  audio: Buffer
  receivedAt?: Date
}) {
  const { metadata } = input
  if (!input.audio.length) throw new AudioBlockIntegrityError('O bloco de áudio chegou vazio')
  if (input.audio.length > AUDIO_BLOCK_LIMITS.maxBytes) {
    throw new AudioBlockTooLargeError('O bloco de áudio excede o tamanho permitido')
  }
  const actualHash = sha256Hex(input.audio)
  if (actualHash !== metadata.sha256) {
    throw new AudioBlockIntegrityError('O bloco chegou diferente do que foi gravado e será reenviado')
  }

  const existing = await findExistingBlock(input.consultationId, metadata)
  if (existing) return resolveDuplicate(existing, actualHash)

  const receivedAt = input.receivedAt || new Date()
  const saved = await saveAudioBlockFile(
    input.consultationId,
    metadata.captureSessionId,
    metadata.sequence,
    input.audio,
    metadata.mimeType
  )
  const deleteAt = await audioDeleteAtForUser(input.userId, receivedAt)

  try {
    const block = await getPrisma().$transaction(async (tx) => {
      const created = await tx.audioBlock.create({
        data: {
          consultationId: input.consultationId,
          captureSessionId: metadata.captureSessionId,
          sessionStartedAt: metadata.sessionStartedAt,
          sequence: metadata.sequence,
          startOffsetMs: metadata.startOffsetMs,
          durationMs: metadata.durationMs,
          mimeType: metadata.mimeType,
          sizeBytes: input.audio.length,
          sha256: actualHash,
          storagePath: saved.filePath,
          encrypted: saved.encrypted,
          deleteAt,
          createdAt: receivedAt,
        },
        select: blockSummarySelect,
      })
      await addOutboxEvent(tx, JOB_TOPICS.transcribeAudioBlock, {
        blockId: created.id,
        consultationId: input.consultationId,
        userId: input.userId,
      }, { aggregateId: input.consultationId, singletonKey: created.id })
      return created
    })
    kickOutbox()
    await publishConsultationEvent({
      consultationId: input.consultationId,
      userId: input.userId,
      type: 'bloco.recebido',
      data: { sequencia: block.sequence },
    })
    return { block: publicBlock(block), duplicate: false }
  } catch (error) {
    // O arquivo novo nao ficou associado a nenhum bloco: sai do disco.
    await enqueuePendingAudioDeletion({
      filePath: saved.filePath,
      userId: input.userId,
      consultationId: input.consultationId,
      reason: 'Bloco de audio nao registrado no banco',
    }).catch(() => removeStoredAudio(saved.filePath).catch(() => undefined))
    if (prismaErrorCode(error) === 'P2002') {
      const concurrent = await findExistingBlock(input.consultationId, metadata)
      if (concurrent) return resolveDuplicate(concurrent, actualHash)
    }
    throw error
  }
}

async function settleBlock(
  blockId: string,
  data: { status: 'transcrito' | 'sem_fala' | 'falhou'; transcriptText?: string | null; lastError?: string | null; model?: string }
) {
  await getPrisma().audioBlock.update({
    where: { id: blockId },
    data: {
      status: data.status,
      transcriptText: data.transcriptText ?? null,
      transcriptModel: data.model ?? null,
      lastError: data.lastError ?? null,
      attempts: { increment: 1 },
    },
  })
}

/**
 * Tarefa do worker: transcreve um bloco e anexa os blocos prontos na ordem. Repetir
 * a tarefa e seguro: bloco ja resolvido so dispara a anexacao.
 */
export async function handleTranscribeAudioBlockJob(
  payload: JobPayloads[typeof JOB_TOPICS.transcribeAudioBlock],
  context: JobContext
) {
  const prisma = getPrisma()
  const block = await prisma.audioBlock.findUnique({
    where: { id: payload.blockId },
    include: { consultation: { select: { id: true, userId: true } } },
  })
  if (!block || block.consultationId !== payload.consultationId || block.consultation.userId !== payload.userId) {
    return
  }

  if (block.status === 'armazenado') {
    try {
      await assertDynamicRecordingConsent(block.consultationId, payload.userId)
    } catch (error) {
      if (!(error instanceof ConsentRequiredError)) throw error
      // Consentimento retirado depois da gravacao: o audio fica guardado, mas nao
      // vai para a IA.
      await settleBlock(block.id, { status: 'falhou', lastError: 'Consentimento de transcrição/IA não vigente' })
    }
  }

  const current = await prisma.audioBlock.findUniqueOrThrow({ where: { id: block.id } })
  if (current.status === 'armazenado') {
    try {
      const audio = await readFullAudio(current.storagePath)
      if (sha256Hex(audio) !== current.sha256) {
        await settleBlock(current.id, { status: 'falhou', lastError: 'Arquivo do bloco não confere com o hash gravado' })
      } else {
        const text = (await transcribeAudioBuffer(audio, current.mimeType)).trim()
        await settleBlock(current.id, text
          ? {
              status: 'transcrito',
              transcriptText: protectSensitiveText(text),
              model: process.env.OPENAI_TRANSCRIPTION_MODEL || undefined,
            }
          : { status: 'sem_fala' })
        await publishConsultationEvent({
          consultationId: current.consultationId,
          userId: payload.userId,
          type: 'bloco.transcrito',
          data: { sequencia: current.sequence, comFala: Boolean(text) },
        })
      }
    } catch (error) {
      const lastAttempt = context.retryCount >= context.retryLimit
      if (!lastAttempt) {
        await prisma.audioBlock.update({
          where: { id: current.id },
          data: {
            attempts: { increment: 1 },
            lastError: error instanceof Error ? error.message.slice(0, 300) : 'Falha na transcrição',
          },
        })
        throw error
      }
      await settleBlock(current.id, {
        status: 'falhou',
        lastError: error instanceof Error ? error.message.slice(0, 300) : 'Falha na transcrição',
      })
      await publishConsultationEvent({
        consultationId: current.consultationId,
        userId: payload.userId,
        type: 'bloco.falhou',
        data: { sequencia: current.sequence },
      })
    }
  }

  await appendReadyAudioBlocks(block.consultationId, payload.userId)
}

/**
 * Anexa a transcricao dos blocos prontos, em ordem, com a consulta travada para que
 * dois workers nao anexem o mesmo trecho. Depois que a consulta saiu do andamento,
 * o texto atrasado nao entra no prontuario: o bloco fica marcado como "atrasado".
 */
export async function appendReadyAudioBlocks(consultationId: string, userId: string, now = new Date()) {
  const prisma = getPrisma()
  const appendedSequences = await prisma.$transaction(async (tx) => {
    if (!isSqliteDatabase()) {
      await tx.$executeRaw`SELECT 1 FROM "Consultation" WHERE "id" = ${consultationId} FOR UPDATE`
    }
    const consultation = await tx.consultation.findUnique({
      where: { id: consultationId },
      select: { id: true, userId: true, status: true, startedAt: true },
    })
    if (!consultation || consultation.userId !== userId) return []
    const inProgress = normalizeConsultationStatus(consultation.status) === CONSULTATION_STATUS.IN_PROGRESS

    const blocks = await tx.audioBlock.findMany({
      where: { consultationId },
      select: {
        id: true,
        captureSessionId: true,
        sessionStartedAt: true,
        sequence: true,
        status: true,
        appendedAt: true,
        createdAt: true,
        startOffsetMs: true,
        durationMs: true,
        transcriptText: true,
      },
    })
    const ready = selectAppendableBlocks(blocks, now)
    const byId = new Map(blocks.map((block) => [block.id, block]))
    const sequences: number[] = []
    for (const candidate of ready) {
      const block = byId.get(candidate.id)!
      let segmentId: string | null = null
      let status = block.status
      if (block.status === 'transcrito' && block.transcriptText) {
        if (!inProgress) {
          status = 'atrasado'
        } else {
          const spokenAt = clampSpokenAt({
            sessionStartedAt: block.sessionStartedAt,
            startOffsetMs: block.startOffsetMs,
            consultationStartedAt: consultation.startedAt,
            receivedAt: block.createdAt,
          })
          const result = await insertTranscriptSegment(tx, {
            consultationId,
            userId,
            itemId: `bloco:${block.id}`,
            text: revealSensitiveText(block.transcriptText),
            source: 'bloco_audio',
            kind: 'completed',
            payload: JSON.stringify({
              startMs: block.startOffsetMs,
              endMs: block.startOffsetMs + block.durationMs,
              spokenAt: spokenAt.toISOString(),
              captureSessionId: block.captureSessionId,
              blockSequence: block.sequence,
            }),
          })
          if (result.segment) {
            segmentId = result.segment.id
            sequences.push(result.segment.sequence)
          }
        }
      }
      await tx.audioBlock.update({
        where: { id: block.id },
        data: {
          appendedAt: now,
          segmentId,
          status,
          // O texto ja esta no segmento: nao manter uma segunda copia no bloco.
          ...(segmentId ? { transcriptText: null } : {}),
        },
      })
    }
    return sequences
  }, { timeout: 30_000 })

  await announceNewSegments(consultationId, userId, appendedSequences)
  return appendedSequences
}

/**
 * Varredura periodica: blocos resolvidos que ficaram esperando um bloco que nunca
 * chegou (buraco na sequencia) sao anexados depois do tempo de espera.
 */
export async function sweepStalledAudioBlocks(now = new Date()) {
  const stalled = await getPrisma().audioBlock.findMany({
    where: {
      appendedAt: null,
      status: { in: ['transcrito', 'sem_fala', 'falhou'] },
      updatedAt: { lte: new Date(now.getTime() - AUDIO_BLOCK_LIMITS.gapWaitMs) },
    },
    select: { consultationId: true, consultation: { select: { userId: true } } },
    distinct: ['consultationId'],
    take: 50,
  })
  for (const item of stalled) {
    if (item.consultation.userId) {
      await appendReadyAudioBlocks(item.consultationId, item.consultation.userId, now)
    }
  }
}

/** Situacao da captura para a tela e para as travas de evolucao/finalizacao. */
export async function audioCaptureStatus(consultationId: string) {
  const groups = await getPrisma().audioBlock.groupBy({
    by: ['status'],
    where: { consultationId },
    _count: { _all: true },
  })
  const pending = await getPrisma().audioBlock.count({ where: { consultationId, appendedAt: null } })
  const count = (status: string) => groups.find((group) => group.status === status)?._count._all || 0
  return {
    blocos: groups.reduce((total, group) => total + group._count._all, 0),
    pendentes: pending,
    falhas: count('falhou'),
    atrasados: count('atrasado'),
  }
}
