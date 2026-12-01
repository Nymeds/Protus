import { createHash } from 'crypto'
import { buildTranscriptionPrompt, transcriptionVocabulary } from './ai/transcription-vocabulary'

interface OpenAIRealtimeSecretPayload {
  value?: string
  expires_at?: number
  client_secret?: {
    value?: string
    expires_at?: number
  }
}

export interface RealtimeClientSecret {
  value: string
  expiresAt: number | null
}

const OPENAI_REALTIME_URL = 'https://api.openai.com/v1/realtime/client_secrets'

function buildSafetyIdentifier(userId: string): string {
  return createHash('sha256').update(userId).digest('hex')
}

/** Modelo da previa ao vivo. gpt-live-transcribe substitui os modelos desligados em 26/02/2027. */
export const DEFAULT_REALTIME_TRANSCRIPTION_MODEL = 'gpt-live-transcribe'

/** A previa ao vivo e opcional: OPENAI_REALTIME_PREVIEW=desligado nao abre a sessao. */
export function realtimePreviewEnabled(env: NodeJS.ProcessEnv = process.env) {
  return (env.OPENAI_REALTIME_PREVIEW || 'ligado').trim().toLowerCase() !== 'desligado'
}

/**
 * Configuracao da transcricao na sessao Realtime. A previa so mostra texto parcial;
 * o texto que vale para o prontuario vem dos blocos de audio transcritos no servidor.
 *
 * gpt-live-transcribe nao aceita deteccao de turno do servidor: o navegador confirma
 * o buffer (input_audio_buffer.commit) nas pausas detectadas pelo VAD local. Usa
 * `languages` (lista) e `keywords` no lugar de `language`.
 */
export function buildRealtimeTranscriptionSession(model: string, env: NodeJS.ProcessEnv = process.env) {
  const prompt = env.OPENAI_REALTIME_TRANSCRIPTION_PROMPT === 'desligado'
    ? {}
    : { prompt: buildTranscriptionPrompt() }
  const live = model.startsWith('gpt-live-transcribe')
  return {
    type: 'transcription',
    audio: {
      input: {
        transcription: live
          ? {
              model,
              languages: ['pt'],
              keywords: transcriptionVocabulary().slice(0, 100),
              delay: env.OPENAI_REALTIME_TRANSCRIPTION_DELAY || 'low',
              ...prompt,
            }
          : {
              model,
              language: 'pt',
              delay: env.OPENAI_REALTIME_TRANSCRIPTION_DELAY || 'medium',
              ...prompt,
            },
        ...(live ? { turn_detection: null } : {}),
      },
    },
  }
}

export async function createRealtimeClientSecret(userId: string): Promise<RealtimeClientSecret> {
  const apiKey = process.env.OPENAI_API_KEY
  const transcriptionModel = process.env.OPENAI_REALTIME_TRANSCRIPTION_MODEL || DEFAULT_REALTIME_TRANSCRIPTION_MODEL
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY nao configurada')
  }

  const response = await fetch(OPENAI_REALTIME_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'OpenAI-Safety-Identifier': buildSafetyIdentifier(userId),
    },
    body: JSON.stringify({
      expires_after: {
        anchor: 'created_at',
        seconds: 600,
      },
      session: buildRealtimeTranscriptionSession(transcriptionModel),
    }),
  })

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    throw new Error(errorText || 'Falha ao criar client_secret do Realtime')
  }

  const payload = (await response.json()) as OpenAIRealtimeSecretPayload
  const value = payload.value || payload.client_secret?.value

  if (!value) {
    throw new Error('Resposta invalida da OpenAI ao criar client_secret')
  }

  return {
    value,
    expiresAt: payload.expires_at ?? payload.client_secret?.expires_at ?? null,
  }
}
