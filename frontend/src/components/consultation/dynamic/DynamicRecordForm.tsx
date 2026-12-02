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
      <div className="shrink-0 border-b border-line bg-surface">
        <div className="flex min-h-12 items-center gap-2 px-3 pt-2 sm:px-4">
          <div className="inline-flex rounded-[10px] bg-surface-tint p-1" role="tablist" aria-label="Documento clínico">
            {DOCUMENT_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={documentKind === kind}
                aria-label={kind === 'restrito' ? 'Registro restrito' : 'Prontuário'}
                onClick={() => onDocumentKindChange(kind)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium transition-colors',
                  documentKind === kind
                    ? cn('bg-surface shadow-[0_1px_2px_rgb(15_23_42/0.08)]', kind === 'restrito' ? 'text-state-restricted' : 'text-ink')
                    : 'text-ink-muted hover:text-ink'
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
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2 pt-1.5 scrollbar-hide sm:px-4" aria-label="Abas do prontuário">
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
                  'relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors',
                  active
                    ? 'bg-primary-100 text-primary-700'
                    : 'text-ink-muted hover:bg-surface-tint hover:text-ink'
                )}
              >
                {tab.label}
                {renderTabBadge?.(tab)}
              </button>
            )
          })}
        </nav>
      </div>

      <PanelBody ref={bodyRef} className="bg-surface px-3 pb-16 pt-5 sm:px-6 lg:px-8 lg:pt-7">
        <div className="mx-auto w-full max-w-[1100px]">
          {documentKind === 'restrito' ? (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-state-restricted-soft px-4 py-3">
              <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-state-restricted" aria-hidden="true" />
              <p className="text-xs text-state-restricted">
                <span className="font-semibold">Registro clínico restrito.</span>{' '}
                <span>Conteúdo privativo do profissional, separado do prontuário compartilhável e de sua exportação.</span>
              </p>
            </div>
          ) : null}
          {activeTab ? (
            <section>
              <header className="mb-4 flex items-baseline gap-3">
                <h2 className="font-serif text-2xl font-semibold text-ink sm:text-[28px]">{activeTab.label}</h2>
                <span className="ml-auto text-[13px] text-ink-muted">
                  {countFields(activeTab)} {countFields(activeTab) === 1 ? 'campo' : 'campos'}
                </span>
              </header>
              <div>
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
            <div className="rounded-xl bg-surface-tint p-8 text-center text-sm text-ink-muted">
              Nenhuma aba foi cadastrada neste documento.
            </div>
          )}
        </div>
      </PanelBody>
    </Panel>
  )
})
