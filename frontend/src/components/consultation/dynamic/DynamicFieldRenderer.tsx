'use client'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlignLeft,
  CalendarDays,
  Check,
  CircleDot,
  Hash,
  ListChecks,
  Plus,
  Quote,
  Rows3,
  Sparkles,
  SquareCheck,
  Trash2,
  Type,
  X,
  type LucideIcon,
} from 'lucide-react'
import type {
  ClinicalDocumentKind,
  ClinicalFormElement,
  ClinicalFormTab,
  DynamicFieldValue,
  RepeaterColumnDefinition,
} from '@/types/forms'
import { cn } from '@/components/shared/utils'
import { Badge } from '@/components/ui/Badge'
import { FormFieldIcon, isFormFieldIconName } from '@/components/forms/FormFieldIcon'
import { FORM_CANVAS_WIDTH } from '@/lib/form-layout'
import { LIMITS } from '@/lib/validation'
import {
  ASSERTION_LABELS,
  evidenceSpeaker,
  formatClock,
  getFieldProvenance,
  verificationLabel,
  type FieldProvenance,
  type QuarantineReviewItem,
} from './review-model'

const CONTROL_CLASS = 'form-input text-sm'
const PENDING_CONTROL_CLASS = 'border-state-info-line bg-state-info-soft/50'
const MANDATORY_CONTROL_CLASS = 'border-state-warn-line bg-state-warn-soft/50'

const RUNTIME_GRID_COLUMNS = 24
const RUNTIME_ROW_TOLERANCE = 24
/** Abaixo desta largura do painel, os campos ficam empilhados. */
const GRID_MIN_WIDTH = 560

/** Fundo suave do título de seção, combinando com a marca de cor. */
const TITLE_SOFT: Record<string, string> = {}
const TITLE_SOFT_DEFAULT = 'bg-surface-subtle border-line'

/** Ícone em azulejo colorido ao lado do rótulo do campo. */
const FIELD_CHIP = 'border border-line bg-surface-subtle text-ink-muted'

/** Ícone padrão por tipo, quando o campo não escolheu um no editor. */
const TYPE_ICON: Record<string, LucideIcon> = {
  texto_curto: Type,
  texto_longo: AlignLeft,
  numero: Hash,
  data: CalendarDays,
  checkbox: SquareCheck,
  selecao_unica: CircleDot,
  selecao_multipla: ListChecks,
  grupo_repetivel: Rows3,
}

const TITLE_MARK: Record<string, string> = {
  azul: 'bg-sky-700',
  verde: 'bg-emerald-700',
  amarelo: 'bg-amber-600',
  vermelho: 'bg-red-700',
  roxo: 'bg-violet-700',
  cinza: 'bg-slate-500',
  turquesa: 'bg-primary-600',
  rosa: 'bg-rose-700',
}

export function dynamicFieldInputId(documentKind: ClinicalDocumentKind, fieldId: string) {
  return `campo-${documentKind}-${fieldId}`
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function resolveRuntimeGrid(elements: ClinicalFormElement[]) {
  const columnWidth = FORM_CANVAS_WIDTH / RUNTIME_GRID_COLUMNS
  const rowAnchors: number[] = []
  const sorted = [...elements].sort((left, right) =>
    left.layout.y - right.layout.y ||
    left.layout.x - right.layout.x ||
    left.layout.mobileOrder - right.layout.mobileOrder
  )

  return sorted.map((field) => {
    let rowIndex = rowAnchors.findIndex(
      (anchor) => Math.abs(anchor - field.layout.y) <= RUNTIME_ROW_TOLERANCE
    )
    if (rowIndex < 0) {
      rowAnchors.push(field.layout.y)
      rowIndex = rowAnchors.length - 1
    }

    const columnStart = clamp(Math.round(field.layout.x / columnWidth) + 1, 1, RUNTIME_GRID_COLUMNS)
    const requestedSpan = Math.max(3, Math.round(field.layout.width / columnWidth))
    const columnSpan = clamp(requestedSpan, 1, RUNTIME_GRID_COLUMNS - columnStart + 1)

    return { field, row: rowIndex + 1, columnStart, columnSpan }
  })
}

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    setWidth(element.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      setWidth(entries[0]?.contentRect.width ?? 0)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

/** Atributos de limite por tipo, iguais aos aplicados pelo backend. */
function limitAttributes(
  type: ClinicalFormElement['type'] | RepeaterColumnDefinition['type'],
  validation?: ClinicalFormElement['validation']
) {
  if (type === 'numero') {
    return {
      min: validation?.min ?? LIMITS.dynamicNumber.min,
      max: validation?.max ?? LIMITS.dynamicNumber.max,
      inputMode: 'decimal' as const,
    }
  }
  if (type === 'data') return { min: LIMITS.dynamicDate.min, max: LIMITS.dynamicDate.max }
  if (type === 'texto_curto' || type === 'texto_longo') {
    return {
      minLength: validation?.minLength,
      maxLength: validation?.maxLength ??
        (type === 'texto_longo' ? LIMITS.dynamicLongText.max : LIMITS.dynamicShortText.max),
    }
  }
  return {}
}

function parseNumberInput(raw: string) {
  if (raw === '') return ''
  const value = Number(raw)
  return Number.isFinite(value) ? value : ''
}

function defaultColumnValue(column: RepeaterColumnDefinition) {
  if (column.type === 'checkbox') return false
  if (column.type === 'numero') return 0
  if (column.type === 'selecao_multipla') return []
  return ''
}

interface FieldInputProps {
  field: ClinicalFormElement
  inputId: string
  value: unknown
  disabled?: boolean
  stateClass?: string
  onChange: (value: unknown) => void
}

function RepeaterInput({ field, value, disabled, onChange }: FieldInputProps) {
  const rows = Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []
  const columns = field.columns || []

  const updateCell = (rowIndex: number, column: RepeaterColumnDefinition, next: unknown) => {
    onChange(rows.map((row, index) => index === rowIndex ? { ...row, [column.id]: next } : row))
  }

  const addRow = () => {
    const row = Object.fromEntries(
      columns.filter((column) => column.required).map((column) => [column.id, defaultColumnValue(column)])
    )
    onChange([...rows, row])
  }

  return (
    <div className="space-y-2">
      {rows.map((row, rowIndex) => (
        <div key={`${field.id}-row-${rowIndex}`} className="rounded-xl border border-line bg-surface-subtle p-3 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <span className="eyebrow">Item {rowIndex + 1}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(rows.filter((_, index) => index !== rowIndex))}
              className="rounded p-1 text-ink-muted hover:bg-state-danger-soft hover:text-state-danger disabled:opacity-40"
              aria-label={`Remover item ${rowIndex + 1} de ${field.label}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {columns.map((column) => (
              <label key={column.id} className="text-sm text-ink-secondary">
                <span className="mb-1 block text-xs font-medium text-ink-secondary">
                  {column.label}{column.required ? ' *' : ''}
                </span>
                {column.type === 'checkbox' ? (
                  <span className="flex min-h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3">
                    <input
                      type="checkbox"
                      checked={Boolean(row[column.id])}
                      disabled={disabled}
                      onChange={(event) => updateCell(rowIndex, column, event.target.checked)}
                      className="rounded border-line-strong text-primary-600 focus:ring-primary-600"
                    />
                    Sim
                  </span>
                ) : column.type === 'selecao_unica' ? (
                  <select
                    value={String(row[column.id] ?? '')}
                    disabled={disabled}
                    onChange={(event) => updateCell(rowIndex, column, event.target.value)}
                    className={CONTROL_CLASS}
                  >
                    <option value="">Selecione</option>
                    {(column.options || []).map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                ) : column.type === 'selecao_multipla' ? (
                  <select
                    multiple
                    value={Array.isArray(row[column.id]) ? row[column.id] as string[] : []}
                    disabled={disabled}
                    onChange={(event) => updateCell(
                      rowIndex,
                      column,
                      Array.from(event.target.selectedOptions, (option) => option.value)
                    )}
                    className={cn(CONTROL_CLASS, 'min-h-20 py-1.5')}
                  >
                    {(column.options || []).map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={column.type === 'numero' ? 'number' : column.type === 'data' ? 'date' : 'text'}
                    value={String(row[column.id] ?? '')}
                    disabled={disabled}
                    {...limitAttributes(column.type)}
                    onChange={(event) => updateCell(
                      rowIndex,
                      column,
                      column.type === 'numero'
                        ? parseNumberInput(event.target.value)
                        : event.target.value
                    )}
                    className={CONTROL_CLASS}
                  />
                )}
              </label>
            ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={addRow}
        disabled={disabled}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-dashed border-primary-300 bg-primary-50/50 px-3 text-xs font-semibold text-primary-800 transition-colors hover:border-primary-400 hover:bg-primary-50 disabled:opacity-40"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        Adicionar item
      </button>
    </div>
  )
}

function aiCanFill(field: ClinicalFormElement) {
  return Boolean(field.ai && field.ai.mode !== 'sem_acesso')
}

function placeholderFor(field: ClinicalFormElement) {
  return aiCanFill(field) ? 'Digite ou aguarde a sugestão da conversa…' : 'Digite aqui…'
}

function FieldInput(props: FieldInputProps) {
  const { field, inputId, value, disabled, stateClass, onChange } = props
  if (field.type === 'grupo_repetivel') return <RepeaterInput {...props} />
  if (field.type === 'checkbox') {
    return (
      <label className={cn('flex min-h-10 w-fit cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-surface-subtle px-3.5 text-sm font-medium text-ink hover:border-line-strong', Boolean(value) && 'border-primary-200 bg-primary-50 text-primary-800', stateClass)}>
        <input
          id={inputId}
          type="checkbox"
          checked={Boolean(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        {Boolean(value) ? 'Sim' : 'Não'}
      </label>
    )
  }
  if (field.type === 'selecao_unica') {
    return (
      <select
        id={inputId}
        value={String(value ?? '')}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(CONTROL_CLASS, stateClass)}
      >
        <option value="">Selecione</option>
        {(field.options || []).map((option) => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
    )
  }
  if (field.type === 'selecao_multipla') {
    const selected = Array.isArray(value) ? value as string[] : []
    return (
      <div id={inputId} role="group" aria-label={field.label} tabIndex={-1} className="flex flex-wrap gap-1.5">
        {(field.options || []).map((option) => {
          const checked = selected.includes(option.id)
          return (
            <label
              key={option.id}
              className={cn(
                'inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors',
                checked
                  ? cn('border-primary-300 bg-primary-50 text-primary-800 shadow-sm', stateClass)
                  : 'border-line bg-surface-subtle text-ink-secondary hover:border-line-strong hover:bg-surface',
                disabled && 'cursor-not-allowed opacity-50'
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(event) => onChange(
                  event.target.checked
                    ? [...selected, option.id]
                    : selected.filter((current) => current !== option.id)
                )}
                className="h-4 w-4"
              />
              {option.label}
            </label>
          )
        })}
      </div>
    )
  }
  if (field.type === 'texto_longo') {
    return (
      <textarea
        id={inputId}
        value={String(value ?? '')}
        disabled={disabled}
        {...limitAttributes(field.type, field.validation)}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        placeholder={placeholderFor(field)}
        className={cn(CONTROL_CLASS, 'max-h-96 min-h-[5.5rem] resize-none py-2.5 leading-6 [field-sizing:content]', stateClass)}
      />
    )
  }
  return (
    <input
      id={inputId}
      type={field.type === 'numero' ? 'number' : field.type === 'data' ? 'date' : 'text'}
      value={String(value ?? '')}
      disabled={disabled}
      placeholder={field.type === 'texto_curto' ? placeholderFor(field) : undefined}
      {...limitAttributes(field.type, field.validation)}
      onChange={(event) => onChange(
        field.type === 'numero'
          ? parseNumberInput(event.target.value)
          : event.target.value
      )}
      className={cn(CONTROL_CLASS, stateClass)}
    />
  )
}

/** Linha de origem do valor: estado de revisão, asserção e trecho da fala. */
function ProvenanceLine({
  provenance,
  fieldLabel,
  disabled,
  onShowOrigin,
  onAccept,
  onReject,
}: {
  provenance: FieldProvenance
  fieldLabel: string
  disabled?: boolean
  onShowOrigin?: () => void
  onAccept?: () => void
  onReject?: () => void
}) {
  const first = provenance.evidence[0]
  const verification = verificationLabel(provenance.verification)
  const assertion = provenance.assertion && provenance.assertion !== 'afirmado' ? provenance.assertion : null
  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-2xs">
      <Badge tone={provenance.tone} title={provenance.pending ? 'Sugestão preenchida a partir da conversa' : 'Valor confirmado pelo profissional a partir da conversa'}>
        {provenance.pending ? provenance.label : 'Confirmado'}
      </Badge>
      {assertion ? <Badge tone={assertion === 'hipotetico' ? 'warn' : 'neutral'}>{ASSERTION_LABELS[assertion]}</Badge> : null}
      {verification && provenance.pending ? <Badge tone={verification.tone}>{verification.label}</Badge> : null}
      {first ? (
        <button
          type="button"
          onClick={onShowOrigin}
          className="flex min-w-[9rem] max-w-full flex-1 basis-40 items-center gap-1 rounded text-left text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          title={`“${first.quote}” · ${evidenceSpeaker(first)}`}
          aria-label={`Ver origem de ${fieldLabel} na transcrição`}
        >
          <Quote className="h-3 w-3 shrink-0 text-ink-muted" aria-hidden="true" />
          <span className="truncate">“{first.quote}”</span>
          <span className="shrink-0 text-ink-muted">
            {evidenceSpeaker(first)}
            {formatClock(first.startMs) ? <span className="font-mono"> {formatClock(first.startMs)}</span> : null}
            {provenance.evidence.length > 1 ? ` +${provenance.evidence.length - 1}` : ''}
          </span>
        </button>
      ) : provenance.pending ? (
        <span className="text-state-warn">Sem trecho de origem</span>
      ) : null}
      {provenance.pending && (onAccept || onReject) ? (
        <span className="ml-auto flex shrink-0 items-center">
          {onAccept ? (
            <button
              type="button"
              disabled={disabled}
              onClick={onAccept}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-state-ok hover:bg-state-ok-soft disabled:opacity-40"
              aria-label={`Aceitar sugestão de ${fieldLabel}`}
              title="Aceitar (A)"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
          {onReject ? (
            <button
              type="button"
              disabled={disabled}
              onClick={onReject}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-surface-sunken hover:text-ink disabled:opacity-40"
              aria-label={`Rejeitar sugestão de ${fieldLabel}`}
              title="Rejeitar (R)"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </span>
      ) : null}
    </div>
  )
}

export interface DynamicFieldActions {
  /** Campo recebeu foco ou foi clicado: seleciona o item na revisão. */
  onSelectField?: (fieldId: string) => void
  /** Pedido explícito para ver o trecho de origem na transcrição. */
  onShowOrigin?: (fieldId: string) => void
  onAcceptField?: (fieldId: string) => void
  onRejectField?: (fieldId: string) => void
  onOpenQuarantine?: (reviewKey: string) => void
}

export function DynamicFieldRenderer({
  field,
  documentKind,
  value,
  metadata,
  quarantine,
  selected,
  disabled,
  onChange,
  actions,
}: {
  field: ClinicalFormElement
  documentKind: ClinicalDocumentKind
  value: unknown
  metadata?: DynamicFieldValue
  quarantine?: QuarantineReviewItem[]
  selected?: boolean
  disabled?: boolean
  onChange: (value: unknown) => void
  actions?: DynamicFieldActions
}) {
  const provenance = getFieldProvenance(metadata)
  const fieldIcon = isFormFieldIconName(field.icon) ? field.icon : undefined
  const inputId = dynamicFieldInputId(documentKind, field.id)
  const stateClass = provenance?.pending
    ? provenance.state === 'ia_revisao_obrigatoria' ? MANDATORY_CONTROL_CLASS : PENDING_CONTROL_CLASS
    : undefined

  if (field.type === 'titulo') {
    return (
      <div className={cn('mt-1 flex min-h-full items-center gap-2.5 rounded-lg border px-3.5 py-2', TITLE_SOFT[field.color] || TITLE_SOFT_DEFAULT)}>
        <span className={cn('h-4 w-[3px] rounded-full', TITLE_MARK[field.color] || 'bg-ink-muted')} aria-hidden="true" />
        <h3 className="text-[13px] font-semibold uppercase tracking-[0.05em] text-ink-secondary">{field.label}</h3>
      </div>
    )
  }
  if (field.type === 'divisor') {
    return <div className="flex min-h-full items-center" aria-hidden="true"><div className="h-px flex-1 bg-line" /></div>
  }

  const TypeIcon = TYPE_ICON[field.type] || Type
  return (
    <div
      data-field-key={`${documentKind}:${field.id}`}
      className={cn(
        'group/field h-full rounded-lg border border-line bg-surface px-3.5 pb-3.5 pt-3 transition-[border-color,box-shadow]',
        'hover:border-line-strong focus-within:border-primary-300 focus-within:shadow-[0_0_0_3px_rgb(227_240_250)]',
        provenance?.pending && (provenance.state === 'ia_revisao_obrigatoria' ? 'border-state-warn-line' : 'border-state-info-line'),
        selected && 'border-primary-300 shadow-[0_0_0_3px_rgb(227_240_250)]'
      )}
      onFocusCapture={() => {
        if (provenance?.pending || quarantine?.length) actions?.onSelectField?.(field.id)
      }}
    >
      <div className="mb-2.5 flex min-w-0 items-center gap-2.5">
        <span
          className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', FIELD_CHIP)}
          aria-hidden="true"
        >
          {fieldIcon
            ? <FormFieldIcon name={fieldIcon} className="h-3.5 w-3.5" aria-hidden="true" />
            : <TypeIcon className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <label htmlFor={inputId} className="block truncate text-[13px] font-semibold leading-5 text-ink">
            {field.label}{field.required ? <span className="text-state-danger" aria-hidden="true"> *</span> : null}
          </label>
          {field.helpText ? (
            <p className="truncate text-2xs text-ink-muted" title={field.helpText}>{field.helpText}</p>
          ) : null}
        </div>
        {aiCanFill(field) ? (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded border border-line bg-surface-subtle px-1.5 py-0.5 text-2xs font-medium text-ink-muted"
            title="A IA pode sugerir este campo a partir da conversa; nada entra sem a sua revisão."
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Assistido por IA
          </span>
        ) : null}
      </div>

      <FieldInput
        field={field}
        inputId={inputId}
        value={value}
        disabled={disabled}
        stateClass={stateClass}
        onChange={onChange}
      />

      {provenance ? (
        <ProvenanceLine
          provenance={provenance}
          fieldLabel={field.label}
          disabled={disabled}
          onShowOrigin={() => (actions?.onShowOrigin ?? actions?.onSelectField)?.(field.id)}
          onAccept={actions?.onAcceptField ? () => actions.onAcceptField?.(field.id) : undefined}
          onReject={actions?.onRejectField ? () => actions.onRejectField?.(field.id) : undefined}
        />
      ) : null}

      {quarantine?.length ? (
        <div className="mt-1 space-y-1">
          {quarantine.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => actions?.onOpenQuarantine?.(entry.key)}
              className={cn(
                'flex w-full min-w-0 items-center gap-2 rounded-control border px-2 py-1 text-left text-2xs',
                entry.tone === 'danger'
                  ? 'border-state-danger-line bg-state-danger-soft text-state-danger'
                  : 'border-state-warn-line bg-state-warn-soft text-state-warn'
              )}
            >
              <span className="shrink-0 font-semibold">Em quarentena</span>
              {entry.assertion && entry.assertion !== 'afirmado' ? <span className="shrink-0">· {ASSERTION_LABELS[entry.assertion]}</span> : null}
              <span className="min-w-0 flex-1 truncate">
                {entry.valueText ? `“${entry.valueText}”` : entry.reason}
              </span>
              <span className="shrink-0 underline underline-offset-2">Revisar</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function DynamicTabRenderer({
  tab,
  documentKind,
  values,
  metadata,
  quarantineByField,
  selectedFieldId,
  disabled,
  onChange,
  actions,
}: {
  tab: ClinicalFormTab
  documentKind: ClinicalDocumentKind
  values: Record<string, unknown>
  metadata: Record<string, DynamicFieldValue>
  quarantineByField?: Map<string, QuarantineReviewItem[]>
  selectedFieldId?: string | null
  disabled?: boolean
  onChange: (fieldId: string, value: unknown) => void
  actions?: DynamicFieldActions
}) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>()
  const useGrid = width >= GRID_MIN_WIDTH
  const ordered = useMemo(
    () => [...tab.elements].sort((left, right) => left.layout.mobileOrder - right.layout.mobileOrder),
    [tab.elements]
  )
  const grid = useMemo(() => resolveRuntimeGrid(tab.elements), [tab.elements])

  const renderField = (field: ClinicalFormElement) => (
    <DynamicFieldRenderer
      field={field}
      documentKind={documentKind}
      value={values[field.id]}
      metadata={metadata[field.id]}
      quarantine={quarantineByField?.get(field.id)}
      selected={selectedFieldId === field.id}
      disabled={disabled}
      onChange={(value) => onChange(field.id, value)}
      actions={actions}
    />
  )

  return (
    <div ref={containerRef}>
      {useGrid ? (
        <div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-3">
          {grid.map(({ field, row, columnStart, columnSpan }) => (
            <div
              key={field.id}
              className="min-w-0"
              style={{ gridColumn: `${columnStart} / span ${columnSpan}`, gridRow: row }}
            >
              {renderField(field)}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {ordered.map((field) => <div key={field.id}>{renderField(field)}</div>)}
        </div>
      )}
    </div>
  )
}
