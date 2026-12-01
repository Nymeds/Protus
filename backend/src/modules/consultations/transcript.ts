import type { Prisma } from '@prisma/client'
import { addOutboxEvent, kickOutbox } from '../../platform/outbox/outbox'
import { JOB_TOPICS } from '../../platform/jobs/topics'
import { publishConsultationEvent } from '../../platform/events/consultation-events'

export interface NewTranscriptSegment {
  consultationId: string
  userId: string
  itemId: string
  text: string
  source: string
  kind: string
  payload?: string
}

export interface AppendedTranscriptSegment {
  appendedText: string
  fullTranscript: string | null
  segment: { id: string; sequence: number } | null
}

/**
 * Grava um segmento confirmado na proxima posicao da transcricao, sem duplicar
 * (itemId unico por consulta), e registra na outbox a interpretacao incremental.
 * Roda dentro da transacao de quem anexa (hoje, a anexacao dos blocos de audio).
 */
export async function insertTranscriptSegment(
  tx: Prisma.TransactionClient,
  input: NewTranscriptSegment
): Promise<AppendedTranscriptSegment> {
  const consultation = await tx.consultation.findUnique({
    where: { id: input.consultationId },
    select: { transcript: true },
  })
  if (!consultation) throw new Error('Consulta não encontrada')

  const existingSegment = await tx.consultationTranscriptSegment.findUnique({
    where: {
      consultationId_itemId: {
        consultationId: input.consultationId,
        itemId: input.itemId,
      },
    },
    select: { id: true },
  })
  if (existingSegment) {
    return { appendedText: '', fullTranscript: consultation.transcript || null, segment: null }
  }

  const aggregate = await tx.consultationTranscriptSegment.aggregate({
    where: { consultationId: input.consultationId },
    _max: { sequence: true },
  })
  const segment = await tx.consultationTranscriptSegment.create({
    data: {
      consultationId: input.consultationId,
      itemId: input.itemId,
      sequence: (aggregate._max.sequence || 0) + 1,
      text: input.text,
      source: input.source,
      kind: input.kind,
      payload: input.payload || null,
    },
    select: { id: true, sequence: true },
  })

  const previousTranscript = consultation.transcript || ''
  const fullTranscript = previousTranscript ? `${previousTranscript} ${input.text}` : input.text
  await tx.consultation.update({
    where: { id: input.consultationId },
    data: { transcript: fullTranscript },
  })

  await addOutboxEvent(tx, JOB_TOPICS.interpretConsultation, {
    consultationId: input.consultationId,
    userId: input.userId,
  }, {
    aggregateId: input.consultationId,
    singletonKey: input.consultationId,
  })

  return { appendedText: input.text, fullTranscript, segment }
}

/** Depois do commit: acorda o despachante da outbox e avisa o navegador. */
export async function announceNewSegments(consultationId: string, userId: string, sequences: number[]) {
  if (!sequences.length) return
  kickOutbox()
  await publishConsultationEvent({
    consultationId,
    userId,
    type: 'segmentos.novos',
    data: { ultimaSequencia: Math.max(...sequences), quantidade: sequences.length },
  })
}
