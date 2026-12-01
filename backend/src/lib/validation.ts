import { z } from 'zod'

/**
 * Regras de entrada compartilhadas pelos controllers. Os mesmos limites existem
 * em frontend/src/lib/validation.ts; ao mudar um lado, mude o outro.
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
  specialty: { min: 2, max: 80 },
  shiftLabel: { min: 1, max: 40 },
  shiftsPerAgenda: { max: 6 },
  reason: { min: 3, max: 500 },
  search: { max: 120 },
  /** Campos dinamicos sem maxLength declarado no formulario. */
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

// Letras (com acento), espacos, apostrofo, ponto e hifen; precisa ter ao menos duas letras.
const PERSON_NAME_PATTERN = /^[\p{L}][\p{L}\p{M} .'’-]*$/u
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

export function onlyDigits(value: string) {
  return value.replace(/\D/g, '')
}

export function collapseSpaces(value: string) {
  return value.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim()
}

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

/** Telefone brasileiro com DDD: fixo (10 digitos) ou celular iniciado por 9 (11 digitos). */
export function isValidPhone(value: string) {
  const digits = onlyDigits(value)
  if (!/^[1-9]{2}/.test(digits)) return false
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

function todayIso() {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function personNameSchema(label: string, limits: { min: number; max: number } = LIMITS.personName) {
  return z
    .string({ error: `Informe ${label}` })
    .transform(collapseSpaces)
    .pipe(
      z
        .string()
        .min(limits.min, `${capitalize(label)} deve ter pelo menos ${limits.min} caracteres`)
        .max(limits.max, `${capitalize(label)} deve ter no máximo ${limits.max} caracteres`)
        .regex(PERSON_NAME_PATTERN, `${capitalize(label)} deve conter apenas letras, espaços, apóstrofo, ponto ou hífen`)
    )
}

export function boundedTextSchema(label: string, max: number, min = 1) {
  return z
    .string({ error: `${capitalize(label)} deve ser um texto` })
    .transform((value) => value.replace(CONTROL_CHARS, '').trim())
    .pipe(
      z
        .string()
        .min(min, min > 1 ? `${capitalize(label)} deve ter pelo menos ${min} caracteres` : `Informe ${label}`)
        .max(max, `${capitalize(label)} deve ter no máximo ${max} caracteres`)
    )
}

export const emailSchema = z
  .string({ error: 'Informe um e-mail válido' })
  .transform((value) => value.trim().toLowerCase())
  .pipe(
    z
      .string()
      .min(1, 'Informe um e-mail válido')
      .max(LIMITS.email.max, `O e-mail deve ter no máximo ${LIMITS.email.max} caracteres`)
      .regex(EMAIL_PATTERN, 'Informe um e-mail válido')
  )

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

/** Campo opcional: string vazia vira null (limpa o valor). */
function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) => (typeof value === 'string' && !value.trim() ? null : value),
    schema.nullable().optional()
  )
}

const cpfSchema = z
  .string({ error: 'CPF inválido' })
  .refine((value) => /^[\d.\-\s]*$/.test(value), 'O CPF deve conter apenas números')
  .transform(onlyDigits)
  .refine((value) => value.length === 11, 'O CPF deve ter 11 dígitos')
  .refine(isValidCpf, 'CPF inválido')

const rgSchema = z
  .string({ error: 'RG inválido' })
  .transform((value) => value.replace(/[.\-\s/]/g, '').toUpperCase())
  .pipe(
    z
      .string()
      .min(LIMITS.rg.min, `O RG deve ter entre ${LIMITS.rg.min} e ${LIMITS.rg.max} caracteres`)
      .max(LIMITS.rg.max, `O RG deve ter entre ${LIMITS.rg.min} e ${LIMITS.rg.max} caracteres`)
      .regex(/^(?=.*\d)[A-Z0-9]+$/, 'O RG deve conter apenas letras e números')
  )

function phoneSchema(label: string) {
  return z
    .string({ error: `${capitalize(label)} inválido` })
    .refine((value) => /^[\d()\-\s+]*$/.test(value), `${capitalize(label)} deve conter apenas números`)
    .transform((value) => {
      const digits = onlyDigits(value)
      return digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits
    })
    .refine(isValidPhone, `${capitalize(label)} inválido. Use DDD + número, ex.: (11) 99999-9999`)
}

const cepSchema = z
  .string({ error: 'CEP inválido' })
  .refine((value) => /^[\d.\-\s]*$/.test(value), 'O CEP deve conter apenas números')
  .transform(onlyDigits)
  .refine((value) => value.length === 8, 'O CEP deve ter 8 dígitos')

const birthDateSchema = z
  .string({ error: 'Data de nascimento inválida' })
  .trim()
  .refine(isValidIsoDate, 'Data de nascimento inválida')
  .refine((value) => value >= '1900-01-01', 'A data de nascimento deve ser posterior a 1900')
  .refine((value) => value <= todayIso(), 'A data de nascimento não pode estar no futuro')

const patientFields = {
  name: personNameSchema('o nome do paciente'),
  socialName: optional(personNameSchema('o nome social')),
  cpf: optional(cpfSchema),
  rg: optional(rgSchema),
  birthDate: optional(birthDateSchema),
  sex: optional(z.enum(PATIENT_SEX_OPTIONS, { error: 'Sexo inválido' })),
  maritalStatus: optional(z.enum(MARITAL_STATUS_OPTIONS, { error: 'Estado civil inválido' })),
  phone: optional(phoneSchema('telefone')),
  whatsapp: optional(phoneSchema('WhatsApp')),
  email: optional(emailSchema),
  cep: optional(cepSchema),
  address: optional(boundedTextSchema('o logradouro', LIMITS.address.max)),
  addressNumber: optional(
    boundedTextSchema('o número', LIMITS.addressNumber.max)
      .refine((value) => /^[0-9A-Za-z/\- ]+$/.test(value), 'O número deve conter apenas números, letras, "/" ou "-" (ex.: 120, 45B, S/N)')
  ),
  neighborhood: optional(boundedTextSchema('o bairro', LIMITS.neighborhood.max)),
  city: optional(personNameSchema('a cidade', { min: 2, max: LIMITS.city.max })),
  state: optional(
    z
      .string({ error: 'Estado inválido' })
      .transform((value) => value.trim().toUpperCase())
      .pipe(z.enum(BRAZILIAN_STATES, { error: 'Informe a sigla de um estado brasileiro (ex.: SP)' }))
  ),
  emergencyContact: optional(personNameSchema('o contato de emergência')),
  emergencyPhone: optional(phoneSchema('telefone de emergência')),
  bloodType: optional(z.enum(BLOOD_TYPES, { error: 'Tipo sanguíneo inválido' })),
  allergies: optional(boundedTextSchema('as alergias', LIMITS.clinicalShortText.max)),
  chronicDiseases: optional(boundedTextSchema('as doenças crônicas', LIMITS.clinicalShortText.max)),
  notes: optional(boundedTextSchema('as observações', LIMITS.notes.max)),
  quickCreated: z.boolean({ error: 'quickCreated deve ser verdadeiro ou falso' }).optional(),
}

export const patientCreateSchema = z.object(patientFields).strip()
export const patientUpdateSchema = z.object(patientFields).partial().strip()

export const registerSchema = z.object({
  name: personNameSchema('o nome completo'),
  suggestedName: boundedTextSchema('o nome sugerido', LIMITS.suggestedName.max, LIMITS.suggestedName.min),
  email: emailSchema,
  password: z
    .string({ error: 'Informe a senha' })
    .min(LIMITS.password.min, `A senha deve ter pelo menos ${LIMITS.password.min} caracteres`)
    .max(LIMITS.password.max, `A senha deve ter no máximo ${LIMITS.password.max} caracteres`),
})

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ error: 'Informe a senha' })
    .min(1, 'Informe e-mail e senha')
    .max(LIMITS.password.max, 'E-mail ou senha inválidos'),
})

export const agendaTextSchema = z.object({
  title: boundedTextSchema('o nome da agenda', LIMITS.agendaTitle.max, LIMITS.agendaTitle.min),
  specialty: boundedTextSchema('a especialidade da agenda', LIMITS.specialty.max, LIMITS.specialty.min),
})

export const reasonSchema = boundedTextSchema('o motivo', LIMITS.reason.max, LIMITS.reason.min)

export class InputValidationError extends Error {
  readonly status = 400
  readonly fieldErrors: Record<string, string>

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message)
    this.name = 'InputValidationError'
    this.fieldErrors = fieldErrors
  }
}

/** Valida a entrada e lanca InputValidationError com a primeira mensagem e o mapa por campo. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input ?? {})
  if (result.success) return result.data
  const fieldErrors: Record<string, string> = {}
  for (const issue of result.error.issues) {
    const key = issue.path.map(String).join('.') || '_'
    if (!fieldErrors[key]) fieldErrors[key] = issue.message
  }
  const first = result.error.issues[0]
  throw new InputValidationError(first?.message || 'Dados inválidos', fieldErrors)
}

export function validationErrorBody(error: InputValidationError) {
  return { error: error.message, code: 'VALIDATION_ERROR', fieldErrors: error.fieldErrors }
}
