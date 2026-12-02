import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/components/shared/utils'
import { IconChip, type AccentTone } from './StatCard'

/** Cartão de seção: título em serifa, ação à direita e conteúdo abaixo. */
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
    <section className={cn('overflow-hidden rounded-2xl bg-surface', className)} aria-labelledby={id}>
      <div className="flex items-center justify-between gap-4 px-5 pb-2 pt-4">
        <div className="flex min-w-0 items-center gap-3">
          {Icon ? <IconChip icon={Icon} tone={tone || 'blue'} size="sm" /> : null}
          <div className="min-w-0">
            <h2 id={id} className="font-serif text-lg font-semibold text-ink">{title}</h2>
            {subtitle ? <p className="truncate text-sm text-ink-muted">{subtitle}</p> : null}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}
