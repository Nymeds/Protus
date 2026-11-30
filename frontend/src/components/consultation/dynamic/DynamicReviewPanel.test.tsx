import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DynamicConsultationRuntime } from '@/types/forms'
import { DynamicReviewPanel, type ReviewActions } from './DynamicReviewPanel'
import { buildReviewQueue, indexFormFields } from './review-model'

const NOW = '2026-11-30T12:00:00.000Z'

const runtime = {
  definition: {
    schemaVersion: 'clinical-form-v1',
    name: 'Teste',
    specialtyCode: 'clinica',
    defaultDocumentFormat: 'SOAP',
    documents: [{
      id: 'doc', kind: 'compartilhavel', label: 'Prontuário', icon: 'FileText', color: 'azul',
      tabs: [{
        id: 'anamnese', label: 'Anamnese', icon: 'ClipboardList', color: 'azul',
        elements: [{
          id: 'queixa', type: 'texto_curto', label: 'Queixa principal', color: 'azul', required: true,
          layout: { x: 0, y: 0, width: 600, height: 96, zIndex: 0, mobileOrder: 0 }, ai: { mode: 'preencher' },
        }],
      }],
    }],
  },
  documents: [{
    id: 'dc', kind: 'compartilhavel', title: 'Prontuário', status: 'rascunho', revision: 1,
    values: {
      queixa: {
        value: 'Cefaleia há 3 dias', source: 'ia', reviewStatus: 'nao_revisado', revision: 1, updatedAt: NOW,
        confidence: 'high', uncertainty: null, history: [],
        evidence: [{ segmentId: 's2', sequence: 2, quote: 'dor de cabeça há três dias', speakerLabel: 'speaker_B', speakerDisplayName: 'Paciente', participantId: 'p', startMs: 6000, endMs: 9000 }],
      },
    },
  }],
  quarantine: [],
} as unknown as DynamicConsultationRuntime

function actions(): ReviewActions {
  return {
    onSelect: vi.fn(),
    onMove: vi.fn(),
    onAccept: vi.fn(),
    onReject: vi.fn(),
    onEdit: vi.fn(),
    onRestore: vi.fn(),
    onCancelEdit: vi.fn(),
  }
}

describe('DynamicReviewPanel', () => {
  const queue = buildReviewQueue(runtime)
  const fields = Array.from(indexFormFields(runtime).values())

  it('mostra o item selecionado com a fala de origem e as ações de revisão', () => {
    const handlers = actions()
    render(
      <DynamicReviewPanel
        queue={queue}
        fields={fields}
        selectedKey={queue[0].key}
        editingKey={null}
        busyKey={null}
        confirmedCount={0}
        actions={handlers}
      />
    )

    const option = screen.getByRole('option', { selected: true })
    expect(within(option).getByText('Queixa principal')).toBeInTheDocument()
    expect(within(option).getByText('“dor de cabeça há três dias”')).toBeInTheDocument()
    expect(within(option).getByText(/00:06/)).toBeInTheDocument()

    fireEvent.click(within(option).getByRole('button', { name: /Aceitar/ }))
    expect(handlers.onAccept).toHaveBeenCalledWith(queue[0])
    fireEvent.click(within(option).getByRole('button', { name: /Rejeitar/ }))
    expect(handlers.onReject).toHaveBeenCalledWith(queue[0])
  })

  it('navega com as setas quando a lista tem foco', () => {
    const handlers = actions()
    render(
      <DynamicReviewPanel
        queue={queue}
        fields={fields}
        selectedKey={null}
        editingKey={null}
        busyKey={null}
        confirmedCount={0}
        actions={handlers}
      />
    )
    const list = screen.getByRole('listbox', { name: 'Fila de revisão' })
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(handlers.onMove).toHaveBeenCalledWith(1)
  })

  it('mostra estado vazio quando nada aguarda revisão', () => {
    render(
      <DynamicReviewPanel
        queue={[]}
        fields={fields}
        selectedKey={null}
        editingKey={null}
        busyKey={null}
        confirmedCount={3}
        actions={actions()}
      />
    )
    expect(screen.getByText('Nada aguardando revisão')).toBeInTheDocument()
    expect(screen.getByText('3 campos confirmados nesta consulta.')).toBeInTheDocument()
  })
})
