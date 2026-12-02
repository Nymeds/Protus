'use client'

import { forwardRef, type ReactNode } from 'react'
import { FileText, LockKeyhole } from 'lucide-react'
import type {
  ClinicalDocumentKind,
  ClinicalFormDocument,
  ClinicalFormTab,
  DynamicFieldValue,
} from '@/types/forms'
import { cn } from '@/components/shared/utils'
import { Panel, PanelBody } from '@/components/ui/Panel'
import { DynamicTabRenderer, type DynamicFieldActions } from './DynamicFieldRenderer'
import type { QuarantineReviewItem } from './review-model'

const DOCUMENT_KINDS: readonly ClinicalDocumentKind[] = ['compartilhavel', 'restrito']

/** Marca de cor discreta da aba (cor escolhida no editor de formulários). */
const TAB_ACCENT: Record<string, { bar: string }> = {
  azul: { bar: 'bg-sky-600' },
  verde: { bar: 'bg-emerald-600' },
  amarelo: { bar: 'bg-amber-500' },
  vermelho: { bar: 'bg-rose-600' },
  roxo: { bar: 'bg-violet-600' },
  cinza: { bar: 'bg-slate-500' },
  turquesa: { bar: 'bg-primary-600' },
  rosa: { bar: 'bg-pink-600' },
}
const DEFAULT_ACCENT = TAB_ACCENT.turquesa

export interface DynamicRecordFormProps {
  documents: ClinicalFormDocument[]
  documentKind: ClinicalDocumentKind
  onDocumentKindChange: (kind: ClinicalDocumentKind) => void
  activeTabId: string
  onTabChange: (tabId: string) => void
  values: Record<string, unknown>
  metadata?: Record<string, DynamicFieldValue>
  quarantineByField?: Map<string, QuarantineReviewItem[]>
  selectedFieldId?: string | null
  disabled?: boolean
  onFieldChange?: (fieldId: string, value: unknown) => void
  actions?: DynamicFieldActions
  /** Ações à direita do seletor de documento (ex.: "Atualizar com IA"). */
  headerActions?: ReactNode
  /** Contador exibido ao lado do nome de cada aba. */
  renderTabBadge?: (tab: ClinicalFormTab) => ReactNode
  tabTitle?: (tab: ClinicalFormTab) => string | undefined
  className?: string
}

const noop = () => undefined

function countFields(tab: ClinicalFormTab) {
  return tab.elements.filter((field) => field.type !== 'titulo' && field.type !== 'divisor').length
}

/**
 * Prontuário da consulta: seletor de documento, abas e campos do formulário.
 * É o mesmo componente na consulta e na prévia do editor de formulários,
 * para que a prévia mostre exatamente o que o profissional verá.
 */
export const DynamicRecordForm = forwardRef<HTMLDivElement, DynamicRecordFormProps>(function DynamicRecordForm(
  {
    documents,
    documentKind,
    onDocumentKindChange,
    activeTabId,
    onTabChange,
    values,
    metadata,
    quarantineByField,
    selectedFieldId,
    disabled,
    onFieldChange,
    actions,
    headerActions,
    renderTabBadge,
    tabTitle,
    className,
  },
  bodyRef
) {
  const activeDocument = documents.find((document) => document.kind === documentKind)
  const activeTab = activeDocument?.tabs.find((tab) => tab.id === activeTabId) || activeDocument?.tabs[0]

  return (
    <Panel variant="card" aria-label="Formulário" className={cn('flex-1', className)}>
      <div className="shrink-0 border-b border-line bg-surface-subtle">
        <div className="flex min-h-11 items-center gap-2 px-3">
          <div className="inline-flex rounded-control border border-line bg-surface-sunken p-0.5" role="tablist" aria-label="Documento clínico">
            {DOCUMENT_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={documentKind === kind}
                aria-label={kind === 'restrito' ? 'Registro restrito' : 'Prontuário'}
                onClick={() => onDocumentKindChange(kind)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2.5 text-xs font-medium transition-colors',
                  documentKind === kind
                    ? cn('bg-surface shadow-sm ring-1', kind === 'restrito' ? 'text-state-restricted ring-state-restricted-line' : 'text-primary-800 ring-primary-200')
                    : 'text-ink-muted hover:text-ink-secondary'
                )}
              >
                {kind === 'restrito'
                  ? <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
                  : <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
                {kind === 'restrito'
                  ? <><span className="sm:hidden">Restrito</span><span className="hidden sm:inline">Registro restrito</span></>
                  : 'Prontuário'}
              </button>
            ))}
          </div>
          {headerActions ? <div className="ml-auto flex items-center gap-2">{headerActions}</div> : null}
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-1.5 scrollbar-hide" aria-label="Abas do prontuário">
          {activeDocument?.tabs.map((tab) => {
            const active = activeTab?.id === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                aria-current={active ? 'page' : undefined}
                title={tabTitle?.(tab)}
                className={cn(
                  'relative inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] transition-colors',
                  active
                    ? 'border-line bg-surface font-medium text-ink shadow-sm'
                    : 'border-transparent text-ink-muted hover:bg-surface hover:text-ink-secondary'
                )}
              >
                {tab.label}
                {renderTabBadge?.(tab)}
              </button>
            )
          })}
        </nav>
      </div>

      <PanelBody ref={bodyRef} className="px-3 pb-16 pt-3 sm:px-5 lg:pt-4">
        <div className="mx-auto w-full max-w-[1100px]">
          {documentKind === 'restrito' ? (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-state-restricted-line border-l-4 border-l-state-restricted bg-state-restricted-soft px-3 py-2.5 shadow-sm">
              <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-state-restricted" aria-hidden="true" />
              <p className="text-xs text-state-restricted">
                <span className="font-semibold">Registro clínico restrito.</span>{' '}
                <span>Conteúdo privativo do profissional, separado do prontuário compartilhável e de sua exportação.</span>
              </p>
            </div>
          ) : null}
          {activeTab ? (
            <section className="overflow-hidden rounded-lg border border-line bg-surface shadow-panel">
              <header className="flex items-center gap-2.5 border-b border-line bg-surface px-4 py-3 sm:px-5">
                <span className={cn('h-4 w-[3px] rounded-full', (TAB_ACCENT[activeTab.color] || DEFAULT_ACCENT).bar)} aria-hidden="true" />
                <h2 className="text-sm font-semibold text-ink">{activeTab.label}</h2>
                <span className="ml-auto text-2xs text-ink-muted">
                  {countFields(activeTab)} {countFields(activeTab) === 1 ? 'campo' : 'campos'}
                </span>
              </header>
              <div className="bg-surface-subtle px-4 py-4 sm:px-5">
              <DynamicTabRenderer
                tab={activeTab}
                documentKind={documentKind}
                values={values}
                metadata={metadata || {}}
                quarantineByField={quarantineByField}
                selectedFieldId={selectedFieldId}
                disabled={disabled}
                onChange={onFieldChange || noop}
                actions={actions}
              />
              </div>
            </section>
          ) : (
            <div className="rounded-xl border border-dashed border-line-strong bg-surface p-8 text-center text-sm text-ink-muted shadow-sm">
              Nenhuma aba foi cadastrada neste documento.
            </div>
          )}
        </div>
      </PanelBody>
    </Panel>
  )
})
