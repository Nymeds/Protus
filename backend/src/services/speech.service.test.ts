import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { aiProviders } from './ai/providers'
import { averageLogprob } from './ai/providers/openai.provider'
import { isHallucination, transcribeAudioBuffer } from './speech.service'
import {
  buildTranscriptionPrompt,
  collapseTranscriptRepetitions,
} from './ai/transcription-vocabulary'
import { wordErrorRate } from '../evals/scoring'

test('prompt de transcricao leva vocabulario da consulta primeiro e respeita o limite', () => {
  const prompt = buildTranscriptionPrompt(['Puran T4', 'losartana'])
  assert.ok(prompt.length <= 900)
  assert.ok(prompt.indexOf('Puran T4') < prompt.indexOf('losartana'))
  assert.equal(prompt.match(/losartana/g)?.length, 1, 'termos repetidos aparecem uma vez')
  assert.match(prompt, /escitalopram/)
})

test('lacos de repeticao somem; repeticao natural curta fica', () => {
  assert.equal(collapseTranscriptRepetitions('eu tomo losartana eu tomo losartana eu tomo losartana de manhã'), 'eu tomo losartana de manhã')
  assert.equal(collapseTranscriptRepetitions('não, não, eu não tomo'), 'não, não, eu não tomo')
  assert.equal(collapseTranscriptRepetitions('muito, muito, muito cansada'), 'muito, muito, muito cansada')
  assert.equal(collapseTranscriptRepetitions('tenho 120 por 80 de pressão'), 'tenho 120 por 80 de pressão')
})

test('logprob medio baixo do gpt-4o-transcribe descarta o trecho', () => {
  assert.equal(averageLogprob([{ logprob: -0.1 }, { logprob: -0.3 }]), -0.2)
  assert.equal(averageLogprob([]), undefined)
  assert.equal(isHallucination('texto', { text: 'texto', metrics: { avgLogprob: -1.4 } }), true)
  assert.equal(isHallucination('texto', { text: 'texto', metrics: { avgLogprob: -0.2 } }), false)
})

test('transcricao envia vocabulario ao fornecedor e limpa repeticoes', async (t) => {
  let received: { prompt?: string; keywords?: string[] } = {}
  const provider = mock.method(aiProviders, 'speech', () => ({
    name: 'teste',
    async transcribe(input: { prompt?: string; keywords?: string[] }) {
      received = input
      return { model: 'teste', text: 'Tomo sertralina. Tomo sertralina. Tomo sertralina. Durmo mal.' }
    },
  }))
  t.after(() => provider.mock.restore())
  const text = await transcribeAudioBuffer(Buffer.from('audio'), 'audio/webm', { keywords: ['Venvanse'] })
  assert.equal(text, 'Tomo sertralina. Durmo mal.')
  assert.match(received.prompt || '', /Venvanse/)
  assert.ok(received.keywords?.includes('sertralina'))
})

test('WER compara referencia e transcricao sem acento nem pontuacao', () => {
  assert.equal(wordErrorRate('Tomo losartana de manhã.', 'tomo losartana de manha'), 0)
  assert.equal(wordErrorRate('tomo losartana de manhã', 'tomo lo sartana de manhã'), 0.5)
  assert.equal(wordErrorRate('', ''), 0)
})
