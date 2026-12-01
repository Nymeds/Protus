/**
 * Separacao de quem fala pelo contexto da conversa, sem audio.
 *
 * O modelo de linguagem nunca devolve texto: recebe a transcricao dividida em
 * trechos numerados e responde apenas onde cada turno comeca e qual o papel
 * provavel de quem fala. O texto de cada turno e recortado aqui, da transcricao
 * original, de modo que a divisao nao pode inventar, resumir ou alterar falas.
 */

export const AUTOMATIC_SPEAKER_ROLE_MIN_CONFIDENCE = 0.72
/**
 * Distancia minima entre o papel escolhido e o segundo papel mais provavel.
 * Sem a voz nao ha grupos de falas para aplicar o "candidato unico"; por turno,
 * a regra equivalente e exigir que so um papel seja plausivel.
 */
export const CONTEXTUAL_ROLE_MIN_MARGIN = 0.3

export const CONTEXTUAL_RELATION_LABELS = [
  'Acompanhante',
  'Responsável pelo paciente',
  'Mãe do paciente',
  'Pai do paciente',
  'Familiar do paciente',
  'Intérprete',
  'Outro participante',
] as const

export type ContextualRelationLabel = (typeof CONTEXTUAL_RELATION_LABELS)[number]
export type SegmentationSpeaker = 'Medico' | 'Paciente' | 'Terceiro' | 'Indefinido'

export interface TranscriptUnit {
  index: number
  text: string
}

/** O que o modelo devolve para cada turno: posicao e papel, nunca texto. */
export interface SegmentationTurn {
  startUnit: number
  speaker: SegmentationSpeaker
  contextualRelation: ContextualRelationLabel | null
  roleConfidence: number
  alternativeSpeaker: SegmentationSpeaker | null
  alternativeConfidence: number | null
}

export interface SegmentedTurn {
  speaker: SegmentationSpeaker
  text: string
  /** Primeiro e ultimo trecho (inclusive) da transcricao original. */
  startUnit: number
  endUnit: number
  speakerDisplayName: string
  roleSource: 'automatico' | 'desconhecido'
  roleConfidence: number
  contextualRelation: ContextualRelationLabel | null
}

function normalizeSpaces(text: string) {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Divide a transcricao em trechos pelo fim de frase e pelas quebras de linha.
 * A divisao nao perde nem altera caracteres: juntar os trechos com espaco
 * reproduz a transcricao (a menos de espacos repetidos).
 */
export function splitTranscriptUnits(transcript: string): TranscriptUnit[] {
  return transcript
    .split(/(?<=[.!?…]["”’)\]]*)\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((text, index) => ({ index, text }))
}

export function unitsReproduceTranscript(units: TranscriptUnit[], transcript: string) {
  return normalizeSpaces(units.map((unit) => unit.text).join(' ')) === normalizeSpaces(transcript)
}

function clampConfidence(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/** Papel aceito so com confianca minima e sem segundo papel proximo. */
export function hasClearRole(turn: Pick<
  SegmentationTurn,
  'speaker' | 'roleConfidence' | 'alternativeSpeaker' | 'alternativeConfidence'
>) {
  const confidence = clampConfidence(turn.roleConfidence)
  if (confidence < AUTOMATIC_SPEAKER_ROLE_MIN_CONFIDENCE) return false
  if (!turn.alternativeSpeaker || turn.alternativeSpeaker === turn.speaker) return true
  const alternative = clampConfidence(turn.alternativeConfidence)
  return confidence - alternative >= CONTEXTUAL_ROLE_MIN_MARGIN - 1e-9
}

const UNKNOWN_TURN: Omit<SegmentationTurn, 'startUnit'> = {
  speaker: 'Indefinido',
  contextualRelation: null,
  roleConfidence: 0,
  alternativeSpeaker: null,
  alternativeConfidence: null,
}

/**
 * Monta os turnos a partir dos cortes indicados pelo modelo.
 * - Cortes fora da faixa ou nao inteiros sao descartados.
 * - Dois cortes no mesmo trecho com papeis diferentes viram um turno Indefinido.
 * - Trechos antes do primeiro corte viram um turno Indefinido.
 * - Sem cortes validos, a transcricao inteira vira um turno Indefinido.
 * O texto de cada turno e sempre recortado dos trechos originais.
 */
export function buildTurnsFromSegmentation(
  units: TranscriptUnit[],
  rawTurns: SegmentationTurn[]
): SegmentedTurn[] {
  if (!units.length) return []

  const byStart = new Map<number, SegmentationTurn>()
  for (const raw of rawTurns) {
    const start = raw.startUnit
    if (!Number.isInteger(start) || start < 0 || start >= units.length) continue
    const existing = byStart.get(start)
    if (!existing) {
      byStart.set(start, raw)
    } else if (
      existing.speaker !== raw.speaker ||
      existing.contextualRelation !== raw.contextualRelation
    ) {
      byStart.set(start, { ...UNKNOWN_TURN, startUnit: start })
    }
  }
  if (!byStart.has(0)) byStart.set(0, { ...UNKNOWN_TURN, startUnit: 0 })

  const starts = Array.from(byStart.keys()).sort((a, b) => a - b)
  return starts.map((startUnit, position) => {
    const raw = byStart.get(startUnit)!
    const endUnit = (starts[position + 1] ?? units.length) - 1
    const text = units.slice(startUnit, endUnit + 1).map((unit) => unit.text).join(' ')
    const roleConfidence = clampConfidence(raw.roleConfidence)
    const clear = hasClearRole(raw)
    const coreRole = clear && (raw.speaker === 'Medico' || raw.speaker === 'Paciente')
    const relation = clear && raw.speaker === 'Terceiro' &&
      raw.contextualRelation && CONTEXTUAL_RELATION_LABELS.includes(raw.contextualRelation)
      ? raw.contextualRelation
      : null
    return {
      speaker: coreRole ? raw.speaker : relation ? 'Terceiro' : 'Indefinido',
      text,
      startUnit,
      endUnit,
      speakerDisplayName: coreRole
        ? raw.speaker === 'Medico' ? 'Profissional' : 'Paciente'
        : relation || 'Desconhecido',
      roleSource: coreRole || relation ? 'automatico' : 'desconhecido',
      roleConfidence,
      contextualRelation: relation,
    }
  })
}

/** Confere que os turnos, juntos, reproduzem a transcricao original. */
export function turnsReproduceTranscript(turns: Array<{ text: string }>, transcript: string) {
  return normalizeSpaces(turns.map((turn) => turn.text).join(' ')) === normalizeSpaces(transcript)
}
