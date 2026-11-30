import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { resolveReviewShortcut, useReviewShortcuts } from './useReviewShortcuts'

function Harness({ onShortcut }: { onShortcut: (shortcut: string) => void }) {
  useReviewShortcuts(true, (shortcut) => onShortcut(shortcut))
  return (
    <div>
      <input aria-label="Campo de texto" />
      <input type="checkbox" aria-label="Opção" />
    </div>
  )
}

describe('resolveReviewShortcut', () => {
  const body = document.body

  it('mapeia as teclas da revisão fora dos campos', () => {
    expect(resolveReviewShortcut({ key: 'j', ctrlKey: false, metaKey: false, altKey: false, target: body })).toBe('next')
    expect(resolveReviewShortcut({ key: 'K', ctrlKey: false, metaKey: false, altKey: false, target: body })).toBe('previous')
    expect(resolveReviewShortcut({ key: 'a', ctrlKey: false, metaKey: false, altKey: false, target: body })).toBe('accept')
    expect(resolveReviewShortcut({ key: 'r', ctrlKey: false, metaKey: false, altKey: false, target: body })).toBe('reject')
    expect(resolveReviewShortcut({ key: 'e', ctrlKey: false, metaKey: false, altKey: false, target: body })).toBe('edit')
    expect(resolveReviewShortcut({ key: '?', ctrlKey: false, metaKey: false, altKey: false, target: body })).toBe('help')
  })

  it('ignora combinações com modificadores (Ctrl+A continua selecionando tudo)', () => {
    expect(resolveReviewShortcut({ key: 'a', ctrlKey: true, metaKey: false, altKey: false, target: body })).toBeNull()
  })
})

describe('useReviewShortcuts', () => {
  it('não dispara atalhos enquanto o profissional digita, mas Esc sai do campo', () => {
    const onShortcut = vi.fn()
    render(<Harness onShortcut={onShortcut} />)

    const input = screen.getByRole('textbox', { name: 'Campo de texto' })
    fireEvent.keyDown(input, { key: 'a' })
    expect(onShortcut).not.toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onShortcut).toHaveBeenCalledWith('leave-field')
  })

  it('aceita atalhos com foco em checkbox e no corpo da página', () => {
    const onShortcut = vi.fn()
    render(<Harness onShortcut={onShortcut} />)

    fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Opção' }), { key: 'j' })
    fireEvent.keyDown(document.body, { key: 'a' })
    expect(onShortcut.mock.calls.map(([shortcut]) => shortcut)).toEqual(['next', 'accept'])
  })

  it('fica inativo quando há um diálogo modal aberto', () => {
    const onShortcut = vi.fn()
    render(
      <>
        <Harness onShortcut={onShortcut} />
        <div role="dialog" aria-modal="true">Confirmação</div>
      </>
    )
    fireEvent.keyDown(document.body, { key: 'a' })
    expect(onShortcut).not.toHaveBeenCalled()
  })
})
