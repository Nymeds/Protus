import { cn } from '@/components/shared/utils'

const SIZES = {
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-12 w-12 text-sm',
}

export function avatarInitials(name?: string | null) {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/**
 * Iniciais em círculo, no tom da marca. Decorativo: o nome sempre aparece
 * em texto ao lado.
 */
export function Avatar({ name, size = 'md', className }: {
  name?: string | null
  size?: keyof typeof SIZES
  className?: string
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full border border-primary-200 bg-primary-50 font-semibold text-primary-800',
        SIZES[size],
        className
      )}
      aria-hidden="true"
    >
      {avatarInitials(name)}
    </span>
  )
}
