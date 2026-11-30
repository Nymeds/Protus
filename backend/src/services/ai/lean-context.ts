import type { FormRuntimeManifest } from '../clinical-forms.service'

/**
 * Contexto enxuto para o modelo.
 *
 * O manifesto publicado repete em cada campo as mesmas regras de evidencia e
 * inferencias proibidas; os ids de segmento sao cuids longos que o modelo
 * precisa copiar de volta. Aqui:
 * - regras repetidas em boa parte dos campos sobem para `regrasComuns`;
 * - cada campo leva so o que tem de proprio;
 * - valores atuais vazios ou de campos sem acesso nao vao;
 * - segmentos recebem referencias curtas (S1, S2...) traduzidas no retorno.
 */

type ManifestField = FormRuntimeManifest['documents'][number]['fields'][number]
type PolicyListKey = 'allowedEvidence' | 'prohibitedInferences' | 'examples' | 'counterexamples'

const POLICY_LISTS: PolicyListKey[] = ['allowedEvidence', 'prohibitedInferences', 'examples', 'counterexamples']

/** Fracao minima de campos com a mesma regra para ela virar regra comum. */
const SHARED_RULE_THRESHOLD = 0.5

function sharedRules(fields: ManifestField[]) {
  const shared = {} as Record<PolicyListKey, string[]>
  for (const key of POLICY_LISTS) {
    const counts = new Map<string, number>()
    for (const field of fields) {
      for (const rule of new Set(field.ai[key] || [])) counts.set(rule, (counts.get(rule) || 0) + 1)
    }
    shared[key] = Array.from(counts.entries())
      .filter(([, count]) => fields.length > 1 && count / fields.length >= SHARED_RULE_THRESHOLD)
      .map(([rule]) => rule)
  }
  return shared
}

function compactField(field: ManifestField, shared: Record<PolicyListKey, string[]>) {
  const own = (key: PolicyListKey) => {
    const common = new Set(shared[key])
    const rules = (field.ai[key] || []).filter((rule) => !common.has(rule))
    return rules.length ? rules : undefined
  }
  return {
    id: field.id,
    label: field.label,
    type: field.type,
    ...(field.semanticRole ? { semanticRole: field.semanticRole } : {}),
    mode: field.ai.mode,
    ...(field.ai.description ? { description: field.ai.description } : {}),
    ...(field.ai.expectedFormat ? { expectedFormat: field.ai.expectedFormat } : {}),
    ...(own('allowedEvidence') ? { allowedEvidence: own('allowedEvidence') } : {}),
    ...(own('prohibitedInferences') ? { prohibitedInferences: own('prohibitedInferences') } : {}),
    ...(own('examples') ? { examples: own('examples') } : {}),
    ...(own('counterexamples') ? { counterexamples: own('counterexamples') } : {}),
    ...(field.options?.length ? { options: field.options.map((option) => ({ id: option.id, label: option.label })) } : {}),
    ...(field.columns?.length
      ? {
          columns: field.columns.map((column) => ({
            id: column.id,
            label: column.label,
            type: column.type,
            ...(column.required ? { required: true } : {}),
            ...(column.options?.length ? { options: column.options.map((option) => ({ id: option.id, label: option.label })) } : {}),
          })),
        }
      : {}),
    ...(field.validation && Object.keys(field.validation).length ? { validation: field.validation } : {}),
  }
}

/** Manifesto so com campos que aceitam IA, sem regras repetidas. */
export function compactManifestForModel(manifest: FormRuntimeManifest) {
  const writable = manifest.documents.flatMap((document) =>
    document.fields.filter((field) => field.ai.mode !== 'sem_acesso')
  )
  const shared = sharedRules(writable)
  return {
    specialtyCode: manifest.specialtyCode,
    templateName: manifest.templateName,
    regrasComuns: shared,
    documents: manifest.documents
      .map((document) => ({
        kind: document.kind,
        label: document.label,
        fields: document.fields
          .filter((field) => field.ai.mode !== 'sem_acesso')
          .map((field) => compactField(field, shared)),
      }))
      .filter((document) => document.fields.length),
  }
}

function isEmptyValue(value: unknown) {
  if (value == null) return true
  if (typeof value === 'string') return !value.trim()
  if (Array.isArray(value)) return value.length === 0
  return false
}

/** Valores atuais apenas dos campos que a IA pode tocar e que tem conteudo. */
export function compactCurrentValues(manifest: FormRuntimeManifest, values: Record<string, unknown>) {
  const writable = new Set(
    manifest.documents.flatMap((document) =>
      document.fields.filter((field) => field.ai.mode !== 'sem_acesso').map((field) => field.id)
    )
  )
  return Object.fromEntries(
    Object.entries(values).filter(([fieldId, value]) => writable.has(fieldId) && !isEmptyValue(value))
  )
}

/** Remove chaves nulas/indefinidas de um objeto raso (menos tokens, mesmo significado). */
export function withoutEmpty<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== null && item !== undefined && item !== false)
  ) as Partial<T>
}

export interface SegmentRefs {
  refOf(segmentId: string): string
  segmentIdOf(ref: string): string | null
}

/** Referencias curtas e estaveis por chamada: S1, S2... na ordem recebida. */
export function buildSegmentRefs(segments: Array<{ id: string }>): SegmentRefs {
  const byId = new Map<string, string>()
  const byRef = new Map<string, string>()
  segments.forEach((segment, index) => {
    const ref = `S${index + 1}`
    byId.set(segment.id, ref)
    byRef.set(ref, segment.id)
  })
  return {
    refOf: (segmentId) => byId.get(segmentId) || segmentId,
    segmentIdOf: (ref) => {
      const normalized = String(ref || '').trim().toUpperCase()
      return byRef.get(normalized) || (byId.has(ref) ? ref : null)
    },
  }
}

/** Tamanho aproximado em tokens (4 caracteres por token), para relatorio. */
export function approximateTokens(value: unknown) {
  return Math.ceil(JSON.stringify(value).length / 4)
}
