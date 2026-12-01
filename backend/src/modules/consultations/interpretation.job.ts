import { CONSULTATION_STATUS, normalizeConsultationStatus } from '../../lib/schedule'
import { publishConsultationEvent } from '../../platform/events/consultation-events'
import type { JobContext } from '../../platform/jobs/queue'
import type { JobPayloads, JOB_TOPICS } from '../../platform/jobs/topics'
import {
  ConsentRequiredError,
  RetentionExpiredError,
  assertDynamicRecordingConsent,
  findOwnedConsultation,
} from './consultation-context'
import { runDynamicInterpretation } from './interpretation'

/** Outra rodada ainda segura a posse da interpretacao: o pg-boss tenta de novo. */
export class InterpretationBusyError extends Error {
  constructor() {
    super('Interpretacao em andamento para esta consulta')
    this.name = 'InterpretationBusyError'
  }
}

/**
 * Tarefa do worker: interpreta os segmentos novos de uma consulta em andamento.
 * As mesmas travas da rota valem aqui (dono, consulta em andamento, consentimento,
 * documento disponivel); a posse e o cursor em ConsultationAiState tornam a tarefa
 * idempotente quando repetida.
 */
export async function handleInterpretConsultationJob(
  payload: JobPayloads[typeof JOB_TOPICS.interpretConsultation],
  context: JobContext
) {
  const { consultationId, userId } = payload
  const consultation = await findOwnedConsultation(consultationId, userId)
  if (!consultation?.formTemplateVersionId) return
  if (normalizeConsultationStatus(consultation.status) !== CONSULTATION_STATUS.IN_PROGRESS) return
  if (!consultation.transcript?.trim()) return

  try {
    await assertDynamicRecordingConsent(consultation.id, userId)
  } catch (error) {
    // Sem consentimento vigente a IA nao le a consulta. Nao ha o que repetir.
    if (error instanceof ConsentRequiredError || error instanceof RetentionExpiredError) return
    throw error
  }

  await publishConsultationEvent({ consultationId, userId, type: 'interpretacao.iniciada' })
  try {
    const result = await runDynamicInterpretation({ consultation, ownerId: userId })
    if (result.processing) throw new InterpretationBusyError()
    await publishConsultationEvent({
      consultationId,
      userId,
      type: 'interpretacao.concluida',
      data: {
        campos: result.updates.length,
        revisao: result.quarantine.length,
        alertas: result.riskAlerts.length,
        ateSequencia: result.processedThroughSequence,
      },
    })
  } catch (error) {
    const lastAttempt = context.retryCount >= context.retryLimit
    await publishConsultationEvent({
      consultationId,
      userId,
      // Ocupada nao e falha: a proxima tentativa (ou a rodada que segura a posse)
      // processa os mesmos segmentos. O aviso so encerra o indicador de "lendo".
      type: error instanceof InterpretationBusyError && !lastAttempt
        ? 'interpretacao.concluida'
        : 'interpretacao.falhou',
      data: error instanceof InterpretationBusyError && !lastAttempt
        ? { adiada: true }
        : { definitiva: lastAttempt },
    })
    throw error
  }
}
