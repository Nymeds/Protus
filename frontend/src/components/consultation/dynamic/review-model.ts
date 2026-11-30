import type {
  ClinicalDocumentKind,
  ClinicalFormElement,
  ClinicalFormTab,
  DynamicClinicalAssertion,
  DynamicConsultationRuntime,
  DynamicEvidence,
  DynamicFieldValue,
  DynamicQuarantineItem,
  DynamicReviewPayload,
  DynamicValueVerification,
} from '@/types/forms'
import type { BadgeTone } from '@/components/ui/Badge'
import { dynamicQuarantineBlocksFinalization, safeSpeakerDisplayName } from './dynamic-voice-readiness'

/* ------------------------------------------------------------------ */
/* Utilidades de apresentação                                          */
/* ------------------------------------------------------------------ */

export function formatClock(milliseconds?: number | null) {
  if (milliseconds == null || !Number.isFinite(milliseconds)) return null
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function evidenceSpeaker(evidence: DynamicEvidence) {
  return safeSpeakerDisplayName(
    evidence.speakerDisplayName,
    evidence.participantId || evidence.speakerLabel ? 'identificada' : 'nao_identificada'
  )
}

export function evidenceKey(evidence: Pick<DynamicEvidence, 'segmentId' | 'sequence'>) {
  return `${evidence.segmentId}:${evidence.sequence}`
}

export function isEmptyFieldValue(value: unknown) {
  return value == null || value === '' || (Array.isArray(value) && value.length === 0)
}

/** Texto curto e legível para um valor de campo (rótulos de opções, Sim/Não, listas). */
export function formatFieldValue(field: ClinicalFormElement | undefined, value: unknown): string {
  if (isEmptyFieldValue(value)) return '—'
  const optionLabel = (id: unknown) =>
    field?.options?.find((option) => option.id === id)?.label ?? String(id)
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  if (field?.type === 'selecao_unica') return optionLabel(value)
  if (Array.isArray(value)) {
    if (field?.type === 'grupo_repetivel') {
      return `${value.length} ${value.length === 1 ? 'item' : 'itens'}`
    }
    return value.map(optionLabel).join(', ')
  }
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/* ------------------------------------------------------------------ */
/* Proveniência por campo                                              */
/* ------------------------------------------------------------------ */

export type ProvenanceState =
  | 'ia_nao_revisado'
  | 'ia_revisao_obrigatoria'
  | 'ia_provisorio'
  | 'confirmado_de_ia'
  | 'manual'

export interface FieldProvenance {
  state: ProvenanceState
  label: string
  tone: BadgeTone
  /** O valor atual veio da IA e ainda não foi revisado pelo profissional. */
  pending: boolean
  evidence: DynamicEvidence[]
  assertion: DynamicClinicalAssertion | null
  verification: DynamicValueVerification | null
  reviewReason: string | null
  uncertainty: string | null
  confidence: DynamicFieldValue['confidence']
}

interface AiEventMetadata {
  evidence?: unknown
  assertion?: unknown
  verification?: unknown
  reviewReason?: unknown
  uncertainty?: unknown
  confidence?: unknown
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function asString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function asAssertion(value: unknown): DynamicClinicalAssertion | null {
  return value === 'afirmado' || value === 'negado' || value === 'hipotetico' ? value : null
}

function asVerification(value: unknown): DynamicValueVerification | null {
  const record = asRecord(value)
  const status = asString(record?.status)
  return status ? { status, reason: asString(record?.reason) ?? null } : null
}

export function parseEvidenceList(value: unknown): DynamicEvidence[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((candidate, index) => {
    const evidence = asRecord(candidate)
    const quote = asString(evidence?.quote)?.trim()
    if (!evidence || !quote) return []
    return [{
      segmentId: asString(evidence.segmentId) || `evidencia-${index}`,
      sequence: typeof evidence.sequence === 'number' ? evidence.sequence : index + 1,
      quote,
      speakerLabel: asString(evidence.speakerLabel) || null,
      speakerDisplayName: asString(evidence.speakerDisplayName) || null,
      participantId: asString(evidence.participantId) || null,
      startMs: typeof evidence.startMs === 'number' ? evidence.startMs : null,
      endMs: typeof evidence.endMs === 'number' ? evidence.endMs : null,
    }]
  })
}

/**
 * Lê a origem de um campo. Para valores confirmados que vieram da IA, a fala
 * de origem é recuperada do histórico auditável (o valor confirmado perde a
 * evidência ao virar manual, mas o evento da IA continua no histórico).
 */
export function getFieldProvenance(metadata?: DynamicFieldValue | null): FieldProvenance | null {
  if (!metadata) return null
  const base = {
    assertion: asAssertion(metadata.assertion),
    verification: asVerification(metadata.verification),
    reviewReason: metadata.reviewReason ?? null,
    uncertainty: metadata.uncertainty ?? null,
    confidence: metadata.confidence ?? null,
  }

  if (metadata.source === 'ia') {
    const evidence = parseEvidenceList(metadata.evidence)
    if (metadata.reviewStatus === 'confirmado') {
      return { ...base, state: 'confirmado_de_ia', label: 'Confirmado', tone: 'ok', pending: false, evidence }
    }
    if (metadata.reviewStatus === 'revisao_obrigatoria') {
      return { ...base, state: 'ia_revisao_obrigatoria', label: 'Revisão obrigatória', tone: 'warn', pending: true, evidence }
    }
    if (metadata.reviewStatus === 'provisorio') {
      return { ...base, state: 'ia_provisorio', label: 'Provisório', tone: 'info', pending: true, evidence }
    }
    return { ...base, state: 'ia_nao_revisado', label: 'Não revisado', tone: 'info', pending: true, evidence }
  }

  // Valor manual: só mostra origem se o histórico tiver uma sugestão da IA
  // aceita sem alteração (o profissional confirmou exatamente o que veio da fala).
  const lastEvent = metadata.history?.[0]
  const lastAi = metadata.history?.find((event) => event.actorType === 'ia')
  const meta = asRecord(lastAi?.metadata) as AiEventMetadata | null
  const acceptedUnchanged = Boolean(
    lastEvent && lastAi && lastEvent.actorType !== 'ia' &&
    JSON.stringify(lastEvent.nextValue) === JSON.stringify(lastAi.nextValue)
  )
  if (acceptedUnchanged && meta) {
    return {
      state: 'confirmado_de_ia',
      label: 'Confirmado',
      tone: 'ok',
      pending: false,
      evidence: parseEvidenceList(meta.evidence),
      assertion: asAssertion(meta.assertion),
      verification: asVerification(meta.verification),
      reviewReason: null,
      uncertainty: null,
      confidence: null,
    }
  }
  return null
}

export const ASSERTION_LABELS: Record<DynamicClinicalAssertion, string> = {
  afirmado: 'Afirmado',
  negado: 'Negação',
  hipotetico: 'Hipótese',
}

export function verificationLabel(verification: DynamicValueVerification | null) {
  if (!verification) return null
  if (verification.status === 'reparado') return { label: 'Ajustado na verificação', tone: 'warn' as BadgeTone }
  if (verification.status === 'nao_verificado') return { label: 'Sem verificação', tone: 'warn' as BadgeTone }
  if (verification.status === 'nao_sustentado') return { label: 'Não sustentado', tone: 'danger' as BadgeTone }
  return null
}

/* ------------------------------------------------------------------ */
/* Quarentena                                                          */
/* ------------------------------------------------------------------ */

export const QUARANTINE_KIND_LABELS: Record<string, string> = {
  sugestao_ia: 'Sugestão para revisão',
  conflito: 'Conflito com valor do profissional',
  possivel_alucinacao: 'Não sustentado pela fala',
  sem_evidencia: 'Sem trecho de origem',
  evidencia_invalidada: 'Trecho de origem alterado',
  falante_nao_autorizado: 'Fala de participante não autorizado',
  campo_invalido: 'Valor incompatível com o campo',
  insuficiencia: 'Informação insuficiente',
  irrelevante: 'Fala sem relevância clínica',
  fala_irrelevante: 'Fala sem relevância clínica',
  alerta_risco: 'Alerta de risco',
  suicidio: 'Alerta de risco',
  transcricao_corrigida: 'Transcrição corrigida',
  transcricao_editada_pendente_revisao: 'Transcrição editada',
  falante_desconhecido: 'Voz não identificada',
  falante_desconhecido_excluido: 'Voz não identificada',
  voz_desconhecida_excluida: 'Voz não identificada',
}

export function quarantineKindLabel(kind: string) {
  return QUARANTINE_KIND_LABELS[kind] || kind.replaceAll('_', ' ')
}

export function isRiskQuarantine(item: Pick<DynamicQuarantineItem, 'kind'>) {
  return item.kind === 'alerta_risco' || item.kind === 'suicidio'
}

export interface ParsedQuarantinePayload extends DynamicReviewPayload {
  assertion?: DynamicClinicalAssertion | null
  reviewReason?: string | null
}

export function parseQuarantinePayload(item: DynamicQuarantineItem): ParsedQuarantinePayload {
  let parsed: unknown = item.payload
  try {
    if (!parsed) parsed = JSON.parse(item.payloadJson || '{}')
  } catch {
    return {}
  }

  const outer = asRecord(parsed)
  if (!outer) return {}
  const nested = asRecord(outer.payload)
  const source = nested ? { ...outer, ...nested } : outer
  const documentKind = source.documentKind === 'compartilhavel' || source.documentKind === 'restrito'
    ? source.documentKind
    : undefined

  return {
    fieldId: asString(source.fieldId),
    documentKind,
    ...(Object.prototype.hasOwnProperty.call(source, 'value') ? { value: source.value } : {}),
    valueJson: asString(source.valueJson),
    uncertainty: asString(source.uncertainty) || null,
    confidence: asString(source.confidence),
    relevanceReason: asString(source.relevanceReason) || null,
    summary: asString(source.summary) || null,
    evidence: parseEvidenceList(source.evidence),
    reviewStatus: asString(source.reviewStatus),
    aiMode: asString(source.aiMode) as DynamicReviewPayload['aiMode'],
    operation: asString(source.operation) as DynamicReviewPayload['operation'],
    kind: asString(source.kind),
    severity: asString(source.severity),
    assertion: asAssertion(source.assertion),
    reviewReason: asString(source.reviewReason) || null,
  }
}

/** Valor sugerido pelo item de quarentena, quando existir. */
export function quarantineSuggestedValue(payload: ParsedQuarantinePayload): { found: boolean; value?: unknown } {
  if (payload.value !== undefined) return { found: true, value: payload.value }
  if (payload.valueJson) {
    try {
      return { found: true, value: JSON.parse(payload.valueJson) as unknown }
    } catch {
      return { found: true, value: payload.valueJson }
    }
  }
  return { found: false }
}

/* ------------------------------------------------------------------ */
/* Índice de campos do formulário                                      */
/* ------------------------------------------------------------------ */

export interface FieldLocation {
  field: ClinicalFormElement
  tab: ClinicalFormTab
  documentKind: ClinicalDocumentKind
  documentLabel: string
  order: number
}

export function fieldLocationKey(documentKind: ClinicalDocumentKind, fieldId: string) {
  return `${documentKind}:${fieldId}`
}

export function indexFormFields(runtime: Pick<DynamicConsultationRuntime, 'definition'>) {
  const index = new Map<string, FieldLocation>()
  let order = 0
  for (const document of runtime.definition.documents) {
    for (const tab of document.tabs) {
      const ordered = [...tab.elements].sort((left, right) =>
        left.layout.y - right.layout.y || left.layout.x - right.layout.x
      )
      for (const field of ordered) {
        if (field.type === 'titulo' || field.type === 'divisor') continue
        index.set(fieldLocationKey(document.kind, field.id), {
          field,
          tab,
          documentKind: document.kind,
          documentLabel: document.label,
          order: order++,
        })
      }
    }
  }
  return index
}

/* ------------------------------------------------------------------ */
/* Fila de revisão                                                     */
/* ------------------------------------------------------------------ */

interface ReviewItemBase {
  key: string
  title: string
  /** Documento · aba (ou motivo, para itens sem campo). */
  context: string
  valueText: string | null
  evidence: DynamicEvidence[]
  statusLabel: string
  tone: BadgeTone
  assertion: DynamicClinicalAssertion | null
  reason: string | null
  uncertainty: string | null
  location: FieldLocation | null
  /** Ação de aceite disponível. */
  canAccept: boolean
  acceptValue?: unknown
  /** Bloqueia a finalização enquanto pendente. */
  blocking: boolean
}

export interface FieldReviewItem extends ReviewItemBase {
  type: 'field'
  documentKind: ClinicalDocumentKind
  fieldId: string
  provenance: FieldProvenance
  metadata: DynamicFieldValue
}

export interface QuarantineReviewItem extends ReviewItemBase {
  type: 'quarantine'
  item: DynamicQuarantineItem
  payload: ParsedQuarantinePayload
  risk: boolean
}

export type ReviewItem = FieldReviewItem | QuarantineReviewItem

export function buildReviewQueue(runtime: DynamicConsultationRuntime): ReviewItem[] {
  const index = indexFormFields(runtime)
  const quarantineItems: QuarantineReviewItem[] = []
  const fieldItems: FieldReviewItem[] = []

  for (const item of runtime.quarantine) {
    if (item.status !== 'pendente') continue
    const payload = parseQuarantinePayload(item)
    const location = payload.fieldId && payload.documentKind
      ? index.get(fieldLocationKey(payload.documentKind, payload.fieldId)) ?? null
      : null
    const suggestion = quarantineSuggestedValue(payload)
    const risk = isRiskQuarantine(item)
    const evidence = payload.evidence?.length
      ? payload.evidence
      : item.sourceText
        ? [{ segmentId: `quarentena-${item.id}`, sequence: 0, quote: item.sourceText, speakerLabel: null, startMs: null, endMs: null }]
        : []
    quarantineItems.push({
      type: 'quarantine',
      key: `q:${item.id}`,
      item,
      payload,
      risk,
      title: location?.field.label || quarantineKindLabel(item.kind),
      context: location
        ? `${quarantineKindLabel(item.kind)} · ${location.tab.label}`
        : risk ? 'Exige avaliação do profissional' : 'Sem campo de destino',
      valueText: suggestion.found ? formatFieldValue(location?.field, suggestion.value) : payload.summary || null,
      evidence,
      statusLabel: risk ? 'Risco' : quarantineKindLabel(item.kind),
      tone: risk || item.kind === 'possivel_alucinacao' ? 'danger' : 'warn',
      assertion: payload.assertion ?? null,
      reason: item.reason || payload.reviewReason || null,
      uncertainty: payload.uncertainty ?? null,
      location,
      canAccept: Boolean(location && suggestion.found && !isEmptyFieldValue(suggestion.value)),
      acceptValue: suggestion.value,
      blocking: dynamicQuarantineBlocksFinalization(item),
    })
  }

  for (const document of runtime.documents) {
    for (const [fieldId, metadata] of Object.entries(document.values)) {
      const provenance = getFieldProvenance(metadata)
      if (!provenance?.pending) continue
      const location = index.get(fieldLocationKey(document.kind, fieldId)) ?? null
      fieldItems.push({
        type: 'field',
        key: `f:${document.kind}:${fieldId}`,
        documentKind: document.kind,
        fieldId,
        provenance,
        metadata,
        title: location?.field.label || fieldId,
        context: location
          ? `${document.kind === 'restrito' ? 'Restrito' : 'Prontuário'} · ${location.tab.label}`
          : 'Campo fora do formulário atual',
        valueText: formatFieldValue(location?.field, metadata.value),
        evidence: provenance.evidence,
        statusLabel: provenance.label,
        tone: provenance.tone,
        assertion: provenance.assertion,
        reason: provenance.reviewReason,
        uncertainty: provenance.uncertainty,
        location,
        canAccept: !isEmptyFieldValue(metadata.value),
        acceptValue: metadata.value,
        blocking: false,
      })
    }
  }

  const severity = (item: QuarantineReviewItem) => (item.risk ? 0 : item.blocking ? 1 : 2)
  quarantineItems.sort((left, right) =>
    severity(left) - severity(right) ||
    (left.location?.order ?? Number.MAX_SAFE_INTEGER) - (right.location?.order ?? Number.MAX_SAFE_INTEGER) ||
    left.item.createdAt.localeCompare(right.item.createdAt)
  )
  fieldItems.sort((left, right) =>
    (left.provenance.state === 'ia_revisao_obrigatoria' ? 0 : 1) -
      (right.provenance.state === 'ia_revisao_obrigatoria' ? 0 : 1) ||
    (left.location?.order ?? Number.MAX_SAFE_INTEGER) - (right.location?.order ?? Number.MAX_SAFE_INTEGER)
  )

  return [...quarantineItems, ...fieldItems]
}

/** Itens de quarentena pendentes ligados a um campo específico. */
export function quarantineForField(
  queue: ReviewItem[],
  documentKind: ClinicalDocumentKind,
  fieldId: string
) {
  return queue.filter((entry): entry is QuarantineReviewItem =>
    entry.type === 'quarantine' &&
    entry.location?.documentKind === documentKind &&
    entry.location.field.id === fieldId
  )
}

/** Próxima seleção depois que o item atual sai da fila. */
export function nextSelectionAfterResolve(queue: ReviewItem[], resolvedKey: string) {
  const index = queue.findIndex((item) => item.key === resolvedKey)
  if (index < 0) return queue[0]?.key ?? null
  return queue[index + 1]?.key ?? queue[index - 1]?.key ?? null
}
