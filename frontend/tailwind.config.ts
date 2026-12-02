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
        // Azul-bebê da marca: tons claros (50–300) para fundos, seleção e destaques;
        // 600+ só onde o texto pede contraste (branco sobre 600 = 5.3:1, AA).
        primary: {
          50: '#f2f8fd',
          100: '#e3f0fa',
          200: '#c9e2f5',
          300: '#a6cfee',
          400: '#7db7e3',
          500: '#5a9fd4',
          600: '#326f9e',
          700: '#2c5f88',
          800: '#2a577d',
          900: '#264a69',
          950: '#1a3349',
        },
        // Cinzas azulados suaves, da mesma família do azul-bebê. O 400 e o 500
        // ficaram um pouco mais escuros que o padrão do Tailwind para ícones e
        // textos auxiliares lerem bem sobre o fundo azul-névoa.
        slate: {
          50: '#f5f8fb',
          100: '#edf2f7',
          200: '#dfe7ef',
          300: '#c7d3df',
          400: '#7a8a9c',
          500: '#566578',
          600: '#435266',
          700: '#334155',
          800: '#1e293b',
          900: '#0f172a',
          950: '#020617',
        },
        white: '#fcfdff',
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
          bg: '#e9f0f7',
          card: '#fcfdff',
          border: '#dae3ed',
          text: '#16202e',
          muted: '#5a6676',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      // Cantos contidos: o visual fica mais sóbrio e profissional.
      borderRadius: {
        control: '0.375rem',
        panel: '0.5rem',
        xl: '0.625rem',
        '2xl': '0.75rem',
      },
      // Sombras quentes em duas camadas: contorno nítido + difusão suave.
      // sm/DEFAULT/md/lg substituem as do Tailwind para que telas antigas
      // (que usam shadow-sm em cartões) ganhem o mesmo acabamento.
      boxShadow: {
        sm: '0 1px 2px rgb(22 40 64 / 0.05), 0 1px 3px rgb(22 40 64 / 0.04)',
        DEFAULT: '0 1px 2px rgb(22 40 64 / 0.06), 0 2px 6px -1px rgb(22 40 64 / 0.06)',
        md: '0 2px 4px rgb(22 40 64 / 0.05), 0 6px 16px -4px rgb(22 40 64 / 0.10)',
        lg: '0 4px 8px rgb(22 40 64 / 0.05), 0 12px 28px -6px rgb(22 40 64 / 0.12)',
        panel: '0 1px 2px rgb(22 40 64 / 0.05), 0 2px 8px -2px rgb(22 40 64 / 0.06)',
        raised: '0 2px 4px rgb(22 40 64 / 0.06), 0 8px 20px -6px rgb(22 40 64 / 0.12)',
        button: '0 1px 1px rgb(22 40 64 / 0.06), inset 0 1px 0 rgb(255 255 255 / 0.10)',
        overlay: '0 0 0 1px rgb(20 26 40 / 0.06), 0 16px 40px -8px rgb(20 26 40 / 0.22)',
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
