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
  /** Ícone ou avatar ao lado do título. */
  icon?: LucideIcon
  /** Elemento livre antes do título (por exemplo, o avatar do paciente). */
  leading?: React.ReactNode
  className?: string
}

/**
 * Faixa azul-marinho com o título da página. Ocupa a largura toda da tela e
 * o primeiro bloco depois dela sobe para ficar sobre a borda inferior
 * (regras `.page-band` em globals.css). Use como primeiro filho do contêiner
 * da página, com o conteúdo logo em seguida.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  backHref,
  backLabel = 'Voltar',
  icon: Icon,
  leading,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('page-band flex flex-col gap-5 pb-20 pt-2 sm:flex-row sm:items-end sm:justify-between lg:pt-0', className)}>
      <div className="flex min-w-0 items-center gap-4">
        {backHref ? (
          <Link
            href={backHref}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-sidebar-raised text-sidebar-muted transition-colors hover:bg-[#2A4466] hover:text-white"
            aria-label={backLabel}
            title={backLabel}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
        {leading}
        {Icon && !leading ? (
          <span
            className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sidebar-raised text-primary-400 sm:flex"
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </span>
        ) : null}
        <div className="min-w-0">
          {eyebrow ? <p className="text-sm font-medium text-sidebar-muted">{eyebrow}</p> : null}
          <h1 className="mt-0.5 truncate font-serif text-[28px] font-semibold leading-tight text-white sm:text-[34px]">{title}</h1>
          {description ? <p className="mt-1.5 max-w-3xl text-[15px] leading-relaxed text-[#B7C6D9]">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div> : null}
    </header>
  )
}
