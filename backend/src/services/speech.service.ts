import { randomUUID } from 'crypto'
import { writeFile, mkdir, readFile, unlink, open as openFile } from 'fs/promises'
import path from 'path'
import { protectAudioBuffer, revealAudioBuffer } from './sensitive-data.service'
import { aiProviders, SpeechSegment } from './ai/providers'
import {
  buildTranscriptionPrompt,
  collapseTranscriptRepetitions,
  transcriptionVocabulary,
} from './ai/transcription-vocabulary'

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads/audio')

function resolveStoredAudioPath(filePath: string) {
  const resolved = path.resolve(filePath)
  const relative = path.relative(UPLOADS_DIR, resolved)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Caminho de audio fora da area permitida')
  }
  return resolved
}

export async function ensureUploadsDir() {
  await mkdir(UPLOADS_DIR, { recursive: true })
}

// Frases que o Whisper costuma "alucinar" em trechos de silêncio ou ruído.
// São padrões típicos de legendas de vídeo do YouTube que vazam do treino do modelo.
const HALLUCINATION_BLOCKLIST = [
  'se inscreva',
  'inscreva-se',
  'inscrever no canal',
  'inscrevam',
  'deixe seu like',
  'deixe o like',
  'curta o vídeo',
  'curtam o vídeo',
  'ative o sininho',
  'obrigado por assistir',
  'obrigada por assistir',
  'obrigado por assistirem',
  'até o próximo vídeo',
  'até a próxima',
  'nos vemos no próximo',
  'não esqueça de',
  'compartilhe o vídeo',
  'legendas pela comunidade',
  'legendado por',
  'legendas pela',
  'amara.org',
  'tradução e legendas',
  'transcrição:',
  'tchau tchau',
]

// Decide se um trecho transcrito é provável alucinação/ruído e deve ser descartado.
export function isHallucination(text: string, segment?: SpeechSegment): boolean {
  const lower = text.toLowerCase().trim()
  if (!lower) return true

  // Filtro 1: frases conhecidas de legenda/propaganda de vídeo
  if (HALLUCINATION_BLOCKLIST.some((p) => lower.includes(p))) return true

  // Filtro 2: métricas de confiança (whisper-1 por segmento; gpt-4o-transcribe pela
  // média dos logprobs dos tokens)
  const metrics = segment?.metrics
  if (metrics) {
    const avgLogprob = metrics.avgLogprob ?? 0
    // Alta probabilidade de "sem fala" + baixa confiança = silêncio com texto inventado
    if ((metrics.noSpeechProb ?? 0) > 0.6 && avgLogprob < -0.4) return true
    // Confiança muito baixa em qualquer caso
    if (avgLogprob < -1.0) return true
    // Texto muito repetitivo (loop de alucinação)
    if ((metrics.compressionRatio ?? 0) > 2.4) return true
  }

  return false
}

export async function transcribeAudioBuffer(
  audioBuffer: Buffer,
  mimeType: string = 'audio/webm',
  options: { keywords?: string[] } = {}
): Promise<string> {
  try {
    // Vocabulario clinico no prompt: melhora nomes de medicamentos e termos.
    const transcription = await aiProviders.speech().transcribe({
      audio: audioBuffer,
      mimeType,
      language: 'pt',
      prompt: buildTranscriptionPrompt(options.keywords),
      keywords: transcriptionVocabulary(options.keywords),
    })

    let clean = ''
    if (transcription.segments) {
      // Com segmentos: filtra um a um usando as métricas de confiança
      const kept: string[] = []
      for (const segment of transcription.segments) {
        if (isHallucination(segment.text, segment)) {
          console.info('[speech] Segmento descartado por baixa confianca ou padrao de alucinacao')
          continue
        }
        kept.push(segment.text.trim())
      }
      clean = collapseTranscriptRepetitions(kept.join(' '))
    } else {
      // Só texto: dá para filtrar apenas pela blocklist
      clean = isHallucination(transcription.text) ? '' : collapseTranscriptRepetitions(transcription.text)
    }

    if (clean) console.info('[speech] Transcricao concluida', { characterCount: clean.length })
    return clean
  } catch (err) {
    console.error('[speech] Erro na transcrição:', err)
    throw err
  }
}

export async function saveFullAudio(
  consultationId: string,
  audioBuffer: Buffer,
  mimeType: string = 'audio/webm'
): Promise<{ filePath: string; encrypted: boolean }> {
  await ensureUploadsDir()
  const ext = mimeType.includes('webm') ? 'webm' : 'mp3'
  const protectedAudio = protectAudioBuffer(audioBuffer)
  const filename = `${consultationId}_${Date.now()}_${randomUUID()}.${ext}${protectedAudio.encrypted ? '.enc' : ''}`
  const filePath = path.join(UPLOADS_DIR, filename)
  await writeFile(filePath, protectedAudio.data)
  return { filePath, encrypted: protectedAudio.encrypted }
}

/**
 * Grava um bloco da captura e so retorna depois do fsync: a confirmacao ao cliente
 * significa que o bloco ja esta em disco. Arquivo novo a cada chamada (sem sobrescrever).
 */
export async function saveAudioBlockFile(
  consultationId: string,
  captureSessionId: string,
  sequence: number,
  audioBuffer: Buffer,
  mimeType: string
): Promise<{ filePath: string; encrypted: boolean }> {
  const safeId = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'x'
  const directory = path.join(UPLOADS_DIR, 'blocos', safeId(consultationId))
  await mkdir(directory, { recursive: true })
  const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm'
  const protectedAudio = protectAudioBuffer(audioBuffer)
  const filename = `${safeId(captureSessionId)}_${String(sequence).padStart(5, '0')}_${randomUUID()}.${ext}${protectedAudio.encrypted ? '.enc' : ''}`
  const filePath = path.join(directory, filename)
  const handle = await openFile(filePath, 'wx')
  try {
    await handle.writeFile(protectedAudio.data)
    await handle.sync()
  } finally {
    await handle.close()
  }
  return { filePath, encrypted: protectedAudio.encrypted }
}

export async function readFullAudio(filePath: string) {
  return revealAudioBuffer(await readFile(resolveStoredAudioPath(filePath)))
}

export async function removeStoredAudio(filePath: string) {
  const resolved = resolveStoredAudioPath(filePath)
  await unlink(resolved).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
}
