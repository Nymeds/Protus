import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/components/shared/utils'

/**
 * Tons dos ícones de cartões e seções. A interface usa um só acento (azul);
 * os outros tons ficam para estados que precisam chamar atenção.
 */
const NEUTRAL_CHIP = 'bg-primary-100 text-primary-600'
export const ACCENT_TONES = {
  blue: { chip: NEUTRAL_CHIP },
  amber: { chip: NEUTRAL_CHIP },
  green: { chip: NEUTRAL_CHIP },
  violet: { chip: NEUTRAL_CHIP },
  rose: { chip: 'bg-state-danger-soft text-state-danger' },
} as const

export type AccentTone = keyof typeof ACCENT_TONES

/** Ícone em azulejo discreto, no tom de acento. */
export function IconChip({ icon: Icon, tone, size = 'md', className }: {
  icon: LucideIcon
  tone: AccentTone
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg',
        size === 'sm' ? 'h-8 w-8' : 'h-10 w-10',
        ACCENT_TONES[tone].chip,
        className
      )}
      aria-hidden="true"
    >
      <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
    </span>
  )
}

/**
 * Número em destaque: ícone, valor e rótulo. Vários ficam lado a lado numa
 * faixa só (`StatStrip`), separados por uma linha fina. Use dentro de um `<dl>`.
 */
export function StatCard({ label, value, hint, icon, tone }: {
  label: string
  value: ReactNode
  hint?: string
  icon: LucideIcon
  tone: AccentTone
}) {
  return (
    <div className="flex items-center gap-3.5 px-5 py-4" title={hint}>
      <IconChip icon={icon} tone={tone} />
      <div className="min-w-0">
        <dd className="text-2xl font-bold leading-none tracking-tight tabular-nums text-ink">{value}</dd>
        <dt className="mt-1 truncate text-[13px] text-ink-muted">{label}</dt>
      </div>
    </div>
  )
}

/** Faixa branca que agrupa vários `StatCard` com divisórias. */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <dl className={cn('grid rounded-2xl bg-surface sm:grid-cols-2 xl:grid-cols-4 [&>*]:border-line [&>*+*]:border-t sm:[&>*:nth-child(2)]:border-l sm:[&>*:nth-child(2)]:border-t-0 xl:[&>*+*]:border-l xl:[&>*+*]:border-t-0', className)}>
      {children}
    </dl>
  )
}
