import type { HTMLAttributes } from 'react'
import { cn } from '@/components/shared/utils'

export type BadgeTone = 'neutral' | 'accent' | 'info' | 'warn' | 'danger' | 'ok' | 'restricted'

const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-sunken text-ink-secondary',
  accent: 'bg-primary-100 text-primary-700',
  info: 'bg-state-info-soft text-state-info',
  warn: 'bg-state-warn-soft text-state-warn',
  danger: 'bg-state-danger-soft text-state-danger',
  ok: 'bg-state-ok-soft text-state-ok',
  restricted: 'bg-state-restricted-soft text-state-restricted',
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
}

/** Etiqueta curta de estado. Texto sempre explícito: a cor só reforça. */
export function Badge({ tone = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-transparent px-2.5 text-xs font-semibold',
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
