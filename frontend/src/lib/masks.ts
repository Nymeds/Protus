/** Mascaras de digitacao e formatacao de exibicao para documentos brasileiros. */

export function onlyDigits(value: string | null | undefined) {
  return (value || '').replace(/\D/g, '')
}

export function maskCpf(value: string) {
  const digits = onlyDigits(value).slice(0, 11)
  return digits
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2')
}

export function maskPhone(value: string) {
  const digits = onlyDigits(value).slice(0, 11)
  if (digits.length <= 2) return digits ? `(${digits}` : ''
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`
}

export function maskCep(value: string) {
  const digits = onlyDigits(value).slice(0, 8)
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits
}

/** RG varia por estado: mantem letras e numeros, sem pontuacao. */
export function maskRg(value: string) {
  return value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14)
}

export function maskUf(value: string) {
  return value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2)
}

/** Formata para exibicao; valores fora do padrao sao mostrados como vieram. */
export function formatCpf(value?: string | null) {
  if (!value) return ''
  return onlyDigits(value).length === 11 ? maskCpf(value) : value
}

export function formatPhone(value?: string | null) {
  if (!value) return ''
  const length = onlyDigits(value).length
  return length === 10 || length === 11 ? maskPhone(value) : value
}

export function formatCep(value?: string | null) {
  if (!value) return ''
  return onlyDigits(value).length === 8 ? maskCep(value) : value
}
