import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CorrectableTurn,
  applyTurnRoleCorrection,
  participantForContextualRelation,
  validTurnIndexes,
} from './turn-roles'

const professional = { id: 'p-prof', role: 'profissional', active: true }
const patient = { id: 'p-pac', role: 'paciente', active: true }

test('relacao reconhecida so vale com um unico participante cadastrado compativel', () => {
  const mother = { id: 'p-mae', role: 'responsavel', active: true }
  assert.equal(
    participantForContextualRelation([professional, patient, mother], 'Mãe do paciente')?.id,
    'p-mae'
  )
  // Sem cadastro: nao ha participante, e a fala nao e relacao confiavel.
  assert.equal(participantForContextualRelation([professional, patient], 'Mãe do paciente'), undefined)
  // Dois candidatos: ambiguo.
  const father = { id: 'p-pai', role: 'familiar', active: true }
  assert.equal(
    participantForContextualRelation([professional, patient, mother, father], 'Mãe do paciente'),
    undefined
  )
  // Participante inativo nao conta.
  assert.equal(
    participantForContextualRelation([{ ...mother, active: false }], 'Mãe do paciente'),
    undefined
  )
  // Interprete so corresponde a interprete.
  assert.equal(participantForContextualRelation([mother], 'Intérprete'), undefined)
  assert.equal(
    participantForContextualRelation([{ id: 'p-int', role: 'interprete', active: true }], 'Intérprete')?.id,
    'p-int'
  )
  assert.equal(participantForContextualRelation([mother], null), undefined)
  assert.equal(participantForContextualRelation([mother], 'Relação inventada'), undefined)
})

function turn(speaker: CorrectableTurn['speaker'], text: string): CorrectableTurn {
  return { speaker, text, roleSource: 'automatico', roleConfidence: 0.9, speakerDisplayName: speaker }
}

test('correcao manual muda apenas os turnos indicados', () => {
  const turns = [
    turn('Medico', 'Como voce esta?'),
    turn('Paciente', 'Ele tem febre desde ontem.'),
    turn('Paciente', 'Estou cansado.'),
  ]
  const corrected = applyTurnRoleCorrection(turns, [1], {
    id: 'p-mae',
    role: 'responsavel',
    active: true,
    displayName: 'Responsável pelo paciente',
  })
  assert.equal(corrected[0], turns[0])
  assert.equal(corrected[2], turns[2])
  assert.deepEqual(corrected[1], {
    speaker: 'Terceiro',
    text: 'Ele tem febre desde ontem.',
    speakerDisplayName: 'Responsável pelo paciente',
    roleSource: 'manual',
    roleConfidence: null,
    contextualRelation: null,
    participantId: 'p-mae',
  })
})

test('correcao para desconhecido tira o participante e a confianca do modelo', () => {
  const corrected = applyTurnRoleCorrection([turn('Paciente', 'Sim.')], [0], null)
  assert.equal(corrected[0]?.speaker, 'Indefinido')
  assert.equal(corrected[0]?.speakerDisplayName, 'Desconhecido')
  assert.equal(corrected[0]?.roleSource, 'manual')
  assert.equal(corrected[0]?.participantId, null)
  assert.equal(corrected[0]?.roleConfidence, null)
  assert.equal(corrected[0]?.text, 'Sim.')
})

test('valida os indices de turno recebidos', () => {
  assert.deepEqual(validTurnIndexes([2, 0, 2], 3), [0, 2])
  assert.equal(validTurnIndexes([], 3), null)
  assert.equal(validTurnIndexes([3], 3), null)
  assert.equal(validTurnIndexes([-1], 3), null)
  assert.equal(validTurnIndexes([1.5], 3), null)
  assert.equal(validTurnIndexes('1', 3), null)
})
