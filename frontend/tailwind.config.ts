import type { Config } from 'tailwindcss'
import forms from '@tailwindcss/forms'

/**
 * Design system do PEP.
 *
 * As cores semânticas vêm de variáveis CSS declaradas em `src/app/globals.css`
 * (canais RGB, para aceitar opacidade: `bg-ink/5`). Use os nomes semânticos
 * (`canvas`, `surface`, `line`, `ink`, `state-*`) em código novo; a escala
 * `primary` continua disponível para o azul-petróleo da marca.
 * Referência completa: docs/wiki/11-design-system.md
 */
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#eef6f7',
          100: '#d6eaed',
          200: '#b0d6dc',
          300: '#7fb9c3',
          400: '#4d98a5',
          500: '#2f7c8a',
          600: '#1f6573',
          700: '#19535f',
          800: '#17444e',
          900: '#163a42',
        },
        canvas: token('canvas'),
        surface: {
          DEFAULT: token('surface'),
          subtle: token('surface-subtle'),
          sunken: token('surface-sunken'),
        },
        line: {
          DEFAULT: token('line'),
          strong: token('line-strong'),
        },
        ink: {
          DEFAULT: token('ink'),
          secondary: token('ink-secondary'),
          muted: token('ink-muted'),
          inverse: token('ink-inverse'),
        },
        sidebar: {
          DEFAULT: token('sidebar'),
          raised: token('sidebar-raised'),
          ink: token('sidebar-ink'),
          muted: token('sidebar-muted'),
        },
        state: {
          info: token('state-info'),
          'info-soft': token('state-info-soft'),
          'info-line': token('state-info-line'),
          warn: token('state-warn'),
          'warn-soft': token('state-warn-soft'),
          'warn-line': token('state-warn-line'),
          danger: token('state-danger'),
          'danger-soft': token('state-danger-soft'),
          'danger-line': token('state-danger-line'),
          ok: token('state-ok'),
          'ok-soft': token('state-ok-soft'),
          'ok-line': token('state-ok-line'),
          restricted: token('state-restricted'),
          'restricted-soft': token('state-restricted-soft'),
          'restricted-line': token('state-restricted-line'),
        },
        medical: {
          bg: '#f8fafc',
          card: '#ffffff',
          border: '#e2e8f0',
          text: '#1e293b',
          muted: '#64748b',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      borderRadius: {
        control: '0.375rem',
        panel: '0.5rem',
      },
      boxShadow: {
        panel: '0 1px 2px rgb(16 32 40 / 0.06)',
        overlay: '0 12px 32px rgb(16 32 40 / 0.18)',
      },
      animation: {
        'fade-in': 'fadeIn 0.15s ease-out',
        'slide-up': 'slideUp 0.2s ease-out',
      },
      keyframes: {
        fadeIn: {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        slideUp: {
          from: { transform: 'translateY(6px)', opacity: '0' },
          to: { transform: 'translateY(0)', opacity: '1' },
        },
      },
    },
  },
  plugins: [forms],
}

export default config
