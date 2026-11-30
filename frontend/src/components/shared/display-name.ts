interface NamedUser {
  name?: string | null
  suggestedName?: string | null
  email?: string | null
}

const TITLE_ONLY = /^(dr|dra|dr\(a\)|psic|psi)\.?$/i

/**
 * Nome usado na saudação e na navegação. Ignora valores que não servem como
 * forma de tratamento (vazio, só o título ou um e-mail digitado no campo).
 */
export function displayName(user?: NamedUser | null) {
  const suggested = user?.suggestedName?.trim() || ''
  if (suggested && !suggested.includes('@') && !TITLE_ONLY.test(suggested)) return suggested

  const name = user?.name?.trim() || ''
  if (name && !name.includes('@')) return name

  const local = (user?.email || '').split('@')[0]
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : ''
}

export function initials(value: string) {
  const parts = value
    .replace(/^(dra?|dr\(a\)|psic?)\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
  if (!parts.length) return '?'
  const first = parts[0].charAt(0)
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : ''
  return (first + last).toUpperCase()
}

export function greeting(date = new Date()) {
  const hour = date.getHours()
  if (hour < 12) return 'Bom dia'
  if (hour < 18) return 'Boa tarde'
  return 'Boa noite'
}
