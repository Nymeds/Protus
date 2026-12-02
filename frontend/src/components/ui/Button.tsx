'use client'

import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '@/components/shared/utils'

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'onDark' | 'inverse'
type ButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm'

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-primary-600 text-white hover:bg-primary-700',
  secondary: 'border-transparent bg-surface-sunken text-ink hover:bg-line-strong/60',
  danger: 'border-transparent bg-state-danger text-white hover:brightness-95',
  ghost: 'border-transparent bg-transparent text-ink-secondary hover:bg-surface-sunken hover:text-ink',
  /** Botão discreto sobre a faixa azul-marinho. */
  onDark: 'border-transparent bg-transparent text-sidebar-muted hover:bg-white/10 hover:text-white',
  /** Ação principal sobre a faixa azul-marinho: azul claro com texto escuro. */
  inverse: 'border-transparent bg-[#5DA2E6] text-[#0D1B2C] hover:bg-[#78B3EC]',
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
      data-variant={variant}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[10px] border font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-150 active:translate-y-px',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-1',
        'disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className
      )}
      {...props}
    />
  )
})
