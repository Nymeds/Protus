import { FastifyReply, FastifyRequest } from 'fastify'
import { getPrisma } from '../../lib/prisma'
import { CONSULTATION_STATUS, normalizeConsultationStatus } from '../../lib/schedule'
import {
  consultationEventHub,
  formatSseMessage,
} from '../../platform/events/consultation-events'
import { assertDynamicRecordingConsent } from '../consultations/consultation-context'
import { AUDIO_BLOCK_LIMITS, AudioBlockValidationError, parseAudioBlockMetadata } from './audio-blocks'
import { audioCaptureStatus, receiveAudioBlock } from './audio-block.service'

const SSE_HEARTBEAT_MS = 25_000

async function findOwnedConsultationSummary(id: string, userId: string) {
  return getPrisma().consultation.findFirst({
    where: { id, userId },
    select: { id: true, status: true, startedAt: true },
  })
}

function fieldValue(field: unknown): unknown {
  if (Array.isArray(field)) return fieldValue(field[0])
  if (field && typeof field === 'object' && 'value' in field) return (field as { value: unknown }).value
  return undefined
}

/**
 * POST /api/consultations/:id/audio-blocks (multipart): um bloco da gravacao. A
 * resposta 201 so sai depois do bloco gravado em disco e registrado; o navegador
 * mantem o bloco na fila de envio ate receber essa confirmacao.
 */
export async function uploadAudioBlock(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const consultation = await findOwnedConsultationSummary(req.params.id, req.authUser!.id)
  if (!consultation) return reply.status(404).send({ error: 'Consulta não encontrada' })
  if (normalizeConsultationStatus(consultation.status) !== CONSULTATION_STATUS.IN_PROGRESS) {
    return reply.status(409).send({
      error: 'A gravação só é aceita durante uma consulta em andamento',
      code: 'CONSULTATION_NOT_IN_PROGRESS',
    })
  }
  await assertDynamicRecordingConsent(consultation.id, req.authUser!.id)

  const file = await req.file({ limits: { fileSize: AUDIO_BLOCK_LIMITS.maxBytes, files: 1 } })
  if (!file) return reply.status(400).send({ error: 'Nenhum bloco de áudio recebido' })
  const fields = Object.fromEntries(
    Object.entries(file.fields).map(([key, value]) => [key, fieldValue(value)])
  )

  let metadata
  try {
    metadata = parseAudioBlockMetadata(fields, file.mimetype)
  } catch (error) {
    if (error instanceof AudioBlockValidationError) {
      return reply.status(400).send({ error: error.message, code: 'AUDIO_BLOCK_INVALID' })
    }
    throw error
  }

  const audio = await file.toBuffer()
  const result = await receiveAudioBlock({
    consultationId: consultation.id,
    userId: req.authUser!.id,
    consultationStartedAt: consultation.startedAt,
    metadata,
    audio,
  })
  return reply.status(result.duplicate ? 200 : 201).send(result)
}

/** GET /api/consultations/:id/capture: situacao dos blocos (sem conteudo). */
export async function getCaptureStatus(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const consultation = await findOwnedConsultationSummary(req.params.id, req.authUser!.id)
  if (!consultation) return reply.status(404).send({ error: 'Consulta não encontrada' })
  return reply.send(await audioCaptureStatus(consultation.id))
}

/**
 * GET /api/consultations/:id/events: avisos ao vivo (Server-Sent Events) para o dono
 * da consulta. Cada aviso diz o que mudou; a tela busca o estado pelas rotas normais.
 */
export async function streamConsultationEvents(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const userId = req.authUser!.id
  const consultation = await findOwnedConsultationSummary(req.params.id, userId)
  if (!consultation) return reply.status(404).send({ error: 'Consulta não encontrada' })

  reply.hijack()
  const raw = reply.raw
  const headers: Record<string, string | number | string[]> = {}
  for (const [key, value] of Object.entries(reply.getHeaders())) {
    if (value !== undefined) headers[key] = value as string | number | string[]
  }
  raw.writeHead(200, {
    ...headers,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  raw.write('retry: 3000\n\n')
  raw.write(formatSseMessage('pronto', { consultationId: consultation.id }))

  const unsubscribe = consultationEventHub.subscribe(consultation.id, (event) => {
    if (event.userId !== userId) return
    raw.write(formatSseMessage(event.type, { type: event.type, data: event.data || {}, at: event.at }))
  })
  const heartbeat = setInterval(() => raw.write(': ping\n\n'), SSE_HEARTBEAT_MS)
  heartbeat.unref?.()

  const close = () => {
    clearInterval(heartbeat)
    unsubscribe()
  }
  req.raw.on('close', close)
  raw.on('error', close)
}
