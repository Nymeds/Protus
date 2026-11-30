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
 * Modelo padrao de transcricao por arquivo. O whisper-1 sera desligado pela
 * OpenAI em 26/02/2027; o padrao passa a ser gpt-4o-transcribe, que aceita
 * vocabulario no prompt e devolve logprobs para o filtro de confianca.
 * OPENAI_TRANSCRIPTION_MODEL=whisper-1 continua funcionando ate la.
 */
export const DEFAULT_TRANSCRIPTION_MODEL = 'gpt-4o-transcribe'

/** Media dos logprobs dos tokens: confianca do trecho para o filtro de alucinacao. */
export function averageLogprob(logprobs: Array<{ logprob?: number }> | undefined) {
  const values = (logprobs || [])
    .map((item) => item.logprob)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  if (!values.length) return undefined
  return values.reduce((total, value) => total + value, 0) / values.length
}

export const openaiSpeechProvider: SpeechProvider = {
  name: 'openai',
  async transcribe(input) {
    requireApiKey()
    const model = process.env.OPENAI_TRANSCRIPTION_MODEL || DEFAULT_TRANSCRIPTION_MODEL
    // whisper-1 devolve segmentos com metricas; os modelos gpt-4o-*-transcribe
    // devolvem texto e, com include=logprobs, a confianca de cada token.
    const verbose = model.includes('whisper')
    const file = await toFile(input.audio, `segmento.${audioExtension(input.mimeType)}`, {
      type: input.mimeType,
    })

    const transcription = await getOpenAI().audio.transcriptions.create({
      file,
      model,
      language: input.language,
      ...(input.prompt ? { prompt: input.prompt } : {}),
      temperature: 0,
      response_format: verbose ? 'verbose_json' : 'json',
      ...(verbose ? {} : { include: ['logprobs'] }),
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

export const openaiDiarizationProvider: DiarizationProvider = {
  name: 'openai',
  async diarize(input) {
    requireApiKey()
    const model = process.env.OPENAI_DIARIZATION_MODEL || 'gpt-4o-transcribe-diarize'
    const response = await getOpenAI().audio.transcriptions.create({
      file: await toFile(input.audio, input.filename),
      model,
      response_format: 'diarized_json',
      chunking_strategy: 'auto',
    } as never) as unknown as { segments?: DiarizedSegment[] }
    return response.segments || []
  },
}
