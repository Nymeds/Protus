import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ClinicalFormDocument, ClinicalFormElement } from '@/types/forms'
import { DynamicRecordForm } from './DynamicRecordForm'

function field(id: string, label: string, y: number): ClinicalFormElement {
  return {
    id,
    type: 'texto_curto',
    label,
    color: 'azul',
    required: false,
    layout: { x: 0, y, width: 600, height: 72, mobileOrder: y },
    ai: { mode: 'manual' },
  } as unknown as ClinicalFormElement
}

const documents: ClinicalFormDocument[] = [
  {
    id: 'doc-1',
    kind: 'compartilhavel',
    label: 'Prontuário',
    icon: 'file',
    color: 'azul',
    tabs: [
      { id: 'anamnese', label: 'Anamnese', icon: 'file', color: 'azul', elements: [field('queixa', 'Queixa principal', 0)] },
      { id: 'exame', label: 'Exame físico', icon: 'file', color: 'verde', elements: [field('pressao', 'Pressão arterial', 0)] },
    ],
  },
  {
    id: 'doc-2',
    kind: 'restrito',
    label: 'Registro restrito',
    icon: 'lock',
    color: 'roxo',
    tabs: [{ id: 'notas', label: 'Notas', icon: 'file', color: 'roxo', elements: [field('nota', 'Nota privada', 0)] }],
  },
]

describe('DynamicRecordForm', () => {
  it('mostra documento, abas e campos, e repassa a troca de aba', () => {
    const onTabChange = vi.fn()
    render(
      <DynamicRecordForm
        documents={documents}
        documentKind="compartilhavel"
        onDocumentKindChange={vi.fn()}
        activeTabId="anamnese"
        onTabChange={onTabChange}
        values={{}}
      />
    )

    expect(screen.getByRole('tab', { name: 'Prontuário' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: 'Anamnese' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByLabelText('Queixa principal')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Exame físico' }))
    expect(onTabChange).toHaveBeenCalledWith('exame')
  })

  it('no modo somente leitura (prévia) desativa os campos', () => {
    render(
      <DynamicRecordForm
        documents={documents}
        documentKind="restrito"
        onDocumentKindChange={vi.fn()}
        activeTabId=""
        onTabChange={vi.fn()}
        values={{}}
        disabled
      />
    )

    expect(screen.getByText('Registro clínico restrito.')).toBeInTheDocument()
    expect(screen.getByLabelText('Nota privada')).toBeDisabled()
  })
})
