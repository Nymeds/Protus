'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  CalendarDays,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { useSession } from '@/components/providers/SessionProvider'
import { usePersistentState } from '@/hooks/usePersistentState'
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

export function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { user, logout } = useSession()
  const [collapsed, setCollapsed] = usePersistentState('pep-ui:sidebar-collapsed', false)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => setMobileOpen(false), [pathname])

  const navigationCollapsed = collapsed && !mobileOpen
  const name = displayName(user)
  const navigation = (
    <>
      <div className={cn('flex h-[72px] items-center', navigationCollapsed ? 'justify-center px-2' : 'px-4')}>
        <Link href="/" className="flex items-center gap-3 text-white" aria-label="Protus, ir para o início">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white">
            <Mascote estado="parado" tamanho={26} />
          </span>
          {!navigationCollapsed ? (
            <span className="min-w-0">
              <span className="block text-base font-bold leading-tight tracking-tight">Protus</span>
              <span className="block text-2xs font-medium text-sidebar-muted">Prontuário com IA</span>
            </span>
          ) : null}
        </Link>
      </div>

      {!navigationCollapsed ? (
        <p className="px-6 pb-1 pt-3 text-2xs font-semibold uppercase tracking-[0.12em] text-sidebar-muted/80">Menu</p>
      ) : null}
      <nav className="flex-1 space-y-1 px-3 pt-1" aria-label="Navegação principal">
        {NAV.map(({ href, icon: Icon, label }) => {
          const active = isActivePath(pathname, href)
          return (
            <Link
              key={href}
              href={href}
              title={navigationCollapsed ? label : undefined}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'group relative flex min-h-11 items-center rounded-xl text-[14.5px] transition-colors',
                navigationCollapsed ? 'justify-center px-2' : 'gap-3 px-2',
                active
                  ? 'bg-white/[0.08] font-semibold text-white'
                  : 'font-medium text-sidebar-muted hover:bg-white/[0.05] hover:text-sidebar-ink'
              )}
            >
              {active ? <span className="absolute inset-y-2.5 -left-3 w-[3px] rounded-r-full bg-primary-300" aria-hidden="true" /> : null}
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors',
                  active ? 'text-primary-200' : 'text-sidebar-muted group-hover:text-sidebar-ink'
                )}
                aria-hidden="true"
              >
                <Icon className="h-[18px] w-[18px]" />
              </span>
              {!navigationCollapsed ? <span>{label}</span> : <span className="sr-only">{label}</span>}
            </Link>
          )
        })}
      </nav>

      <div className="p-3">
        <div className={cn('flex items-center rounded-lg border border-white/[0.06] bg-white/[0.03] p-2', navigationCollapsed ? 'flex-col gap-2' : 'gap-3')}>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-raised text-xs font-semibold text-sidebar-ink ring-1 ring-white/10"
            title={navigationCollapsed ? name : undefined}
          >
            {initials(name)}
          </span>
          {!navigationCollapsed ? (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-sidebar-ink">{name}</p>
              <p className="truncate text-xs text-sidebar-muted">{user?.email}</p>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => void logout()}
            title="Sair"
            aria-label="Sair"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          className="mt-2 hidden min-h-8 w-full items-center justify-center gap-2 rounded-md text-xs text-sidebar-muted hover:bg-white/5 hover:text-sidebar-ink lg:flex"
          aria-label={navigationCollapsed ? 'Expandir navegação' : 'Recolher navegação'}
        >
          {navigationCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          {!navigationCollapsed ? 'Recolher menu' : null}
        </button>
      </div>
    </>
  )

  return (
    <div className="flex min-h-dvh">
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-white/5 bg-sidebar shadow-[1px_0_12px_rgb(15_26_43/0.12)] transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[76px]' : 'w-60'
        )}
      >
        {navigation}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 animate-fade-in bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-label="Fechar navegação"
          />
          <aside className="relative flex h-full w-[min(288px,86vw)] animate-slide-in-left flex-col bg-sidebar shadow-overlay" role="dialog" aria-modal="true" aria-label="Navegação">
            <button
              type="button"
              className="absolute right-3 top-3 z-10 rounded-md p-2 text-slate-400 hover:bg-white/10"
              onClick={() => setMobileOpen(false)}
              aria-label="Fechar navegação"
            >
              <X className="h-5 w-5" />
            </button>
            {navigation}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/90 px-3 shadow-panel backdrop-blur lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-2 text-slate-600 hover:bg-slate-100"
            aria-label="Abrir navegação"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-[15px] font-bold tracking-tight text-ink">Protus</span>
        </header>

        <main className="min-w-0 flex-1">
          {/* Remonta a cada rota para a página entrar com um fade curto. */}
          <div key={pathname} className="animate-page-in">{children}</div>
        </main>
      </div>
    </div>
  )
}
