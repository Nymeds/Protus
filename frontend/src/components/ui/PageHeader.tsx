import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@/components/shared/utils'

interface PageHeaderProps {
  title: React.ReactNode
  description?: React.ReactNode
  eyebrow?: React.ReactNode
  actions?: React.ReactNode
  backHref?: string
  backLabel?: string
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
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {backHref ? (
          <Link
            href={backHref}
            className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-950"
            aria-label={backLabel}
            title={backLabel}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
        <div className="min-w-0">
          {eyebrow ? <p className="text-sm text-slate-500">{eyebrow}</p> : null}
          <h1 className="truncate text-2xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-[28px]">{title}</h1>
          {description ? <p className="mt-1 max-w-3xl text-[15px] leading-relaxed text-slate-500">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}
