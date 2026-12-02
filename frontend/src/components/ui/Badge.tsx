import type { HTMLAttributes } from 'react'
import { cn } from '@/components/shared/utils'

export type BadgeTone = 'neutral' | 'accent' | 'info' | 'warn' | 'danger' | 'ok' | 'restricted'

const TONES: Record<BadgeTone, string> = {
  neutral: 'border-line bg-surface-subtle text-ink-secondary',
  accent: 'border-primary-200 bg-primary-50 text-primary-800',
  info: 'border-state-info-line bg-state-info-soft text-state-info',
  warn: 'border-state-warn-line bg-state-warn-soft text-state-warn',
  danger: 'border-state-danger-line bg-state-danger-soft text-state-danger',
  ok: 'border-state-ok-line bg-state-ok-soft text-state-ok',
  restricted: 'border-state-restricted-line bg-state-restricted-soft text-state-restricted',
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
}

/** Etiqueta curta de estado. Texto sempre explícito: a cor só reforça. */
export function Badge({ tone = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-2xs font-medium shadow-[0_1px_0_rgb(22_40_64/0.03)]',
        TONES[tone],
        className
      )}
      {...props}
    />
  )
}

/** Contador numérico compacto (abas, filas). */
export function CountBadge({
  value,
  tone = 'neutral',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { value: number; tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full border px-1 font-mono text-[10px] font-medium tabular-nums',
        TONES[tone],
        className
      )}
      {...props}
    >
      {value}
    </span>
  )
}
