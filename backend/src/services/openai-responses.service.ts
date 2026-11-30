import { recordAiRun, summarizeAiRunError } from './ai-run.service'
import {
  aiProviders,
  StructuredResponseOptions,
  StructuredResponseResult,
} from './ai/providers'

export type {
  StructuredResponseOptions,
  StructuredResponseResult,
  StructuredResponseUsage,
} from './ai/providers'

/**
 * Chamada estruturada a um modelo de linguagem, independente de fornecedor.
 * O fornecedor vem de AI_LLM_PROVIDER (padrao: openai); quando `telemetry` e
 * informado, a execucao fica registrada em AiRun.
 */

/**
 * Ponto unico de troca da implementacao. Testes substituem `create` para
 * simular a resposta da IA sem rede.
 */
export const structuredResponses = {
  create: <T>(options: StructuredResponseOptions): Promise<StructuredResponseResult<T>> =>
    aiProviders.llm().createStructured<T>(options),
}

export async function createStructuredResponse<T>(
  options: StructuredResponseOptions
): Promise<StructuredResponseResult<T>> {
  if (!options.telemetry) return structuredResponses.create<T>(options)

  const startedAt = Date.now()
  const base = {
    ...options.telemetry,
    model: options.model,
    reasoningEffort: options.reasoningEffort,
  }
  try {
    const result = await structuredResponses.create<T>(options)
    const aiRunId = await recordAiRun({
      ...base,
      model: result.usage.model || options.model,
      status: 'ok',
      responseId: result.responseId || null,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cachedTokens: result.usage.cachedTokens,
      latencyMs: Date.now() - startedAt,
      errorMessage: null,
    })
    return { ...result, aiRunId }
  } catch (error) {
    await recordAiRun({
      ...base,
      status: 'erro',
      responseId: null,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      latencyMs: Date.now() - startedAt,
      errorMessage: summarizeAiRunError(error),
    })
    throw error
  }
}
