import { forwardRef, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/components/shared/utils'
import { Mascote, type MascoteEstado } from './Mascote'

/**
 * Painel de área de trabalho: coluna com cabeçalho fixo e corpo rolável.
 * Usado nos três painéis da consulta e em áreas laterais.
 */
export function Panel({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn('flex min-h-0 min-w-0 flex-col bg-surface', className)}
      {...props}
    />
  )
}

export function PanelHeader({
  title,
  titleId,
  meta,
  actions,
  className,
  children,
}: {
  title: ReactNode
  titleId?: string
  meta?: ReactNode
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <header className={cn('shrink-0 border-b border-line bg-surface', className)}>
      <div className="flex min-h-11 items-center gap-2 px-3">
        <h2 id={titleId} className="eyebrow">{title}</h2>
        {meta}
        {actions ? <div className="ml-auto flex items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </header>
  )
}

export const PanelBody = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function PanelBody(
  { className, ...props },
  ref
) {
  return (
    <div
      ref={ref}
      className={cn('scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain', className)}
      {...props}
    />
  )
})

/**
 * Estado vazio discreto, dentro de painéis. `mascote` mostra o mascote acima
 * do texto; deixe de fora em painéis de formulário clínico.
 */
export function PanelEmpty({ title, description, mascote }: {
  title: string
  description?: string
  mascote?: MascoteEstado
}) {
  return (
    <div className="px-4 py-8 text-center">
      {mascote ? <Mascote estado={mascote} tamanho="md" className="mx-auto mb-2 block" /> : null}
      <p className="text-sm font-medium text-ink-secondary">{title}</p>
      {description ? <p className="mx-auto mt-1 max-w-[30ch] text-xs leading-5 text-ink-muted">{description}</p> : null}
    </div>
  )
}
