import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/components/shared/utils'
import { IconChip, type AccentTone } from './StatCard'

/** Cartão de seção: cabeçalho tingido com ícone em círculo colorido. */
export function SectionCard({
  id,
  title,
  subtitle,
  icon: Icon,
  tone,
  action,
  className,
  children,
}: {
  id: string
  title: string
  subtitle?: string
  icon?: LucideIcon
  tone?: AccentTone
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={cn('overflow-hidden rounded-xl border border-line bg-surface shadow-panel', className)} aria-labelledby={id}>
      <div className="flex items-center justify-between gap-4 border-b border-line bg-surface-subtle px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          {Icon ? <IconChip icon={Icon} tone={tone || 'blue'} size="sm" /> : null}
          <div className="min-w-0">
            <h2 id={id} className="text-base font-semibold text-ink">{title}</h2>
            {subtitle ? <p className="truncate text-sm text-ink-muted">{subtitle}</p> : null}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}
