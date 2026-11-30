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
      <div className={cn('flex h-16 items-center', navigationCollapsed ? 'justify-center px-2' : 'px-5')}>
        <Link href="/" className="flex items-center gap-2.5 text-white" aria-label="PEP IA, ir para o início">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary-600 text-sm font-bold tracking-tight">
            P
          </span>
          {!navigationCollapsed ? <span className="text-[15px] font-semibold tracking-tight">PEP IA</span> : null}
        </Link>
      </div>

      <nav className="flex-1 space-y-0.5 px-3 pt-2" aria-label="Navegação principal">
        {NAV.map(({ href, icon: Icon, label }) => {
          const active = isActivePath(pathname, href)
          return (
            <Link
              key={href}
              href={href}
              title={navigationCollapsed ? label : undefined}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'group relative flex min-h-10 items-center rounded-md text-[15px] transition-colors',
                navigationCollapsed ? 'justify-center px-2' : 'gap-3 px-3',
                active
                  ? 'bg-sidebar-raised font-medium text-white'
                  : 'text-sidebar-muted hover:bg-white/5 hover:text-sidebar-ink'
              )}
            >
              {active ? <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary-300" aria-hidden="true" /> : null}
              <Icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-primary-200' : 'text-sidebar-muted group-hover:text-sidebar-ink')} aria-hidden="true" />
              {!navigationCollapsed ? <span>{label}</span> : <span className="sr-only">{label}</span>}
            </Link>
          )
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className={cn('flex items-center', navigationCollapsed ? 'flex-col gap-2' : 'gap-3 px-1')}>
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-raised text-xs font-semibold text-sidebar-ink"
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
          'sticky top-0 hidden h-dvh shrink-0 flex-col bg-sidebar transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[76px]' : 'w-60'
        )}
      >
        {navigation}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-label="Fechar navegação"
          />
          <aside className="relative flex h-full w-[min(288px,86vw)] flex-col bg-sidebar shadow-overlay" role="dialog" aria-modal="true" aria-label="Navegação">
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
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface px-3 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-md p-2 text-slate-600 hover:bg-slate-100"
            aria-label="Abrir navegação"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-[15px] font-semibold tracking-tight text-ink">PEP IA</span>
        </header>

        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  )
}
