import Link from 'next/link'
import { ArrowLeft, type LucideIcon } from 'lucide-react'
import { cn } from '@/components/shared/utils'

interface PageHeaderProps {
  title: React.ReactNode
  description?: React.ReactNode
  eyebrow?: React.ReactNode
  actions?: React.ReactNode
  backHref?: string
  backLabel?: string
  /** Ícone em azulejo colorido ao lado do título. */
  icon?: LucideIcon
  className?: string
}

/**
 * Cabeçalho padrão das telas internas: mesmo tamanho de título, espaçamento
 * e posição das ações em todas as páginas.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  backHref,
  backLabel = 'Voltar',
  icon: Icon,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {backHref ? (
          <Link
            href={backHref}
            className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line-strong bg-surface text-ink-secondary shadow-button transition-colors hover:border-primary-300 hover:bg-primary-50/50 hover:text-ink"
            aria-label={backLabel}
            title={backLabel}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
        {Icon ? (
          <span
            className="mt-0.5 hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-primary-100 bg-primary-50 text-primary-700 sm:flex"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </span>
        ) : null}
        <div className="min-w-0">
          {eyebrow ? <p className="text-sm font-medium text-primary-700">{eyebrow}</p> : null}
          <h1 className="truncate text-2xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-[26px]">{title}</h1>
          {description ? <p className="mt-1 max-w-3xl text-[15px] leading-relaxed text-slate-500">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}
