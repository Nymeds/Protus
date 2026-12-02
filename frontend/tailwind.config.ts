import type { Config } from 'tailwindcss'
import forms from '@tailwindcss/forms'

/**
 * Design system do PEP.
 *
 * As cores semânticas vêm de variáveis CSS declaradas em `src/app/globals.css`
 * (canais RGB, para aceitar opacidade: `bg-ink/5`). Use os nomes semânticos
 * (`canvas`, `surface`, `line`, `ink`, `state-*`) em código novo; a escala
 * `primary` continua disponível para o azul da marca.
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
        // Azul da marca, da mesma família do mascote e do marinho do topo.
        // 50–200 para fundos e seleção; 600+ onde o texto pede contraste
        // (branco sobre 600 = 5.6:1, AA). 950 é o azul-marinho do topo.
        primary: {
          50: '#f0f5fb',
          100: '#e8eff7',
          200: '#cfddee',
          300: '#a9c4e2',
          400: '#5da2e6',
          500: '#3b82c8',
          600: '#2f6ba8',
          700: '#285b90',
          800: '#224c78',
          900: '#1c3d60',
          950: '#14243a',
        },
        // Cinzas neutros (sem puxar para o azul nem para o bege).
        slate: {
          50: '#f7f8f9',
          100: '#f1f2f4',
          200: '#e6e8ec',
          300: '#d3d7de',
          400: '#949ca8',
          500: '#5d6878',
          600: '#4a5566',
          700: '#3a4657',
          800: '#26313f',
          900: '#1b2533',
          950: '#111821',
        },
        white: '#ffffff',
        canvas: token('canvas'),
        surface: {
          DEFAULT: token('surface'),
          subtle: token('surface-subtle'),
          sunken: token('surface-sunken'),
          tint: token('surface-tint'),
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
          bg: '#f1f2f4',
          card: '#ffffff',
          border: '#e6e8ec',
          text: '#1b2533',
          muted: '#5d6878',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      // Cantos: controles de 10px, cartões de 16px.
      borderRadius: {
        control: '0.5rem',
        panel: '0.75rem',
        xl: '0.75rem',
        '2xl': '1rem',
      },
      // Visual plano: cartões sem sombra. Só o que flutua (menus, diálogos)
      // mantém sombra, para se destacar do conteúdo de baixo.
      boxShadow: {
        sm: 'none',
        DEFAULT: 'none',
        md: '0 6px 16px -4px rgb(20 36 58 / 0.12)',
        lg: '0 12px 28px -6px rgb(20 36 58 / 0.16)',
        panel: 'none',
        raised: '0 6px 16px -6px rgb(20 36 58 / 0.14)',
        button: 'none',
        overlay: '0 0 0 1px rgb(20 36 58 / 0.06), 0 16px 40px -8px rgb(20 36 58 / 0.24)',
      },
      animation: {
        'fade-in': 'fadeIn 0.15s ease-out',
        'slide-up': 'slideUp 0.2s ease-out',
        'page-in': 'pageIn 0.24s ease-out both',
        'slide-in-left': 'slideInLeft 0.22s ease-out',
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
        pageIn: {
          from: { transform: 'translateY(4px)', opacity: '0' },
          to: { transform: 'none', opacity: '1' },
        },
        slideInLeft: {
          from: { transform: 'translateX(-12px)', opacity: '0' },
          to: { transform: 'none', opacity: '1' },
        },
      },
    },
  },
  plugins: [forms],
}

export default config
