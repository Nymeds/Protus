'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CornerDownLeft, Loader2, PencilLine, X } from 'lucide-react'
import type { ClinicalDocumentKind, ClinicalFormElement } from '@/types/forms'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Kbd } from '@/components/ui/Kbd'
import { Mascote } from '@/components/ui/Mascote'
import { PanelEmpty } from '@/components/ui/Panel'
import { cn } from '@/components/shared/utils'
import {
  ASSERTION_LABELS,
  evidenceKey,
  evidenceSpeaker,
  formatClock,
  quarantineSuggestedValue,
  verificationLabel,
  type FieldLocation,
  type QuarantineReviewItem,
  type ReviewItem,
} from './review-model'

export interface ReviewActions {
  onSelect: (key: string) => void
  onMove: (delta: number) => void
  onAccept: (item: ReviewItem) => void
  onReject: (item: ReviewItem) => void
  onEdit: (item: ReviewItem) => void
  onRestore: (item: QuarantineReviewItem, fieldId: string, documentKind: ClinicalDocumentKind, value: unknown) => void
  onCancelEdit: () => void
}

function toEditorValue(value: unknown) {
  if (value == null) return ''
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

function parseEditorValue(field: ClinicalFormElement | undefined, value: string) {
  if (!field) return value
  if (field.type === 'checkbox') return value === 'true'
  if (field.type === 'numero') return Number(value)
  if (field.type === 'selecao_multipla' || field.type === 'grupo_repetivel') return JSON.parse(value)
  return value
}

function acceptLabel(item: ReviewItem) {
  return item.type === 'quarantine' ? 'Aplicar ao campo' : 'Aceitar'
}

function rejectLabel(item: ReviewItem) {
  if (item.type === 'field') return 'Rejeitar'
  return item.risk ? 'Marcar como avaliado' : 'Descartar'
}

/** Editor para aplicar manualmente um item de quarentena a um campo. */
function QuarantineRestoreEditor({
  item,
  fields,
  busy,
  onRestore,
  onCancel,
}: {
  item: QuarantineReviewItem
  fields: FieldLocation[]
  busy: boolean
  onRestore: ReviewActions['onRestore']
  onCancel: () => void
}) {
  const suggestion = quarantineSuggestedValue(item.payload)
  const [target, setTarget] = useState(
    item.location ? `${item.location.documentKind}:${item.location.field.id}` : ''
  )
  const [value, setValue] = useState(toEditorValue(suggestion.found ? suggestion.value : item.item.sourceText || ''))
  const [error, setError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const selected = fields.find((option) => `${option.documentKind}:${option.field.id}` === target)

  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  const submit = () => {
    if (!selected) return
    try {
      const parsed = parseEditorValue(selected.field, value)
      setError(null)
      onRestore(item, selected.field.id, selected.documentKind, parsed)
    } catch {
      setError('Revise o formato do valor antes de aplicar.')
    }
  }

  return (
    <div
      className="mt-2 space-y-2 rounded-control border border-line bg-surface p-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault()
          submit()
        }
      }}
    >
      <label className="block">
        <span className="text-2xs font-medium text-ink-secondary">Campo de destino</span>
        <select
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          className="form-input mt-1 py-1.5 text-xs"
        >
          <option value="">Selecione o campo</option>
          {fields.map((option) => (
            <option key={`${option.documentKind}:${option.field.id}`} value={`${option.documentKind}:${option.field.id}`}>
              {option.documentKind === 'restrito' ? 'Restrito' : 'Prontuário'} · {option.tab.label} · {option.field.label}
            </option>
          ))}
        </select>
      </label>
      {selected?.field.type === 'checkbox' ? (
        <select value={value} onChange={(event) => setValue(event.target.value)} className="form-input py-1.5 text-xs" aria-label="Valor revisado">
          <option value="true">Sim</option>
          <option value="false">Não</option>
        </select>
      ) : (
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="form-input min-h-20 resize-y text-xs leading-5"
          aria-label="Valor revisado"
          placeholder={selected?.field.type === 'grupo_repetivel' ? 'Lista em JSON' : 'Valor revisado'}
        />
      )}
      {error ? <p className="text-2xs text-state-danger" role="alert">{error}</p> : null}
      <div className="flex items-center gap-1.5">
        <Button size="xs" variant="primary" onClick={submit} disabled={!selected || !value.trim() || busy}>
          <CornerDownLeft className="h-3 w-3" aria-hidden="true" /> Aplicar como manual
        </Button>
        <Button size="xs" variant="ghost" onClick={onCancel}>Cancelar</Button>
        <span className="ml-auto hidden text-2xs text-ink-muted xl:inline"><Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd></span>
      </div>
    </div>
  )
}

function ReviewDetail({
  item,
  busy,
  editing,
  fields,
  actions,
}: {
  item: ReviewItem
  busy: boolean
  editing: boolean
  fields: FieldLocation[]
  actions: ReviewActions
}) {
  const verification = item.type === 'field' ? verificationLabel(item.provenance.verification) : null
  return (
    <div className="mt-2 space-y-2">
      {item.reason || item.uncertainty ? (
        <div className="space-y-1 rounded-control border border-state-warn-line bg-state-warn-soft px-2 py-1.5 text-2xs leading-4 text-state-warn">
          {item.reason ? <p>{item.reason}</p> : null}
          {item.uncertainty ? <p><span className="font-semibold">Dúvida registrada:</span> {item.uncertainty}</p> : null}
        </div>
      ) : null}

      {item.evidence.length ? (
        <div>
          <p className="eyebrow mb-1">Origem na fala</p>
          <ul className="space-y-1">
            {item.evidence.map((evidence) => (
              <li key={evidenceKey(evidence)} className="border-l-2 border-state-warn-line pl-2">
                <p className="text-xs leading-5 text-ink">“{evidence.quote}”</p>
                <p className="text-2xs text-ink-muted">
                  {evidenceSpeaker(evidence)}
                  {formatClock(evidence.startMs) ? <span className="font-mono"> · {formatClock(evidence.startMs)}</span> : null}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-2xs text-state-warn">Sem trecho de origem. Confira com atenção antes de aceitar.</p>
      )}

      {verification ? <Badge tone={verification.tone}>{verification.label}</Badge> : null}

      {editing && item.type === 'quarantine' ? (
        <QuarantineRestoreEditor
          item={item}
          fields={fields}
          busy={busy}
          onRestore={actions.onRestore}
          onCancel={actions.onCancelEdit}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Button
            size="xs"
            variant="primary"
            disabled={busy || !item.canAccept}
            title={item.canAccept ? undefined : 'Sem campo ou valor para aplicar; use Editar.'}
            onClick={(event) => { event.stopPropagation(); actions.onAccept(item) }}
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Check className="h-3 w-3" aria-hidden="true" />}
            {acceptLabel(item)} <Kbd className="ml-0.5 border-white/30 bg-white/10 text-white">A</Kbd>
          </Button>
          <Button size="xs" disabled={busy} onClick={(event) => { event.stopPropagation(); actions.onEdit(item) }}>
            <PencilLine className="h-3 w-3" aria-hidden="true" /> Editar <Kbd className="ml-0.5">E</Kbd>
          </Button>
          <Button size="xs" disabled={busy} onClick={(event) => { event.stopPropagation(); actions.onReject(item) }}>
            <X className="h-3 w-3" aria-hidden="true" /> {rejectLabel(item)} <Kbd className="ml-0.5">R</Kbd>
          </Button>
        </div>
      )}
    </div>
  )
}

export function DynamicReviewPanel({
  queue,
  fields,
  selectedKey,
  editingKey,
  busyKey,
  confirmedCount,
  actions,
}: {
  queue: ReviewItem[]
  fields: FieldLocation[]
  selectedKey: string | null
  editingKey: string | null
  busyKey: string | null
  confirmedCount: number
  actions: ReviewActions
}) {
  const listRef = useRef<HTMLUListElement>(null)
  const blockingCount = useMemo(() => queue.filter((item) => item.blocking).length, [queue])

  // Mantém o item selecionado visível ao navegar pelo teclado.
  useEffect(() => {
    if (!selectedKey || !listRef.current) return
    const element = Array.from(listRef.current.querySelectorAll<HTMLElement>('[data-review-key]'))
      .find((candidate) => candidate.dataset.reviewKey === selectedKey)
    element?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedKey])

  if (!queue.length) {
    return (
      <PanelEmpty
        mascote={confirmedCount ? 'pronto' : 'parado'}
        title="Nada aguardando revisão"
        description={confirmedCount
          ? `${confirmedCount} ${confirmedCount === 1 ? 'campo confirmado' : 'campos confirmados'} nesta consulta.`
          : 'Os valores sugeridos a partir da conversa aparecem aqui para aceite, edição ou rejeição.'}
      />
    )
  }

  return (
    <div className="flex min-h-full flex-col">
      <p
        className={cn(
          'flex items-center gap-2 border-b border-line px-3 py-1.5 text-2xs',
          blockingCount ? 'bg-state-warn-soft text-state-warn' : 'bg-surface-subtle text-ink-secondary'
        )}
      >
        <Mascote estado={blockingCount ? 'atencao' : 'pronto'} tamanho="xs" />
        {blockingCount
          ? `${blockingCount} ${blockingCount === 1 ? 'item impede' : 'itens impedem'} a finalização até serem resolvidos.`
          : `${queue.length} ${queue.length === 1 ? 'sugestão pronta' : 'sugestões prontas'} para revisar.`}
      </p>
      <ul
        ref={listRef}
        role="listbox"
        aria-label="Fila de revisão"
        aria-activedescendant={selectedKey ? `revisao-${selectedKey}` : undefined}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            actions.onMove(event.key === 'ArrowDown' ? 1 : -1)
          } else if (event.key === 'Enter') {
            const item = queue.find((entry) => entry.key === selectedKey)
            if (item) {
              event.preventDefault()
              actions.onEdit(item)
            }
          }
        }}
        className="divide-y divide-line focus-visible:ring-inset"
      >
        {queue.map((item) => {
          const selected = item.key === selectedKey
          return (
            <li
              key={item.key}
              id={`revisao-${item.key}`}
              data-review-key={item.key}
              role="option"
              aria-selected={selected}
              onClick={() => actions.onSelect(item.key)}
              className={cn(
                'relative cursor-pointer px-3 py-2 transition-colors',
                selected ? 'bg-primary-50/60' : 'hover:bg-surface-subtle'
              )}
            >
              {selected ? <span className="absolute inset-y-0 left-0 w-0.5 bg-primary-600" aria-hidden="true" /> : null}
              <div className="flex items-center gap-1.5">
                <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{item.title}</p>
                {item.assertion && item.assertion !== 'afirmado' ? (
                  <Badge tone={item.assertion === 'hipotetico' ? 'warn' : 'neutral'}>{ASSERTION_LABELS[item.assertion]}</Badge>
                ) : null}
                <Badge tone={item.tone}>{item.statusLabel}</Badge>
              </div>
              <p className="truncate text-2xs text-ink-muted">{item.context}</p>
              {item.valueText ? (
                <p className={cn('mt-1 text-xs leading-5 text-ink-secondary', !selected && 'line-clamp-2')}>
                  {item.valueText}
                </p>
              ) : null}
              {selected ? (
                <ReviewDetail
                  item={item}
                  busy={busyKey === item.key}
                  editing={editingKey === item.key}
                  fields={fields}
                  actions={actions}
                />
              ) : null}
            </li>
          )
        })}
      </ul>
      <div className="mt-auto border-t border-line bg-surface-subtle px-3 py-2 text-2xs text-ink-muted">
        <span className="mr-3 whitespace-nowrap"><Kbd>J</Kbd> <Kbd>K</Kbd> navegar</span>
        <span className="mr-3 whitespace-nowrap"><Kbd>A</Kbd> aceitar</span>
        <span className="mr-3 whitespace-nowrap"><Kbd>E</Kbd> editar</span>
        <span className="mr-3 whitespace-nowrap"><Kbd>R</Kbd> rejeitar</span>
        <span className="whitespace-nowrap"><Kbd>?</Kbd> atalhos</span>
      </div>
    </div>
  )
}
