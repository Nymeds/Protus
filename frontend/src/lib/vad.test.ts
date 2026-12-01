import { describe, expect, it } from 'vitest'
import { createVadSegmenter, rmsOf } from './vad'

const options = {
  minBlockMs: 1_000,
  maxBlockMs: 5_000,
  silenceToCutMs: 300,
  minSpeechMs: 100,
  minSpeechRms: 0.05,
  noiseRatio: 2,
}

function feed(segmenter: ReturnType<typeof createVadSegmenter>, from: number, to: number, rms: number) {
  const decisions = []
  for (let time = from; time < to; time += 50) decisions.push({ time, ...segmenter.push({ timeMs: time, rms }) })
  return decisions
}

describe('VAD por energia', () => {
  it('corta na primeira pausa depois do tamanho mínimo e marca o bloco como fala', () => {
    const segmenter = createVadSegmenter(options)
    segmenter.startBlock(0)
    const speech = feed(segmenter, 0, 1_200, 0.2)
    expect(speech.every((decision) => decision.action === 'continuar')).toBe(true)
    const pause = feed(segmenter, 1_200, 1_700, 0.001)
    const cut = pause.find((decision) => decision.action === 'cortar')
    expect(cut).toMatchObject({ action: 'cortar', reason: 'pausa', hadSpeech: true })
    expect(cut!.time).toBeGreaterThanOrEqual(1_500)
  })

  it('não corta pausa curta nem antes do tamanho mínimo', () => {
    const segmenter = createVadSegmenter(options)
    segmenter.startBlock(0)
    feed(segmenter, 0, 300, 0.2)
    const early = feed(segmenter, 300, 900, 0.001)
    expect(early.some((decision) => decision.action === 'cortar')).toBe(false)
  })

  it('corta no limite máximo mesmo sem pausa e reconhece bloco só de silêncio', () => {
    const talking = createVadSegmenter(options)
    talking.startBlock(0)
    const decisions = feed(talking, 0, 5_100, 0.3)
    expect(decisions.find((decision) => decision.action === 'cortar')).toMatchObject({ reason: 'limite' })

    const silent = createVadSegmenter(options)
    silent.startBlock(0)
    const quiet = feed(silent, 0, 1_600, 0.001)
    expect(quiet.find((decision) => decision.action === 'cortar')).toMatchObject({ hadSpeech: false })
  })

  it('ruído de fundo constante sobe o limiar e não conta como fala', () => {
    const segmenter = createVadSegmenter({ ...options, minSpeechRms: 0.01 })
    segmenter.startBlock(0)
    feed(segmenter, 0, 3_000, 0.009)
    expect(segmenter.blockHadSpeech()).toBe(false)
    feed(segmenter, 3_000, 3_400, 0.2)
    expect(segmenter.blockHadSpeech()).toBe(true)
  })

  it('calcula a energia RMS do quadro', () => {
    expect(rmsOf(new Float32Array([]))).toBe(0)
    expect(rmsOf(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5)
  })
})
