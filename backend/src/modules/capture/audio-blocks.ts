/**
 * Regras puras da captura em blocos (sem banco), testadas isoladamente.
 */
import { createHash } from 'crypto'

export const AUDIO_BLOCK_LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxDurationMs: 60_000,
  maxSequence: 100_000,
  /** Tempo que um bloco faltante segura os seguintes antes de ser dado como perdido. */
  gapWaitMs: 45_000,
} as const

export const AUDIO_BLOCK_MIME_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4'] as const

export interface AudioBlockMetadata {
  captureSessionId: string
  sessionStartedAt: Date
  sequence: number
  startOffsetMs: number
  durationMs: number
  sha256: string
  mimeType: string
}

export class AudioBlockValidationError extends Error {
  statusCode = 400
  constructor(message: string) {
    super(message)
    this.name = 'AudioBlockValidationError'
  }
}

function integer(value: unknown, field: string, min: number, max: number) {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').trim())
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new AudioBlockValidationError(`Campo ${field} do bloco de áudio inválido`)
  }
  return parsed
}

/** Valida os campos enviados junto com o arquivo do bloco. */
export function parseAudioBlockMetadata(
  fields: Record<string, unknown>,
  mimeType: string | undefined,
  now = new Date()
): AudioBlockMetadata {
  const captureSessionId = String(fields.captureSessionId ?? '').trim()
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(captureSessionId)) {
    throw new AudioBlockValidationError('Identificador da gravação inválido')
  }
  const sessionStartedAt = new Date(String(fields.sessionStartedAt ?? ''))
  if (!Number.isFinite(sessionStartedAt.getTime())) {
    throw new AudioBlockValidationError('Início da gravação inválido')
  }
  // Relogio do navegador adiantado alguns minutos e aceitavel; um dia nao.
  if (sessionStartedAt.getTime() > now.getTime() + 10 * 60_000) {
    throw new AudioBlockValidationError('Início da gravação no futuro')
  }
  const sha256 = String(fields.sha256 ?? '').trim().toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    throw new AudioBlockValidationError('Hash SHA-256 do bloco inválido')
  }
  const baseMime = (mimeType || '').split(';')[0].trim().toLowerCase()
  if (!AUDIO_BLOCK_MIME_TYPES.includes(baseMime as (typeof AUDIO_BLOCK_MIME_TYPES)[number])) {
    throw new AudioBlockValidationError('Formato de áudio não suportado')
  }
  return {
    captureSessionId,
    sessionStartedAt,
    sequence: integer(fields.sequence, 'sequence', 1, AUDIO_BLOCK_LIMITS.maxSequence),
    startOffsetMs: integer(fields.startOffsetMs, 'startOffsetMs', 0, 24 * 60 * 60_000),
    durationMs: integer(fields.durationMs, 'durationMs', 1, AUDIO_BLOCK_LIMITS.maxDurationMs),
    sha256,
    mimeType: mimeType || baseMime,
  }
}

export function sha256Hex(buffer: Buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

/**
 * Instante da fala para a linha do tempo de consentimento: o relogio do navegador
 * so e aceito entre o inicio da consulta e o recebimento do bloco pelo servidor.
 */
export function clampSpokenAt(input: {
  sessionStartedAt: Date
  startOffsetMs: number
  consultationStartedAt: Date | null
  receivedAt: Date
}) {
  const claimed = input.sessionStartedAt.getTime() + input.startOffsetMs
  const lower = input.consultationStartedAt?.getTime() ?? Number.NEGATIVE_INFINITY
  const upper = input.receivedAt.getTime()
  return new Date(Math.min(Math.max(claimed, lower), upper))
}

export interface AppendCandidate {
  id: string
  captureSessionId: string
  sessionStartedAt: Date
  sequence: number
  status: string
  appendedAt: Date | null
  createdAt: Date
}

/** Estados em que o bloco ja tem destino definido (texto, silencio ou falha). */
const SETTLED_STATUSES = new Set(['transcrito', 'sem_fala', 'falhou'])

/**
 * Escolhe, em ordem de gravacao, os blocos que ja podem virar transcricao. Para no
 * primeiro bloco ainda sem destino, para que o texto nunca saia fora de ordem.
 * Um numero faltando na sessao segura os seguintes por `gapWaitMs` (o envio pode
 * estar sendo repetido); depois disso o buraco e aceito e a fila anda.
 */
export function selectAppendableBlocks(
  blocks: AppendCandidate[],
  now: Date,
  gapWaitMs: number = AUDIO_BLOCK_LIMITS.gapWaitMs
): AppendCandidate[] {
  // A sessão vale pelo seu início mais antigo: um bloco com relógio diferente não pode
  // tirar a sessão de ordem nem separá-la em duas.
  const sessionStart = new Map<string, number>()
  for (const block of blocks) {
    const current = sessionStart.get(block.captureSessionId)
    const value = block.sessionStartedAt.getTime()
    if (current === undefined || value < current) sessionStart.set(block.captureSessionId, value)
  }
  const ordered = [...blocks].sort((a, b) =>
    sessionStart.get(a.captureSessionId)! - sessionStart.get(b.captureSessionId)! ||
    a.captureSessionId.localeCompare(b.captureSessionId) ||
    a.sequence - b.sequence
  )
  const selected: AppendCandidate[] = []
  let currentSession: string | null = null
  let previousSequence = 0
  for (const block of ordered) {
    if (block.captureSessionId !== currentSession) {
      currentSession = block.captureSessionId
      previousSequence = 0
    }
    const hasGap = block.sequence !== previousSequence + 1
    if (hasGap && now.getTime() - block.createdAt.getTime() < gapWaitMs) break
    previousSequence = block.sequence
    if (block.appendedAt) continue
    if (!SETTLED_STATUSES.has(block.status)) break
    selected.push(block)
  }
  return selected
}
