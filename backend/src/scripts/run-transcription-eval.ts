import fs from 'node:fs'
import path from 'node:path'
import { EVALS_ROOT, EVAL_REPORTS_DIR } from '../evals/corpus'
import { wordErrorRate } from '../evals/scoring'
import { transcribeAudioBuffer } from '../services/speech.service'
import { DEFAULT_TRANSCRIPTION_MODEL } from '../services/ai/providers/openai.provider'

/**
 * Mede a transcricao (WER) com audios gravados a partir dos roteiros ficticios.
 *
 *   npm run eval:transcricao                 lista os casos encontrados
 *   npm run eval:transcricao -- --execute    transcreve e calcula o WER
 *
 * Cada caso e um JSON em evals/transcricao/:
 *   { "id": "cefaleia", "audio": "cefaleia.webm", "referencia": "texto exato falado", "vocabulario": ["losartana"] }
 * O audio fica ao lado do JSON. Use apenas gravacoes de roteiros ficticios.
 */

const DIR = path.join(EVALS_ROOT, 'transcricao')

interface TranscriptionCase {
  id: string
  audio: string
  referencia: string
  vocabulario?: string[]
}

function mimeFor(file: string) {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.mp3') return 'audio/mpeg'
  if (ext === '.wav') return 'audio/wav'
  if (ext === '.m4a') return 'audio/mp4'
  return 'audio/webm'
}

async function main() {
  const files = fs.existsSync(DIR)
    ? fs.readdirSync(DIR).filter((file) => file.endsWith('.json')).sort()
    : []
  const cases = files.map((file) => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')) as TranscriptionCase)
  if (!cases.length) {
    console.log('Nenhum caso em evals/transcricao/. Grave um roteiro ficticio e adicione o JSON (veja evals/README.md).')
    return
  }
  if (!process.argv.includes('--execute')) {
    console.log(`${cases.length} caso(s) de transcricao: ${cases.map((item) => item.id).join(', ')}.`)
    console.log('Use npm run eval:transcricao -- --execute para transcrever (chama a OpenAI).')
    return
  }
  const results: Array<{ id: string; wer: number }> = []
  for (const item of cases) {
    const audio = fs.readFileSync(path.join(DIR, item.audio))
    const text = await transcribeAudioBuffer(audio, mimeFor(item.audio), { keywords: item.vocabulario })
    const wer = wordErrorRate(item.referencia, text)
    results.push({ id: item.id, wer })
    console.log(`${item.id}: WER ${(wer * 100).toFixed(1)}%`)
  }
  const mean = results.reduce((total, item) => total + item.wer, 0) / results.length
  console.log(`WER medio: ${(mean * 100).toFixed(1)}% (${process.env.OPENAI_TRANSCRIPTION_MODEL || DEFAULT_TRANSCRIPTION_MODEL})`)
  fs.mkdirSync(EVAL_REPORTS_DIR, { recursive: true })
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
  fs.writeFileSync(
    path.join(EVAL_REPORTS_DIR, `${stamp}-transcricao.json`),
    `${JSON.stringify({ model: process.env.OPENAI_TRANSCRIPTION_MODEL || DEFAULT_TRANSCRIPTION_MODEL, mean, results }, null, 2)}\n`
  )
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
