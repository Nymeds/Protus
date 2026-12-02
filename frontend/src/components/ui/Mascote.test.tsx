import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Mascote, MASCOTE_ROTULOS } from './Mascote'

describe('Mascote', () => {
  it('é decorativo por padrão', () => {
    const { container } = render(<Mascote />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('data-estado', 'parado')
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('usa o rótulo do estado quando pedido', () => {
    render(<Mascote estado="ouvindo" rotulo />)
    expect(screen.getByRole('img', { name: MASCOTE_ROTULOS.ouvindo })).toBeInTheDocument()
  })

  it('aceita tamanho nomeado ou em pixels', () => {
    const { container, rerender } = render(<Mascote tamanho="xs" />)
    expect(container.querySelector('svg')).toHaveAttribute('width', '20')
    rerender(<Mascote tamanho={72} />)
    expect(container.querySelector('svg')).toHaveAttribute('width', '72')
  })

  it('mostra o acessório de cada estado', () => {
    const { container, rerender } = render(<Mascote estado="parado" />)
    const extras = () => container.querySelectorAll('svg > g').length
    expect(extras()).toBe(1)
    for (const estado of ['ouvindo', 'pensando', 'atencao'] as const) {
      rerender(<Mascote estado={estado} />)
      expect(extras()).toBe(2)
    }
    rerender(<Mascote estado="pronto" />)
    expect(container.querySelector('svg > path')).not.toBeNull()
  })

  it('move as pupilas sem sair das lentes', () => {
    const { container } = render(<Mascote olhar={{ x: 5, y: -0.5 }} />)
    const olhar = container.querySelector('svg g g[style]') as SVGGElement
    expect(olhar.style.transform).toBe('translate(2.60px, -1.30px)')
  })
})
