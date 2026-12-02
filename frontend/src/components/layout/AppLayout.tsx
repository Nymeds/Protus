'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  CalendarDays,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings2,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { useSession } from '@/components/providers/SessionProvider'
import { cn } from '../shared/utils'
import { displayName, initials } from '../shared/display-name'
import { Mascote } from '@/components/ui/Mascote'

const NAV = [
  { href: '/', icon: LayoutDashboard, label: 'Início' },
  { href: '/agendas', icon: CalendarDays, label: 'Agenda' },
  { href: '/patients', icon: Users, label: 'Pacientes' },
  { href: '/formularios', icon: Wrench, label: 'Formulários' },
  { href: '/settings', icon: Settings2, label: 'Configurações' },
]

function isActivePath(pathname: string, href: string) {
  return (
    pathname === href ||
    (href !== '/' && pathname.startsWith(href))
  )
}

/**
 * Estrutura das telas internas: barra azul-marinho no topo com a navegação
 * principal e o menu da conta. A faixa de título de cada página
 * (`PageHeader`) continua o mesmo azul logo abaixo.
 */
export function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { user, logout } = useSession()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const accountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setMobileOpen(false)
    setAccountOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!accountOpen) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === 'Escape') setAccountOpen(false)
        return
      }
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [accountOpen])

  const name = displayName(user)

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 bg-sidebar text-white shadow-[inset_0_-1px_0_rgb(255_255_255/0.06)]">
        <div className="flex h-[60px] items-center gap-2 px-4 lg:gap-7 lg:px-7">
          <button
            type="button"
            onClick={() => setMobileOpen((value) => !value)}
            className="-ml-1 rounded-md p-2 text-sidebar-muted hover:bg-white/10 hover:text-white lg:hidden"
            aria-label={mobileOpen ? 'Fechar navegação' : 'Abrir navegação'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Protus, ir para o início">
            <Mascote estado="parado" tamanho={30} />
            <span className="text-[17px] font-bold tracking-tight">Protus</span>
          </Link>

          <nav className="hidden h-full items-stretch gap-1 lg:flex" aria-label="Navegação principal">
            {NAV.map(({ href, label }) => {
              const active = isActivePath(pathname, href)
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex items-center px-3.5 text-sm font-medium transition-colors',
                    active ? 'text-white' : 'text-sidebar-muted hover:text-white'
                  )}
                >
                  {label}
                  {active ? (
                    <span className="absolute inset-x-3.5 bottom-0 h-[3px] rounded-t-full bg-primary-400" aria-hidden="true" />
                  ) : null}
                </Link>
              )
            })}
          </nav>

          <div className="relative ml-auto" ref={accountRef}>
            <button
              type="button"
              onClick={() => setAccountOpen((value) => !value)}
              className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 text-left hover:bg-white/10"
              aria-haspopup="menu"
              aria-expanded={accountOpen}
              aria-label={`Conta de ${name || 'usuário'}`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-400 text-xs font-semibold text-primary-950">
                {initials(name)}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block max-w-[14rem] truncate text-sm font-medium leading-tight">{name}</span>
                <span className="block max-w-[14rem] truncate text-xs leading-tight text-sidebar-muted">{user?.email}</span>
              </span>
              <ChevronDown className="h-4 w-4 text-sidebar-muted" aria-hidden="true" />
            </button>
            {accountOpen ? (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+8px)] w-56 animate-fade-in rounded-xl bg-surface p-1.5 text-ink shadow-overlay"
              >
                <Link
                  href="/settings"
                  role="menuitem"
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-surface-tint"
                >
                  <Settings2 className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  Configurações
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void logout()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-tint"
                >
                  <LogOut className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  Sair
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {mobileOpen ? (
          <nav className="animate-fade-in border-t border-white/10 px-3 pb-3 pt-2 lg:hidden" aria-label="Navegação principal">
            {NAV.map(({ href, icon: Icon, label }) => {
              const active = isActivePath(pathname, href)
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-medium',
                    active ? 'bg-sidebar-raised text-white' : 'text-sidebar-muted hover:bg-white/5 hover:text-white'
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  {label}
                </Link>
              )
            })}
          </nav>
        ) : null}
      </header>

      <main className="min-w-0 flex-1 overflow-x-clip">
        {/* Remonta a cada rota para a página entrar com um fade curto. */}
        <div key={pathname} className="animate-page-in">{children}</div>
      </main>
    </div>
  )
}
