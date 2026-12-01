import type { AiRunContext } from '../../ai-run.service'

/**
 * Contratos neutros de fornecedor. O resto do backend fala com estes tipos;
 * trocar OpenAI por outro fornecedor (ou testar dois lado a lado) exige apenas
 * uma nova implementacao registrada em ./index.ts.
 */

export type ReasoningEffort = 'low' | 'medium' | 'high'

export interface StructuredResponseUsage {
  model: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  cachedTokens: number
}

export interface StructuredResponseResult<T> {
  data: T
  usage: StructuredResponseUsage
  responseId: string
  /** Id do registro em AiRun, quando a chamada informou `telemetry`. */
  aiRunId?: string | null
}

export interface StructuredResponseOptions {
  model: string
  reasoningEffort: ReasoningEffort
  instructions: string
  input: unknown
  schemaName: string
  schemaDescription: string
  schema: Record<string, unknown>
  maxOutputTokens: number
  promptCacheKey?: string
  safetyIdentifier?: string
  /** Quando presente, a execucao e registrada em AiRun (somente metadados). */
  telemetry?: AiRunContext
}

/** Modelo de linguagem com saida JSON validada por schema estrito. */
export interface LlmProvider {
  name: string
  createStructured<T>(options: StructuredResponseOptions): Promise<StructuredResponseResult<T>>
}

export interface SpeechSegment {
  text: string
  startMs?: number
  endMs?: number
  /**
   * Metricas de confianca quando o modelo as fornece (hoje, apenas whisper-1).
   * Servem ao filtro de alucinacao em speech.service.ts.
   */
  metrics?: {
    avgLogprob?: number
    noSpeechProb?: number
    compressionRatio?: number
  }
}

export interface SpeechTranscription {
  model: string
  text: string
  /** Ausente quando o modelo devolve apenas texto. */
  segments?: SpeechSegment[]
}

export interface SpeechTranscriptionInput {
  audio: Buffer
  mimeType: string
  /** Codigo ISO 639-1, por exemplo 'pt'. */
  language: string
  /** Contexto livre da consulta, quando o modelo aceita. */
  prompt?: string
  /** Termos que devem ser reconhecidos (medicamentos, nomes, termos do formulario). */
  keywords?: string[]
}

export interface SpeechProvider {
  name: string
  transcribe(input: SpeechTranscriptionInput): Promise<SpeechTranscription>
}

export interface DiarizedSegment {
  /** Rotulo da voz nesta gravacao (A, B, ...). Nunca e biometria persistente. */
  speaker?: string
  text: string
  /** Segundos desde o inicio da gravacao. */
  start?: number
  end?: number
}

export interface DiarizationInput {
  /** Audio completo da consulta (fornecedores acusticos). */
  audio?: Buffer
  filename?: string
  /** Transcricao ja confirmada, em ordem (fornecedores contextuais). */
  transcript?: string
}

/**
 * Quem falou o que. Fornecedores acusticos separam vozes pelo som (`usesAudio`);
 * os contextuais separam pelo conteudo da conversa, sem enviar audio a terceiros.
 * Nenhum rotulo de voz e biometria persistente: vale so para esta gravacao.
 */
export interface DiarizationProvider {
  name: string
  usesAudio: boolean
  diarize(input: DiarizationInput): Promise<DiarizedSegment[]>
}
