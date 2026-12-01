import { createHash } from 'crypto'
import OpenAI, { toFile } from 'openai'
import type {
  DiarizationProvider,
  DiarizedSegment,
  LlmProvider,
  SpeechProvider,
  SpeechSegment,
  StructuredResponseOptions,
  StructuredResponseResult,
} from './types'

let client: OpenAI | null = null

function getOpenAI() {
  if (!client) client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  return client
}

function requireApiKey() {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY nao configurada')
}

function cleanStructuredOutput(value: string) {
  return value.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim()
}

function hashIdentifier(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

/** Modelos da familia gpt-4 nao aceitam o parametro de esforco de raciocinio. */
export function modelSupportsReasoning(model: string) {
  return !/^gpt-4/i.test(model.trim())
}

export const openaiLlmProvider: LlmProvider = {
  name: 'openai',
  /**
   * Resposta estruturada pela Responses API, sem guardar estado na OpenAI
   * (`store: false`).
   */
  async createStructured<T>(
    options: StructuredResponseOptions
  ): Promise<StructuredResponseResult<T>> {
    requireApiKey()

    const response = await getOpenAI().responses.create({
      model: options.model,
      store: false,
      instructions: options.instructions,
      input: typeof options.input === 'string' ? options.input : JSON.stringify(options.input),
      ...(modelSupportsReasoning(options.model)
        ? { reasoning: { effort: options.reasoningEffort } }
        : {}),
      max_output_tokens: options.maxOutputTokens,
      text: {
        format: {
          type: 'json_schema',
          name: options.schemaName,
          description: options.schemaDescription,
          strict: true,
          schema: options.schema,
        },
      },
      ...(options.promptCacheKey ? { prompt_cache_key: options.promptCacheKey } : {}),
      ...(options.safetyIdentifier
        ? { safety_identifier: hashIdentifier(options.safetyIdentifier) }
        : {}),
    })

    const outputText = cleanStructuredOutput(response.output_text || '')
    if (!outputText) throw new Error('A IA nao retornou conteudo estruturado')

    let data: T
    try {
      data = JSON.parse(outputText) as T
    } catch {
      throw new Error('A IA retornou JSON invalido')
    }

    const usage = response.usage
    return {
      data,
      responseId: response.id,
      usage: {
        model: response.model || options.model,
        inputTokens: usage?.input_tokens || 0,
        outputTokens: usage?.output_tokens || 0,
        totalTokens: usage?.total_tokens || 0,
        cachedTokens: usage?.input_tokens_details?.cached_tokens || 0,
      },
    }
  },
}

interface WhisperVerboseSegment {
  text: string
  start?: number
  end?: number
  avg_logprob?: number
  no_speech_prob?: number
  compression_ratio?: number
}

function audioExtension(mimeType: string) {
  return mimeType.includes('webm') ? 'webm' : 'mp3'
}

/**
 * Data em que a OpenAI desliga whisper-1, gpt-4o-transcribe, gpt-4o-mini-transcribe e
 * gpt-4o-transcribe-diarize. Substitutos indicados: gpt-transcribe (arquivo) e
 * gpt-live-transcribe (ao vivo). Nenhum dos dois devolve rotulos de falante.
 */
export const OPENAI_LEGACY_AUDIO_SHUTDOWN = new Date('2027-02-26T00:00:00.000Z')

/** Modelo padrao de transcricao por arquivo (blocos da captura e revisao). */
export const DEFAULT_TRANSCRIPTION_MODEL = 'gpt-transcribe'

/** whisper-1 e gpt-4o-*-transcribe: desligados pela OpenAI em 26/02/2027. */
export function isLegacyTranscriptionModel(model: string) {
  const normalized = model.trim().toLowerCase()
  return normalized === 'whisper-1' || /^gpt-4o(-mini)?-transcribe/.test(normalized)
}

/** Media dos logprobs dos tokens: confianca do trecho para o filtro de alucinacao. */
export function averageLogprob(logprobs: Array<{ logprob?: number }> | undefined) {
  const values = (logprobs || [])
    .map((item) => item.logprob)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  if (!values.length) return undefined
  return values.reduce((total, value) => total + value, 0) / values.length
}

/**
 * Parametros por familia de modelo:
 * - whisper-1: verbose_json com metricas por segmento e `language`;
 * - gpt-4o-*-transcribe: json com logprobs e `language`;
 * - gpt-transcribe (atual): json com `languages` (lista) e `keywords`. A documentacao
 *   nao promete logprobs; o filtro de alucinacao fica so com a lista de frases.
 */
export function buildTranscriptionRequest(
  model: string,
  input: { language: string; prompt?: string; keywords?: string[] }
) {
  const base = {
    model,
    temperature: 0,
    ...(input.prompt ? { prompt: input.prompt } : {}),
  }
  if (model.includes('whisper')) {
    return { ...base, language: input.language, response_format: 'verbose_json' }
  }
  if (isLegacyTranscriptionModel(model)) {
    return { ...base, language: input.language, response_format: 'json', include: ['logprobs'] }
  }
  return {
    ...base,
    languages: [input.language],
    response_format: 'json',
    ...(input.keywords?.length ? { keywords: input.keywords.slice(0, 100) } : {}),
  }
}

export const openaiSpeechProvider: SpeechProvider = {
  name: 'openai',
  async transcribe(input) {
    requireApiKey()
    const model = process.env.OPENAI_TRANSCRIPTION_MODEL || DEFAULT_TRANSCRIPTION_MODEL
    const verbose = model.includes('whisper')
    const file = await toFile(input.audio, `segmento.${audioExtension(input.mimeType)}`, {
      type: input.mimeType,
    })

    const transcription = await getOpenAI().audio.transcriptions.create({
      file,
      ...buildTranscriptionRequest(model, input),
    } as never) as unknown

    if (typeof transcription === 'string') return { model, text: transcription }
    const payload = transcription as {
      text?: string
      segments?: WhisperVerboseSegment[]
      logprobs?: Array<{ logprob?: number }>
    }
    if (!verbose) {
      const text = payload.text || ''
      const avgLogprob = averageLogprob(payload.logprobs)
      return {
        model,
        text,
        ...(text && avgLogprob !== undefined
          ? { segments: [{ text, metrics: { avgLogprob } }] }
          : {}),
      }
    }
    const segments: SpeechSegment[] | undefined = payload.segments?.map((segment) => ({
      text: segment.text,
      startMs: typeof segment.start === 'number' ? Math.round(segment.start * 1000) : undefined,
      endMs: typeof segment.end === 'number' ? Math.round(segment.end * 1000) : undefined,
      metrics: {
        avgLogprob: segment.avg_logprob,
        noSpeechProb: segment.no_speech_prob,
        compressionRatio: segment.compression_ratio,
      },
    }))
    return { model, text: payload.text || '', segments }
  },
}

/**
 * Diarizacao acustica da OpenAI (gpt-4o-transcribe-diarize). Funciona ate o
 * desligamento; depois disso recusa com mensagem clara e o sistema usa a
 * diarizacao contextual (ver ./index.ts).
 */
export const openaiDiarizationProvider: DiarizationProvider = {
  name: 'openai',
  usesAudio: true,
  async diarize(input) {
    requireApiKey()
    const model = process.env.OPENAI_DIARIZATION_MODEL || 'gpt-4o-transcribe-diarize'
    if (model === 'gpt-4o-transcribe-diarize' && Date.now() >= OPENAI_LEGACY_AUDIO_SHUTDOWN.getTime()) {
      throw new Error(
        'gpt-4o-transcribe-diarize foi desligado pela OpenAI em 26/02/2027. ' +
        'Use AI_DIARIZATION_PROVIDER=contextual ou outro fornecedor acustico.'
      )
    }
    if (!input.audio) throw new Error('A diarizacao acustica precisa do audio da consulta')
    const response = await getOpenAI().audio.transcriptions.create({
      file: await toFile(input.audio, input.filename || 'consulta.webm'),
      model,
      response_format: 'diarized_json',
      chunking_strategy: 'auto',
    } as never) as unknown as { segments?: DiarizedSegment[] }
    return response.segments || []
  },
}
