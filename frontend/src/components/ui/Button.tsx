'use client'

import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '@/components/shared/utils'

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
type ButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm'

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-primary-600 bg-primary-600 text-white hover:border-primary-700 hover:bg-primary-700',
  secondary: 'border-line-strong bg-surface text-ink-secondary hover:bg-surface-subtle hover:text-ink',
  danger: 'border-state-danger bg-state-danger text-white hover:brightness-95',
  ghost: 'border-transparent bg-transparent text-ink-secondary hover:bg-surface-sunken hover:text-ink',
}

const SIZES: Record<ButtonSize, string> = {
  xs: 'min-h-7 gap-1.5 px-2 py-1 text-xs',
  sm: 'min-h-8 gap-1.5 px-2.5 py-1.5 text-xs',
  md: 'min-h-9 gap-2 px-3 py-2 text-sm',
  icon: 'h-9 w-9 justify-center p-0',
  'icon-sm': 'h-8 w-8 justify-center p-0',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'md', type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-control border font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-1',
        'disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className
      )}
      {...props}
    />
  )
})
