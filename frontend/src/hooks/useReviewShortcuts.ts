'use client'

import { useEffect, useRef } from 'react'

export type ReviewShortcut = 'next' | 'previous' | 'accept' | 'reject' | 'edit' | 'help' | 'leave-field'

export const REVIEW_SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['J'], label: 'Próximo item da revisão' },
  { keys: ['K'], label: 'Item anterior' },
  { keys: ['A'], label: 'Aceitar a sugestão selecionada' },
  { keys: ['E'], label: 'Editar: leva ao campo (ou abre o editor do item)' },
  { keys: ['R'], label: 'Rejeitar ou descartar o item selecionado' },
  { keys: ['Esc'], label: 'Sair do campo e voltar para a fila' },
  { keys: ['?'], label: 'Mostrar ou ocultar estes atalhos' },
]

export function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag !== 'INPUT') return false
  const type = (target as HTMLInputElement).type
  return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(type)
}

/** Traduz uma tecla em atalho da revisão, ou null quando não se aplica. */
export function resolveReviewShortcut(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>): ReviewShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  if (isEditableTarget(event.target)) return event.key === 'Escape' ? 'leave-field' : null
  switch (event.key) {
    case 'j':
    case 'J':
      return 'next'
    case 'k':
    case 'K':
      return 'previous'
    case 'a':
    case 'A':
      return 'accept'
    case 'r':
    case 'R':
      return 'reject'
    case 'e':
    case 'E':
      return 'edit'
    case '?':
      return 'help'
    default:
      return null
  }
}

/**
 * Atalhos da revisão rápida. Ficam desligados enquanto há diálogo aberto
 * (`enabled = false`) e nunca disparam durante a digitação em um campo.
 */
export function useReviewShortcuts(
  enabled: boolean,
  handler: (shortcut: ReviewShortcut, event: KeyboardEvent) => void
) {
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.repeat && !['j', 'k'].includes(event.key))) return
      const shortcut = resolveReviewShortcut(event)
      if (!shortcut) return
      // Diálogos modais (confirmações, histórico) têm prioridade sobre os atalhos.
      if (document.querySelector('[aria-modal="true"]')) return
      handlerRef.current(shortcut, event)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
