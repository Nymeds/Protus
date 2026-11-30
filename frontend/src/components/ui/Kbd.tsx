import type { HTMLAttributes } from 'react'
import { cn } from '@/components/shared/utils'

/** Tecla de atalho exibida na interface. */
export function Kbd({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-line-strong border-b-2 bg-surface px-1 font-mono text-[10px] font-medium leading-none text-ink-secondary',
        className
      )}
      {...props}
    />
  )
}
