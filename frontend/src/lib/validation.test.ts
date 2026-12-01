import { describe, expect, it } from 'vitest'
import { formatCpf, formatPhone, maskCep, maskCpf, maskPhone, maskRg } from './masks'
import { isValidCpf, patientFormSchema, personNameError, toPatientPayload } from './validation'

describe('máscaras', () => {
  it('limita CPF a 11 dígitos e aplica pontuação', () => {
    expect(maskCpf('1'.repeat(35))).toBe('111.111.111-11')
    expect(maskCpf('5299822')).toBe('529.982.2')
    expect(maskCpf('abc52998224725')).toBe('529.982.247-25')
  })

  it('formata telefone fixo e celular', () => {
    expect(maskPhone('1133334444')).toBe('(11) 3333-4444')
    expect(maskPhone('11999998888777')).toBe('(11) 99999-8888')
    expect(maskCep('01310100999')).toBe('01310-100')
    expect(maskRg('12.345.678-x')).toBe('12345678X')
  })

  it('formata para exibição só quando o valor está no padrão', () => {
    expect(formatCpf('52998224725')).toBe('529.982.247-25')
    expect(formatPhone('11999998888')).toBe('(11) 99999-8888')
    expect(formatPhone('123')).toBe('123')
  })
})

describe('validação do paciente', () => {
  it('confere dígitos verificadores do CPF', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true)
    expect(isValidCpf('529.982.247-26')).toBe(false)
  })

  it('recusa nome com números ou acima do limite', () => {
    expect(personNameError('Ana 2')).toMatch(/apenas letras/)
    expect(personNameError('A'.repeat(121))).toMatch(/no máximo 120/)
    expect(personNameError('Maria D’Ávila-Souza')).toBeNull()
  })

  it('aceita campos opcionais vazios e envia só dígitos', () => {
    const parsed = patientFormSchema.parse({
      name: 'Maria  Silva',
      cpf: '529.982.247-25',
      phone: '(11) 99999-8888',
      email: '',
      state: 'SP',
    })
    const payload = toPatientPayload(parsed)
    expect(payload.name).toBe('Maria Silva')
    expect(payload.cpf).toBe('52998224725')
    expect(payload.phone).toBe('11999998888')
    expect(payload.email).toBeNull()
    expect(payload.state).toBe('SP')
  })

  it('aponta o campo com erro', () => {
    const result = patientFormSchema.safeParse({ name: 'Ana', cpf: '111.111.111-11', birthDate: '2999-01-01' })
    expect(result.success).toBe(false)
    const fields = result.success ? [] : result.error.issues.map((issue) => issue.path[0])
    expect(fields).toEqual(expect.arrayContaining(['cpf', 'birthDate']))
  })
})
