'use client'

import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '@/components/shared/utils'

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'onDark' | 'inverse'
type ButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm'

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-primary-700 bg-primary-600 text-white shadow-button hover:bg-primary-700',
  secondary: 'border-line-strong bg-surface text-ink-secondary shadow-button hover:border-primary-300 hover:bg-primary-50/40 hover:text-ink',
  danger: 'border-state-danger bg-state-danger text-white shadow-button hover:brightness-95',
  ghost: 'border-transparent bg-transparent text-ink-secondary hover:bg-surface-sunken hover:text-ink',
  /** Botão discreto sobre fundo azul (cabeçalhos coloridos). */
  onDark: 'border-transparent bg-transparent text-white/90 hover:bg-white/15 hover:text-white',
  /** Ação principal sobre fundo azul: botão claro com texto azul. */
  inverse: 'border-white/80 bg-white text-primary-800 shadow-button hover:bg-primary-50 hover:text-primary-900',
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
        'inline-flex shrink-0 items-center justify-center rounded-lg border font-semibold transition-[color,background-color,border-color,box-shadow,transform] duration-150 active:translate-y-px',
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
