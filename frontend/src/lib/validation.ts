import { z } from 'zod'
import { onlyDigits } from './masks'

/**
 * Mesmos limites de backend/src/lib/validation.ts. O backend continua sendo a
 * validacao final; aqui o objetivo e avisar antes de enviar.
 */
export const LIMITS = {
  personName: { min: 2, max: 120 },
  suggestedName: { min: 2, max: 60 },
  email: { max: 254 },
  password: { min: 8, max: 128 },
  rg: { min: 5, max: 14 },
  address: { max: 160 },
  addressNumber: { max: 10 },
  neighborhood: { max: 80 },
  city: { max: 80 },
  clinicalShortText: { max: 500 },
  notes: { max: 2000 },
  agendaTitle: { min: 2, max: 80 },
  shiftLabel: { max: 40 },
  reason: { min: 3, max: 500 },
  search: { max: 120 },
  dynamicShortText: { max: 500 },
  dynamicLongText: { max: 20_000 },
  dynamicNumber: { min: -1_000_000, max: 1_000_000 },
  dynamicDate: { min: '1900-01-01', max: '2100-12-31' },
} as const

export const BRAZILIAN_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const
export const PATIENT_SEX_OPTIONS = ['Masculino', 'Feminino', 'Outro'] as const
export const MARITAL_STATUS_OPTIONS = [
  'Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)', 'União estável',
] as const
export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const

const PERSON_NAME_PATTERN = /^[\p{L}][\p{L}\p{M} .'’-]*$/u
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function isValidCpf(value: string) {
  const digits = onlyDigits(value)
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false
  const checkDigit = (length: number) => {
    let sum = 0
    for (let index = 0; index < length; index += 1) {
      sum += Number(digits[index]) * (length + 1 - index)
    }
    const rest = (sum * 10) % 11
    return rest === 10 ? 0 : rest
  }
  return checkDigit(9) === Number(digits[9]) && checkDigit(10) === Number(digits[10])
}

export function isValidPhone(value: string) {
  const digits = onlyDigits(value)
  if (digits.length === 10) return /^[1-9]{2}[2-5]\d{7}$/.test(digits)
  if (digits.length === 11) return /^[1-9]{2}9\d{8}$/.test(digits)
  return false
}

export function isValidIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
}

export function todayIso() {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Retorna a mensagem de erro de um nome de pessoa, ou null se estiver valido. */
export function personNameError(value: string, label = 'O nome', limits: { min: number; max: number } = LIMITS.personName) {
  const name = value.replace(/\s+/g, ' ').trim()
  if (name.length < limits.min) return `${label} deve ter pelo menos ${limits.min} caracteres`
  if (name.length > limits.max) return `${label} deve ter no máximo ${limits.max} caracteres`
  if (!PERSON_NAME_PATTERN.test(name)) return `${label} deve conter apenas letras, espaços, apóstrofo, ponto ou hífen`
  return null
}

export function personName(label = 'O nome', limits: { min: number; max: number } = LIMITS.personName) {
  return z.string().superRefine((value, context) => {
    const message = personNameError(value, label, limits)
    if (message) context.addIssue({ code: 'custom', message })
  })
}

function optionalText<T extends z.ZodTypeAny>(schema: T) {
  return z.union([z.literal(''), schema]).optional().nullable()
}

function maxText(label: string, max: number) {
  return z.string().trim().max(max, `${label} deve ter no máximo ${max} caracteres`)
}

export const emailField = z
  .string()
  .trim()
  .max(LIMITS.email.max, `O e-mail deve ter no máximo ${LIMITS.email.max} caracteres`)
  .regex(EMAIL_PATTERN, 'Informe um e-mail válido')

const phoneField = (label: string) =>
  z.string().refine(isValidPhone, `${label} inválido. Use DDD + número, ex.: (11) 99999-9999`)

export const patientFormSchema = z.object({
  name: personName('O nome'),
  socialName: optionalText(personName('O nome social')),
  cpf: optionalText(
    z.string()
      .refine((value) => onlyDigits(value).length === 11, 'O CPF deve ter 11 dígitos')
      .refine(isValidCpf, 'CPF inválido: confira os dígitos')
  ),
  rg: optionalText(
    z.string()
      .min(LIMITS.rg.min, `O RG deve ter entre ${LIMITS.rg.min} e ${LIMITS.rg.max} caracteres`)
      .max(LIMITS.rg.max, `O RG deve ter entre ${LIMITS.rg.min} e ${LIMITS.rg.max} caracteres`)
      .regex(/^(?=.*\d)[0-9A-Z]+$/, 'O RG deve conter apenas letras e números')
  ),
  birthDate: optionalText(
    z.string()
      .refine(isValidIsoDate, 'Data de nascimento inválida')
      .refine((value) => value >= '1900-01-01', 'A data de nascimento deve ser posterior a 1900')
      .refine((value) => value <= todayIso(), 'A data de nascimento não pode estar no futuro')
  ),
  sex: optionalText(z.enum(PATIENT_SEX_OPTIONS)),
  maritalStatus: optionalText(z.enum(MARITAL_STATUS_OPTIONS)),
  phone: optionalText(phoneField('Telefone')),
  whatsapp: optionalText(phoneField('WhatsApp')),
  email: optionalText(emailField),
  cep: optionalText(z.string().refine((value) => onlyDigits(value).length === 8, 'O CEP deve ter 8 dígitos')),
  address: optionalText(maxText('O logradouro', LIMITS.address.max)),
  addressNumber: optionalText(
    maxText('O número', LIMITS.addressNumber.max)
      .regex(/^[0-9A-Za-z/\- ]+$/, 'Use apenas números, letras, "/" ou "-" (ex.: 120, 45B, S/N)')
  ),
  neighborhood: optionalText(maxText('O bairro', LIMITS.neighborhood.max)),
  city: optionalText(personName('A cidade', { min: 2, max: LIMITS.city.max })),
  state: optionalText(z.enum(BRAZILIAN_STATES, { error: 'Selecione um estado' })),
  emergencyContact: optionalText(personName('O contato de emergência')),
  emergencyPhone: optionalText(phoneField('Telefone de emergência')),
  bloodType: optionalText(z.enum(BLOOD_TYPES)),
  allergies: optionalText(maxText('Alergias', LIMITS.clinicalShortText.max)),
  chronicDiseases: optionalText(maxText('Doenças crônicas', LIMITS.clinicalShortText.max)),
  notes: optionalText(maxText('Observações', LIMITS.notes.max)),
})

export type PatientFormValues = z.infer<typeof patientFormSchema>

/** Converte o formulario para o corpo da API: mascaras viram digitos e vazios viram null. */
export function toPatientPayload(values: PatientFormValues) {
  const digits = (value?: string | null) => (value ? onlyDigits(value) : null)
  const text = (value?: string | null) => {
    const trimmed = value?.replace(/\s+/g, ' ').trim()
    return trimmed ? trimmed : null
  }
  return {
    name: values.name.replace(/\s+/g, ' ').trim(),
    socialName: text(values.socialName),
    cpf: digits(values.cpf),
    rg: text(values.rg),
    birthDate: text(values.birthDate),
    sex: text(values.sex),
    maritalStatus: text(values.maritalStatus),
    phone: digits(values.phone),
    whatsapp: digits(values.whatsapp),
    email: text(values.email)?.toLowerCase() ?? null,
    cep: digits(values.cep),
    address: text(values.address),
    addressNumber: text(values.addressNumber),
    neighborhood: text(values.neighborhood),
    city: text(values.city),
    state: text(values.state),
    emergencyContact: text(values.emergencyContact),
    emergencyPhone: digits(values.emergencyPhone),
    bloodType: text(values.bloodType),
    allergies: values.allergies?.trim() || null,
    chronicDiseases: values.chronicDiseases?.trim() || null,
    notes: values.notes?.trim() || null,
  }
}
