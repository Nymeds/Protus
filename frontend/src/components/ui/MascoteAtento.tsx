'use client'

import { useEffect, useRef, useState } from 'react'
import { Mascote, type MascoteEstado, type MascoteTamanho } from './Mascote'

/**
 * Mascote cujos olhos acompanham o cursor pela página.
 * Fica parado olhando para a frente quando o usuário pede menos movimento
 * ou quando não há mouse (toque).
 */
export function MascoteAtento({
  estado = 'parado',
  tamanho = 'md',
  rotulo,
  className,
}: {
  estado?: MascoteEstado
  tamanho?: MascoteTamanho | number
  rotulo?: string | true
  className?: string
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const [olhar, setOlhar] = useState({ x: 0, y: 0 })

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const menosMovimento = window.matchMedia('(prefers-reduced-motion: reduce)')
    const temMouse = window.matchMedia('(hover: hover) and (pointer: fine)')
    if (menosMovimento.matches || !temMouse.matches) return

    let quadro = 0
    let ultimo: { x: number; y: number } | null = null

    const atualizar = () => {
      quadro = 0
      const elemento = ref.current
      if (!elemento || !ultimo) return
      const caixa = elemento.getBoundingClientRect()
      const dx = ultimo.x - (caixa.left + caixa.width / 2)
      const dy = ultimo.y - (caixa.top + caixa.height / 2)
      const distancia = Math.hypot(dx, dy)
      // Perto do mascote o olhar é proporcional; longe ele olha no máximo para aquele lado.
      const alcance = Math.max(caixa.width * 3, 160)
      const forca = Math.min(1, distancia / alcance)
      setOlhar(distancia ? { x: (dx / distancia) * forca, y: (dy / distancia) * forca } : { x: 0, y: 0 })
    }

    const aoMover = (evento: PointerEvent) => {
      ultimo = { x: evento.clientX, y: evento.clientY }
      if (!quadro) quadro = window.requestAnimationFrame(atualizar)
    }
    const aoSair = () => {
      ultimo = null
      setOlhar({ x: 0, y: 0 })
    }

    window.addEventListener('pointermove', aoMover, { passive: true })
    document.documentElement.addEventListener('pointerleave', aoSair)
    return () => {
      window.removeEventListener('pointermove', aoMover)
      document.documentElement.removeEventListener('pointerleave', aoSair)
      if (quadro) window.cancelAnimationFrame(quadro)
    }
  }, [])

  return (
    <span ref={ref} className={className} style={{ display: 'inline-flex' }}>
      <Mascote estado={estado} tamanho={tamanho} rotulo={rotulo} olhar={olhar} />
    </span>
  )
}
