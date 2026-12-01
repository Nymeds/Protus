import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SegmentationTurn,
  buildTurnsFromSegmentation,
  hasClearRole,
  splitTranscriptUnits,
  turnsReproduceTranscript,
  unitsReproduceTranscript,
} from './transcript-segmentation'

function cut(
  startUnit: number,
  speaker: SegmentationTurn['speaker'],
  roleConfidence = 0.95,
  extra: Partial<SegmentationTurn> = {}
): SegmentationTurn {
  return {
    startUnit,
    speaker,
    contextualRelation: null,
    roleConfidence,
    alternativeSpeaker: null,
    alternativeConfidence: null,
    ...extra,
  }
}

const CONSULTA = 'O que trouxe a senhora aqui? Estou com dor de cabeca ha tres dias. ' +
  'Sou a mae dela, ela nao tem dormido. Entendi.\nVou pedir um hemograma!'

test('divide a transcricao em trechos sem perder nem alterar texto', () => {
  const units = splitTranscriptUnits(CONSULTA)
  assert.deepEqual(units.map((unit) => unit.text), [
    'O que trouxe a senhora aqui?',
    'Estou com dor de cabeca ha tres dias.',
    'Sou a mae dela, ela nao tem dormido.',
    'Entendi.',
    'Vou pedir um hemograma!',
  ])
  assert.equal(unitsReproduceTranscript(units, CONSULTA), true)
  assert.equal(unitsReproduceTranscript(splitTranscriptUnits('texto sem pontuacao'), 'texto sem pontuacao'), true)
})

test('recorta os turnos do texto original a partir dos cortes do modelo', () => {
  const units = splitTranscriptUnits(CONSULTA)
  const turns = buildTurnsFromSegmentation(units, [
    cut(0, 'Medico'),
    cut(1, 'Paciente'),
    cut(2, 'Terceiro', 0.9, { contextualRelation: 'Mãe do paciente' }),
    cut(3, 'Medico'),
  ])
  assert.deepEqual(turns.map((turn) => [turn.speakerDisplayName, turn.text]), [
    ['Profissional', 'O que trouxe a senhora aqui?'],
    ['Paciente', 'Estou com dor de cabeca ha tres dias.'],
    ['Mãe do paciente', 'Sou a mae dela, ela nao tem dormido.'],
    ['Profissional', 'Entendi. Vou pedir um hemograma!'],
  ])
  assert.equal(turns[2]?.speaker, 'Terceiro')
  assert.equal(turnsReproduceTranscript(turns, CONSULTA), true)
})

test('cortes fora de ordem, repetidos ou fora da faixa nao alteram o texto', () => {
  const units = splitTranscriptUnits(CONSULTA)
  const turns = buildTurnsFromSegmentation(units, [
    cut(3, 'Medico'),
    cut(1, 'Paciente'),
    cut(1, 'Medico'),
    cut(99, 'Paciente'),
    cut(-1, 'Paciente'),
    cut(2.5, 'Paciente'),
  ])
  // Sem corte no trecho 0, o inicio vira Indefinido; corte em conflito tambem.
  assert.deepEqual(turns.map((turn) => [turn.startUnit, turn.endUnit, turn.speakerDisplayName]), [
    [0, 0, 'Desconhecido'],
    [1, 2, 'Desconhecido'],
    [3, 4, 'Profissional'],
  ])
  assert.equal(turnsReproduceTranscript(turns, CONSULTA), true)
})

test('sem cortes validos a transcricao inteira fica como Desconhecido', () => {
  const units = splitTranscriptUnits(CONSULTA)
  const turns = buildTurnsFromSegmentation(units, [])
  assert.equal(turns.length, 1)
  assert.equal(turns[0]?.speaker, 'Indefinido')
  assert.equal(turns[0]?.roleSource, 'desconhecido')
  assert.equal(turnsReproduceTranscript(turns, CONSULTA), true)
})

test('abaixo de 72% de confianca o turno vira Desconhecido', () => {
  const units = splitTranscriptUnits('Sim.')
  const [turn] = buildTurnsFromSegmentation(units, [cut(0, 'Paciente', 0.71)])
  assert.equal(turn?.speaker, 'Indefinido')
  assert.equal(turn?.speakerDisplayName, 'Desconhecido')
})

test('papel unico: com segundo papel proximo o turno vira Desconhecido', () => {
  assert.equal(hasClearRole(cut(0, 'Paciente', 0.9, {
    alternativeSpeaker: 'Terceiro',
    alternativeConfidence: 0.7,
  })), false)
  assert.equal(hasClearRole(cut(0, 'Paciente', 0.9, {
    alternativeSpeaker: 'Terceiro',
    alternativeConfidence: 0.6,
  })), true)
  assert.equal(hasClearRole(cut(0, 'Paciente', 0.9, {
    alternativeSpeaker: 'Paciente',
    alternativeConfidence: 0.89,
  })), true)
  // Alternativa mais forte que a escolha e sempre ambigua.
  assert.equal(hasClearRole(cut(0, 'Medico', 0.8, {
    alternativeSpeaker: 'Paciente',
    alternativeConfidence: 0.85,
  })), false)

  const units = splitTranscriptUnits('Ele tem febre desde ontem.')
  const [turn] = buildTurnsFromSegmentation(units, [cut(0, 'Paciente', 0.85, {
    alternativeSpeaker: 'Terceiro',
    alternativeConfidence: 0.75,
  })])
  assert.equal(turn?.speaker, 'Indefinido')
  assert.equal(turn?.roleSource, 'desconhecido')
})

test('relacao de acompanhante tambem precisa de papel claro', () => {
  const units = splitTranscriptUnits('Sou a mae dele.')
  const [ambiguous] = buildTurnsFromSegmentation(units, [cut(0, 'Terceiro', 0.8, {
    contextualRelation: 'Mãe do paciente',
    alternativeSpeaker: 'Paciente',
    alternativeConfidence: 0.7,
  })])
  assert.equal(ambiguous?.speaker, 'Indefinido')
  assert.equal(ambiguous?.contextualRelation, null)

  const [withoutRelation] = buildTurnsFromSegmentation(units, [cut(0, 'Terceiro', 0.95)])
  assert.equal(withoutRelation?.speaker, 'Indefinido')
})
