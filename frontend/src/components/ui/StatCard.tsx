import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/components/shared/utils'

/**
 * Tons dos ícones de cartões e seções. A interface usa um só acento (azul);
 * os outros tons ficam para estados que precisam chamar atenção.
 */
const NEUTRAL_CHIP = 'border border-primary-100 bg-primary-50 text-primary-700'
export const ACCENT_TONES = {
  blue: { chip: NEUTRAL_CHIP },
  amber: { chip: NEUTRAL_CHIP },
  green: { chip: NEUTRAL_CHIP },
  violet: { chip: NEUTRAL_CHIP },
  rose: { chip: 'border border-rose-100 bg-rose-50 text-rose-700' },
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
 * Cartão de número em destaque: faixa de cor no topo, valor grande e ícone
 * em círculo. Use dentro de um `<dl>`.
 */
export function StatCard({ label, value, hint, icon, tone }: {
  label: string
  value: ReactNode
  hint?: string
  icon: LucideIcon
  tone: AccentTone
}) {
  return (
    <div className="card relative overflow-hidden px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <dt className="text-sm font-medium text-ink-secondary">{label}</dt>
          <dd className="mt-2.5 text-[28px] font-semibold leading-none tracking-tight tabular-nums text-ink">{value}</dd>
          {hint ? <p className="mt-2 text-xs text-ink-muted">{hint}</p> : null}
        </div>
        <IconChip icon={icon} tone={tone} />
      </div>
    </div>
  )
}
