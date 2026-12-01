/**
 * Detecção de fala (VAD) por energia, sem dependências. Decide onde cortar a gravação
 * em blocos: numa pausa depois de um tamanho mínimo, ou à força no tamanho máximo.
 * Também diz se o bloco teve fala, para não enviar blocos só de silêncio.
 *
 * O limiar se adapta ao ruído do ambiente (piso de ruído medido nos trechos sem fala).
 */
export interface VadOptions {
  /** Bloco não é cortado antes disso, mesmo havendo pausa. */
  minBlockMs: number
  /** Corte obrigatório, com ou sem pausa. */
  maxBlockMs: number
  /** Silêncio contínuo que caracteriza uma pausa para corte. */
  silenceToCutMs: number
  /** Fala contínua mínima para o bloco contar como "com fala". */
  minSpeechMs: number
  /** Energia (RMS 0..1) mínima absoluta para considerar fala. */
  minSpeechRms: number
  /** Quantas vezes acima do piso de ruído a energia precisa estar. */
  noiseRatio: number
}

export const DEFAULT_VAD_OPTIONS: VadOptions = {
  minBlockMs: 4_000,
  maxBlockMs: 20_000,
  silenceToCutMs: 700,
  minSpeechMs: 250,
  minSpeechRms: 0.012,
  noiseRatio: 2.5,
}

export type VadDecision =
  | { action: 'continuar'; speaking: boolean }
  | { action: 'cortar'; reason: 'pausa' | 'limite'; hadSpeech: boolean; speaking: boolean }

export interface VadSegmenter {
  /** Um quadro de análise (tipicamente a cada 50 ms). */
  push(frame: { timeMs: number; rms: number }): VadDecision
  /** Começa um bloco novo no instante informado (após cada corte). */
  startBlock(timeMs: number): void
  /** O bloco atual teve fala suficiente? */
  blockHadSpeech(): boolean
}

export function createVadSegmenter(options: Partial<VadOptions> = {}): VadSegmenter {
  const config = { ...DEFAULT_VAD_OPTIONS, ...options }
  let noiseFloor = config.minSpeechRms / config.noiseRatio
  let blockStartMs = 0
  let lastFrameMs: number | null = null
  let silenceSinceMs: number | null = null
  let speechRunMs = 0
  let hadSpeech = false

  const threshold = () => Math.max(config.minSpeechRms, noiseFloor * config.noiseRatio)

  return {
    startBlock(timeMs) {
      blockStartMs = timeMs
      silenceSinceMs = null
      speechRunMs = 0
      hadSpeech = false
      lastFrameMs = timeMs
    },
    blockHadSpeech: () => hadSpeech,
    push({ timeMs, rms }) {
      const delta = lastFrameMs == null ? 0 : Math.max(0, timeMs - lastFrameMs)
      lastFrameMs = timeMs
      const speaking = rms >= threshold()

      if (speaking) {
        speechRunMs += delta
        if (speechRunMs >= config.minSpeechMs) hadSpeech = true
        silenceSinceMs = null
      } else {
        speechRunMs = 0
        // Piso de ruído acompanha devagar o ambiente nos trechos sem fala.
        noiseFloor = noiseFloor * 0.95 + rms * 0.05
        if (silenceSinceMs == null) silenceSinceMs = timeMs
      }

      const blockMs = timeMs - blockStartMs
      if (blockMs >= config.maxBlockMs) {
        return { action: 'cortar', reason: 'limite', hadSpeech, speaking }
      }
      const pauseMs = silenceSinceMs == null ? 0 : timeMs - silenceSinceMs
      if (blockMs >= config.minBlockMs && pauseMs >= config.silenceToCutMs) {
        return { action: 'cortar', reason: 'pausa', hadSpeech, speaking }
      }
      return { action: 'continuar', speaking }
    },
  }
}

/** Energia RMS (0..1) de um quadro de amostras float do AnalyserNode. */
export function rmsOf(samples: Float32Array) {
  if (!samples.length) return 0
  let sum = 0
  for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index]
  return Math.sqrt(sum / samples.length)
}
