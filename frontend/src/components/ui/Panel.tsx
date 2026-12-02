import { forwardRef, type HTMLAttributes, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/components/shared/utils'
import { Mascote, type MascoteEstado } from './Mascote'

/**
 * Painel de área de trabalho: coluna com cabeçalho fixo e corpo rolável.
 * Usado nos três painéis da consulta e em áreas laterais.
 * `variant="card"` vira um cartão flutuante (borda, cantos e sombra) sobre o
 * fundo da tela; `flush` (padrão) ocupa a área sem moldura, para painéis
 * aninhados dentro de outro cartão.
 */
export function Panel({
  className,
  variant = 'flush',
  ...props
}: HTMLAttributes<HTMLElement> & { variant?: 'flush' | 'card' }) {
  return (
    <section
      className={cn(
        'flex min-h-0 min-w-0 flex-col',
        variant === 'card'
          ? 'overflow-hidden rounded-xl border border-line bg-surface-tint shadow-panel'
          : 'bg-surface',
        className
      )}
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
    <header className={cn('shrink-0 border-b border-line bg-surface-subtle', className)}>
      <div className="flex min-h-11 items-center gap-2 px-3">
        <h2 id={titleId} className="eyebrow text-ink-secondary">{title}</h2>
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
export function PanelEmpty({ title, description, mascote, icon: Icon }: {
  title: string
  description?: string
  mascote?: MascoteEstado
  /** Ícone em círculo tingido, para estados vazios sem o mascote. */
  icon?: LucideIcon
}) {
  return (
    <div className="m-3 rounded-lg border border-dashed border-line-strong bg-surface px-5 py-8 text-center">
      {mascote ? <Mascote estado={mascote} tamanho="md" className="mx-auto mb-3 block" /> : null}
      {!mascote && Icon ? (
        <span className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface-subtle text-ink-muted" aria-hidden="true">
          <Icon className="h-5 w-5" />
        </span>
      ) : null}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description ? <p className="mx-auto mt-1 max-w-[30ch] text-xs leading-5 text-ink-muted">{description}</p> : null}
    </div>
  )
}
