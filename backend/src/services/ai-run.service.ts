import { getPrisma } from '../lib/prisma'

/**
 * Registro de cada execucao de IA: modelo, versao do prompt, consumo, latencia
 * e o resultado da validacao. Nunca guarda texto clinico (prompt, transcricao
 * ou resposta); serve para avaliacao, depuracao, custo e para o registro de uso
 * de IA exigido pela Resolucao CFM 2.454/2026.
 */

export type AiRunOperation =
  | 'extracao_incremental'
  | 'extracao_revisao_final'
  | 'topicos_conversa'
  | 'evolucao_clinica'
  | 'verificacao_semantica'
  | 'resumo_longitudinal'
  | 'papeis_voz'
  | 'diarizacao_texto'

export interface AiRunContext {
  operation: AiRunOperation
  promptVersion: string
  ownerId: string
  consultationId?: string | null
}

export interface AiRunEntry extends AiRunContext {
  model: string
  reasoningEffort: string | null
  status: 'ok' | 'erro'
  responseId: string | null
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  latencyMs: number
  errorMessage: string | null
}

export interface AiRunOutcome {
  acceptedCount: number
  riskAlertCount?: number
  /** Contagem por tipo de quarentena, por exemplo { sem_evidencia: 2 }. */
  rejectedByKind: Record<string, number>
}

const MAX_ERROR_LENGTH = 300

export function summarizeAiRunError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_LENGTH) || 'Erro desconhecido'
}

export function countByKind(items: Array<{ kind: string }>) {
  const counts: Record<string, number> = {}
  for (const item of items) counts[item.kind] = (counts[item.kind] || 0) + 1
  return counts
}

async function recordInDatabase(entry: AiRunEntry): Promise<string | null> {
  const run = await getPrisma().aiRun.create({
    data: {
      userId: entry.ownerId,
      consultationId: entry.consultationId || null,
      operation: entry.operation,
      promptVersion: entry.promptVersion,
      model: entry.model,
      reasoningEffort: entry.reasoningEffort,
      status: entry.status,
      responseId: entry.responseId,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      cachedTokens: entry.cachedTokens,
      latencyMs: entry.latencyMs,
      errorMessage: entry.errorMessage,
    },
    select: { id: true },
  })
  return run.id
}

async function annotateInDatabase(runId: string, outcome: AiRunOutcome) {
  await getPrisma().aiRun.update({
    where: { id: runId },
    data: {
      acceptedCount: outcome.acceptedCount,
      riskAlertCount: outcome.riskAlertCount ?? 0,
      rejectedByKindJson: JSON.stringify(outcome.rejectedByKind),
    },
  })
}

/**
 * Ponto de troca: testes substituem `record`/`annotate` para nao tocar no banco.
 */
export const aiRunRecorder = {
  record: recordInDatabase as (entry: AiRunEntry) => Promise<string | null>,
  annotate: annotateInDatabase as (runId: string, outcome: AiRunOutcome) => Promise<void>,
}

/** Falha no registro nunca interrompe o atendimento. */
export async function recordAiRun(entry: AiRunEntry): Promise<string | null> {
  try {
    return await aiRunRecorder.record(entry)
  } catch (error) {
    console.warn('[ai-run] Nao foi possivel registrar a execucao da IA:', summarizeAiRunError(error))
    return null
  }
}

export async function recordAiRunOutcome(runId: string | null | undefined, outcome: AiRunOutcome) {
  if (!runId) return
  try {
    await aiRunRecorder.annotate(runId, outcome)
  } catch (error) {
    console.warn('[ai-run] Nao foi possivel registrar o resultado da execucao:', summarizeAiRunError(error))
  }
}
