import test from 'node:test'
import assert from 'node:assert/strict'
import {
  InputValidationError,
  isValidCpf,
  isValidPhone,
  loginSchema,
  parseInput,
  patientCreateSchema,
  patientUpdateSchema,
  registerSchema,
} from './validation'
import { validateDynamicFieldValue } from '../services/dynamic-clinical-ai.service'

function expectInvalid(fn: () => unknown, field: string) {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof InputValidationError)
    assert.ok(field in error.fieldErrors, `esperava erro em ${field}, veio ${JSON.stringify(error.fieldErrors)}`)
    return true
  })
}

test('CPF: aceita digitos verificadores corretos e recusa o resto', () => {
  assert.equal(isValidCpf('529.982.247-25'), true)
  assert.equal(isValidCpf('52998224725'), true)
  assert.equal(isValidCpf('529.982.247-24'), false)
  assert.equal(isValidCpf('111.111.111-11'), false)
  assert.equal(isValidCpf('1'.repeat(35)), false)
})

test('Telefone: exige DDD e 10 ou 11 digitos', () => {
  assert.equal(isValidPhone('(11) 99999-9999'), true)
  assert.equal(isValidPhone('(11) 3333-4444'), true)
  assert.equal(isValidPhone('99999-9999'), false)
  assert.equal(isValidPhone('(11) 89999-9999'), false)
  assert.equal(isValidPhone('1'.repeat(20)), false)
})

test('Paciente: normaliza mascaras e guarda apenas digitos', () => {
  const patient = parseInput(patientCreateSchema, {
    name: '  Maria   da  Silva ',
    cpf: '529.982.247-25',
    phone: '(11) 99999-9999',
    cep: '01310-100',
    state: 'sp',
    email: ' Maria@Exemplo.com ',
    sex: '',
  })
  assert.equal(patient.name, 'Maria da Silva')
  assert.equal(patient.cpf, '52998224725')
  assert.equal(patient.phone, '11999999999')
  assert.equal(patient.cep, '01310100')
  assert.equal(patient.state, 'SP')
  assert.equal(patient.email, 'maria@exemplo.com')
  assert.equal(patient.sex, null)
})

test('Paciente: recusa CPF com 35 digitos e nome gigante', () => {
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', cpf: '1'.repeat(35) }), 'cpf')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'A'.repeat(121) }), 'name')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana123' }), 'name')
  expectInvalid(() => parseInput(patientCreateSchema, {}), 'name')
})

test('Paciente: recusa datas, opcoes e textos fora do formato', () => {
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', birthDate: '2999-01-01' }), 'birthDate')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', birthDate: '2020-02-30' }), 'birthDate')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', bloodType: 'Z+' }), 'bloodType')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', state: 'XX' }), 'state')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', cep: '123' }), 'cep')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', notes: 'x'.repeat(2001) }), 'notes')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', email: 'sem-arroba' }), 'email')
  expectInvalid(() => parseInput(patientCreateSchema, { name: 'Ana', cpf: 12345678909 }), 'cpf')
})

test('Paciente: atualizacao parcial nao exige nome, mas valida o que vier', () => {
  assert.deepEqual(parseInput(patientUpdateSchema, { city: 'São Paulo' }), { city: 'São Paulo' })
  expectInvalid(() => parseInput(patientUpdateSchema, { name: '' }), 'name')
  expectInvalid(() => parseInput(patientUpdateSchema, { phone: '123' }), 'phone')
})

test('Cadastro e login: limites de nome, e-mail e senha', () => {
  const valid = { name: 'Ana Souza', suggestedName: 'Dra. Ana', email: 'ana@exemplo.com', password: '12345678' }
  assert.equal(parseInput(registerSchema, valid).email, 'ana@exemplo.com')
  expectInvalid(() => parseInput(registerSchema, { ...valid, password: 'x'.repeat(129) }), 'password')
  expectInvalid(() => parseInput(registerSchema, { ...valid, name: 'A'.repeat(500) }), 'name')
  expectInvalid(() => parseInput(registerSchema, { ...valid, email: `${'a'.repeat(250)}@x.com` }), 'email')
  expectInvalid(() => parseInput(loginSchema, { email: 'ana@exemplo.com' }), 'password')
})

test('Campos dinamicos: limite padrao por tipo, intervalo de datas e opcoes sem repeticao', () => {
  const base = { id: 'campo', tabId: 'aba', label: 'Campo', required: false, ai: { mode: 'sem_acesso' as const } }
  assert.equal(validateDynamicFieldValue({ ...base, type: 'texto_curto' }, 'x'.repeat(500)), true)
  assert.equal(validateDynamicFieldValue({ ...base, type: 'texto_curto' }, 'x'.repeat(501)), false)
  assert.equal(validateDynamicFieldValue({ ...base, type: 'texto_longo' }, 'x'.repeat(20_001)), false)
  assert.equal(validateDynamicFieldValue({ ...base, type: 'data' }, '1850-01-01'), false)
  assert.equal(validateDynamicFieldValue({ ...base, type: 'numero' }, 1e12), false)
  const options = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]
  assert.equal(validateDynamicFieldValue({ ...base, type: 'selecao_multipla', options }, ['a', 'a']), false)
  assert.equal(validateDynamicFieldValue({ ...base, type: 'selecao_multipla', options }, ['a', 'b']), true)
})
