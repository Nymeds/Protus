import {
  openaiDiarizationProvider,
  openaiLlmProvider,
  openaiSpeechProvider,
} from './openai.provider'
import type { DiarizationProvider, LlmProvider, SpeechProvider } from './types'

export * from './types'

const LLM_PROVIDERS: Record<string, LlmProvider> = { openai: openaiLlmProvider }
const SPEECH_PROVIDERS: Record<string, SpeechProvider> = { openai: openaiSpeechProvider }
const DIARIZATION_PROVIDERS: Record<string, DiarizationProvider> = { openai: openaiDiarizationProvider }

function pick<T>(kind: string, registry: Record<string, T>, configured: string | undefined): T {
  const name = (configured || 'openai').trim().toLowerCase()
  const provider = registry[name]
  if (!provider) {
    throw new Error(
      `Fornecedor de ${kind} desconhecido: "${name}". Disponiveis: ${Object.keys(registry).join(', ')}`
    )
  }
  return provider
}

/**
 * Fornecedores ativos, escolhidos por AI_LLM_PROVIDER, AI_SPEECH_PROVIDER e
 * AI_DIARIZATION_PROVIDER (padrao: openai). Resolvidos a cada chamada para que
 * testes e avaliacoes possam trocar o fornecedor pela variavel de ambiente.
 */
export const aiProviders = {
  llm: (): LlmProvider => pick('linguagem', LLM_PROVIDERS, process.env.AI_LLM_PROVIDER),
  speech: (): SpeechProvider => pick('transcricao', SPEECH_PROVIDERS, process.env.AI_SPEECH_PROVIDER),
  diarization: (): DiarizationProvider =>
    pick('diarizacao', DIARIZATION_PROVIDERS, process.env.AI_DIARIZATION_PROVIDER),
}
