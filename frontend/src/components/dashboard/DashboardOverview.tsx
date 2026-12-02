'use client'

import Link from 'next/link'
import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  Clock3,
  PlayCircle,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { api } from '@/services/api'
import type { CalendarAppointment } from '@/types'
import { useSession } from '@/components/providers/SessionProvider'
import { ErrorState, LoadingState } from '@/components/ui/AsyncState'
import { Mascote } from '@/components/ui/Mascote'
import { cn } from '@/components/shared/utils'
import { StatCard, type AccentTone } from '@/components/ui/StatCard'
import { SectionCard } from '@/components/ui/SectionCard'
import { Avatar } from '@/components/ui/Avatar'
import { displayName, greeting } from '@/components/shared/display-name'
import { dateToInput, monthToInput, shiftMonth } from './calendar-utils'
import { formatPhone } from '@/lib/masks'

const FIRST_STEPS = [
  {
    href: '/settings',
    title: 'Revise sua agenda',
    description: 'Dias, turnos e o prontuário que cada agenda usa.',
  },
  {
    href: '/patients/new',
    title: 'Cadastre um paciente',
    description: 'Use dados fictícios nesta versão beta.',
  },
  {
    href: '/agendas',
    title: 'Marque e inicie a consulta',
    description: 'Clique em um horário livre na agenda.',
  },
]

const STATUS: Record<string, { label: string; cls: string }> = {
  em_espera: { label: 'Agendada', cls: 'border-slate-200 bg-white text-slate-600' },
  em_consulta: { label: 'Em atendimento', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  finalizado: { label: 'Finalizada', cls: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  cancelado: { label: 'Cancelada', cls: 'border-slate-200 bg-slate-50 text-slate-500 line-through' },
  faltou: { label: 'Faltou', cls: 'border-red-200 bg-red-50 text-red-700' },
}

function timeLabel(value: string) {
  return new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function dayLabel(key: string) {
  const date = new Date(`${key}T12:00:00`)
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'long' })
  const day = date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })
  const prefix = key === dateToInput(tomorrow) ? 'Amanhã' : weekday.charAt(0).toUpperCase() + weekday.slice(1)
  return `${prefix}, ${day}`
}

function startOfWeek(date: Date) {
  const start = new Date(date)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

export function DashboardOverview() {
  const { user } = useSession()
  const now = new Date()
  const todayKey = dateToInput(now)
  const currentMonth = monthToInput(now)

  const dashboardQuery = useQuery({
    queryKey: ['schedule-dashboard', currentMonth],
    queryFn: () => api.schedule.dashboard(currentMonth),
  })
  const agendas = dashboardQuery.data?.agendas || []
  const activeAgendaIds = agendas.filter((agenda) => agenda.status === 'ativa').map((agenda) => agenda.id)

  const appointmentsQuery = useQuery({
    queryKey: ['home-appointments', activeAgendaIds.join(','), currentMonth],
    enabled: Boolean(dashboardQuery.data),
    queryFn: async () => {
      const months = [shiftMonth(currentMonth, -1), currentMonth, shiftMonth(currentMonth, 1)]
      const responses = await Promise.all(
        activeAgendaIds.flatMap((id) => months.map((month) => api.schedule.agendaCalendar(id, month))),
      )
      const byId = new Map<string, CalendarAppointment>()
      responses.flatMap((response) => response.appointments).forEach((item) => {
        if (item.scheduledAt) byId.set(item.id, item)
      })
      return Array.from(byId.values()).sort(
        (a, b) => new Date(a.scheduledAt as string).getTime() - new Date(b.scheduledAt as string).getTime(),
      )
    },
  })

  const recentPatientsQuery = useQuery({
    queryKey: ['home-recent-patients'],
    queryFn: () => api.patients.page({ sort: 'recent', limit: 5 }),
  })

  const appointments = appointmentsQuery.data
  const view = useMemo(() => {
    const list = appointments || []
    const keyOf = (item: CalendarAppointment) => dateToInput(new Date(item.scheduledAt as string))
    const weekStart = startOfWeek(new Date())
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekEnd.getDate() + 7)
    const horizon = new Date()
    horizon.setHours(0, 0, 0, 0)
    horizon.setDate(horizon.getDate() + 8)

    const today = list.filter((item) => keyOf(item) === todayKey)
    const inProgress = list.filter((item) => item.status === 'em_consulta')
    const upcomingDays = new Map<string, CalendarAppointment[]>()
    list
      .filter((item) => {
        const at = new Date(item.scheduledAt as string)
        return item.status === 'em_espera' && keyOf(item) > todayKey && at < horizon
      })
      .forEach((item) => {
        const key = keyOf(item)
        upcomingDays.set(key, [...(upcomingDays.get(key) || []), item])
      })
    const week = list.filter((item) => {
      const at = new Date(item.scheduledAt as string)
      return at >= weekStart && at < weekEnd && item.status !== 'cancelado'
    })
    return { today, inProgress, upcomingDays: Array.from(upcomingDays.entries()), weekCount: week.length }
  }, [appointments, todayKey])

  const stats = dashboardQuery.data?.stats
  const showFirstSteps = Boolean(stats && stats.patientsCount === 0 && stats.consultationsCount === 0)
  const nextToday = view.today.find(
    (item) => item.status === 'em_espera' && new Date(item.scheduledAt as string).getTime() >= Date.now(),
  )
  const name = displayName(user)
  const dateLabel = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  const loadingAppointments = dashboardQuery.isLoading || appointmentsQuery.isLoading

  const kpis: Array<{ label: string; value: number | string; hint: string; icon: LucideIcon; tone: AccentTone }> = [
    { label: 'Consultas nesta semana', value: appointmentsQuery.data ? view.weekCount : '–', hint: 'Em todas as agendas', icon: CalendarDays, tone: 'blue' },
    { label: 'Aguardando atendimento', value: stats?.waitingConsultationsCount ?? '–', hint: 'Marcadas e não iniciadas', icon: Clock3, tone: 'amber' },
    { label: 'Finalizadas no mês', value: stats?.completedConsultationsCount ?? '–', hint: 'Prontuários concluídos', icon: CheckCircle2, tone: 'green' },
    { label: 'Pacientes cadastrados', value: stats?.patientsCount ?? '–', hint: 'Total na base', icon: Users, tone: 'violet' },
  ]

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 lg:px-8 lg:py-8">
      <header className="relative mb-6 overflow-hidden rounded-xl border border-primary-800 bg-primary-700 px-5 py-5 text-white shadow-panel sm:px-6">
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white">
              <Mascote estado={dashboardQuery.isError ? 'atencao' : 'parado'} tamanho="md" />
            </span>
            <div>
              <p className="text-sm font-medium text-primary-100">{dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}</p>
              <h1 className="mt-0.5 text-2xl font-semibold leading-tight tracking-tight text-white">
                {greeting(now)}{name ? `, ${name}` : ''}
              </h1>
              <p className="mt-1 text-sm text-primary-50">
                {loadingAppointments
                  ? 'Carregando o seu dia...'
                  : view.today.length
                    ? `Você tem ${view.today.length} ${view.today.length === 1 ? 'consulta' : 'consultas'} hoje${nextToday ? `, a próxima às ${timeLabel(nextToday.scheduledAt as string)}` : ''}.`
                    : 'Sua agenda de hoje está livre.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/patients/new" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/30 bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/20 focus-visible:ring-white"><UserPlus className="h-4 w-4" aria-hidden="true" /> Novo paciente</Link>
            <Link href="/agendas" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white bg-white px-4 py-2 text-sm font-semibold text-primary-800 shadow-button hover:bg-primary-50 focus-visible:ring-white"><CalendarPlus className="h-4 w-4" aria-hidden="true" /> Marcar consulta</Link>
          </div>
        </div>
      </header>

      {view.inProgress.map((item) => (
        <div key={item.id} className="mb-5 flex flex-col gap-3 rounded-xl border border-l-4 border-amber-200 border-l-amber-400 bg-amber-50 px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between" role="status">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 ring-4 ring-amber-50" aria-hidden="true">
              <PlayCircle className="h-5 w-5" />
            </span>
            <div>
              <p className="text-base font-semibold text-amber-950">Atendimento em andamento com {item.patientName}</p>
              <p className="text-sm text-amber-800">
                Marcado para {new Date(item.scheduledAt as string).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                {item.scheduleTitle ? ` na ${item.scheduleTitle}` : ''}. Finalize para liberar o prontuário.
              </p>
            </div>
          </div>
          <Link href={`/consultations/${item.id}`} className="btn-primary shrink-0 justify-center">
            <PlayCircle className="h-4 w-4" aria-hidden="true" /> Retomar atendimento
          </Link>
        </div>
      ))}

      <dl className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => <StatCard key={kpi.label} {...kpi} />)}
      </dl>

      {showFirstSteps ? (
        <SectionCard id="first-steps-title" title="Para começar" icon={Sparkles} tone="blue" className="mb-6">
          <ol className="grid gap-3 p-4 md:grid-cols-3">
            {FIRST_STEPS.map((step, index) => (
              <li key={step.href}>
                <Link href={step.href} className="group flex h-full gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3.5 transition-[border-color,background-color,box-shadow] hover:border-primary-200 hover:bg-primary-50/50 hover:shadow-sm">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-100 text-sm font-semibold tabular-nums text-primary-800">{index + 1}</span>
                  <span>
                    <span className="block text-[15px] font-medium text-slate-900 group-hover:text-primary-800">{step.title}</span>
                    <span className="mt-0.5 block text-sm text-slate-500">{step.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </SectionCard>
      ) : null}

      {dashboardQuery.isError ? (
        <div className="mb-6 rounded-xl border border-slate-200 bg-white shadow-sm">
          <ErrorState message={dashboardQuery.error.message} onRetry={() => void dashboardQuery.refetch()} />
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <SectionCard
            id="today-title"
            title="Hoje"
            icon={CalendarClock}
            tone="blue"
            subtitle={loadingAppointments
              ? 'Carregando...'
              : view.today.length
                ? `${view.today.length} ${view.today.length === 1 ? 'consulta' : 'consultas'}${nextToday ? ` · próxima às ${timeLabel(nextToday.scheduledAt as string)}` : ''}`
                : 'Nenhuma consulta marcada para hoje.'}
            action={(
              <Link href="/agendas" className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-primary-700 hover:bg-primary-50 hover:text-primary-800">
                Abrir agenda <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          >
            {loadingAppointments ? (
              <LoadingState label="Carregando consultas..." />
            ) : view.today.length ? (
              <ol className="space-y-2 p-3">
                {view.today.map((item) => {
                  const status = STATUS[item.status] || STATUS.em_espera
                  const isNext = nextToday?.id === item.id
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/consultations/${item.id}`}
                        className={cn(
                          'grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-4 rounded-xl border px-3 py-3 transition-[border-color,background-color,box-shadow] hover:border-primary-200 hover:shadow-sm',
                          isNext ? 'border-primary-200 bg-primary-50/70' : 'border-slate-200 bg-slate-50/60 hover:bg-white',
                        )}
                      >
                        <time
                          className={cn(
                            'flex h-11 items-center justify-center rounded-lg text-base font-semibold tabular-nums',
                            isNext ? 'bg-primary-600 text-white shadow-sm' : 'bg-white text-slate-900 ring-1 ring-slate-200',
                          )}
                          dateTime={item.scheduledAt as string}
                        >
                          {timeLabel(item.scheduledAt as string)}
                        </time>
                        <span className="flex min-w-0 items-center gap-3">
                          <Avatar name={item.patientName} size="sm" />
                          <span className="min-w-0">
                            <span className="block truncate text-base font-medium text-slate-950">{item.patientName}</span>
                            <span className="block truncate text-sm text-slate-500">
                              {[item.scheduleTitle, item.chiefComplaint].filter(Boolean).join(' · ') || 'Consulta'}
                            </span>
                          </span>
                        </span>
                        <span className={cn('rounded-full border px-2.5 py-1 text-xs font-medium', isNext ? 'border-primary-200 bg-white text-primary-800' : status.cls)}>
                          {isNext ? 'Próxima' : status.label}
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ol>
            ) : null}
          </SectionCard>

          <SectionCard
            id="next-days-title"
            title="Próximos 7 dias"
            icon={CalendarRange}
            tone="violet"
            subtitle="Consultas marcadas em todas as agendas ativas."
          >
            {loadingAppointments ? (
              <LoadingState label="Carregando consultas..." />
            ) : view.upcomingDays.length ? (
              <div className="space-y-3 p-4">
                {view.upcomingDays.map(([key, items]) => (
                  <div key={key} className="grid gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 md:grid-cols-[11rem_minmax(0,1fr)]">
                    <p className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                      <span className="h-2 w-2 rounded-full bg-primary-400" aria-hidden="true" />
                      {dayLabel(key)}
                    </p>
                    <ul className="space-y-1">
                      {items.map((item) => (
                        <li key={item.id}>
                          <Link href={`/consultations/${item.id}`} className="-mx-2 flex items-baseline gap-3 rounded-lg px-2 py-1 hover:bg-white hover:shadow-sm">
                            <span className="w-12 shrink-0 text-sm font-semibold tabular-nums text-primary-800">{timeLabel(item.scheduledAt as string)}</span>
                            <span className="min-w-0 truncate text-[15px] text-slate-900">{item.patientName}</span>
                            {item.scheduleTitle ? <span className="hidden truncate text-sm text-slate-500 sm:inline">{item.scheduleTitle}</span> : null}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyLine>Nada marcado para os próximos dias.</EmptyLine>
            )}
          </SectionCard>
        </div>

        <aside className="space-y-6">
          <SectionCard
            id="recent-patients-title"
            title="Pacientes recentes"
            icon={Users}
            tone="green"
            action={<Link href="/patients" className="rounded-lg px-2 py-1 text-sm font-medium text-primary-700 hover:bg-primary-50 hover:text-primary-800">Ver todos</Link>}
          >
            {recentPatientsQuery.isLoading ? (
              <LoadingState label="Carregando pacientes..." />
            ) : recentPatientsQuery.data?.items.length ? (
              <ul className="space-y-1 p-2">
                {recentPatientsQuery.data.items.map((patient) => (
                  <li key={patient.id}>
                    <Link href={`/patients/${patient.id}`} className="flex items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 transition-[border-color,background-color,box-shadow] hover:border-slate-200 hover:bg-slate-50 hover:shadow-sm">
                      <Avatar name={patient.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-slate-900">{patient.name}</span>
                        <span className="block truncate text-sm text-slate-500">{formatPhone(patient.phone) || patient.email || 'Sem contato cadastrado'}</span>
                      </span>
                      {patient.allergies ? (
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-50 ring-1 ring-red-200">
                          <AlertTriangle className="h-3.5 w-3.5 text-red-600" aria-label={`Alergias: ${patient.allergies}`} />
                        </span>
                      ) : null}
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyLine>
                Nenhum paciente ainda.{' '}
                <Link href="/patients/new" className="font-medium text-primary-700 hover:text-primary-800">Cadastrar</Link>
              </EmptyLine>
            )}
          </SectionCard>

          <SectionCard
            id="agendas-title"
            title="Agendas"
            icon={CalendarDays}
            tone="amber"
            action={<Link href="/settings" className="rounded-lg px-2 py-1 text-sm font-medium text-primary-700 hover:bg-primary-50 hover:text-primary-800">Gerenciar</Link>}
          >
            {dashboardQuery.isLoading ? (
              <LoadingState label="Carregando agendas..." />
            ) : agendas.length ? (
              <ul className="space-y-2 p-3">
                {agendas.map((agenda) => (
                  <li key={agenda.id}>
                    <Link href={`/agendas/${agenda.id}`} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5 transition-[border-color,background-color,box-shadow] hover:border-primary-200 hover:bg-white hover:shadow-sm">
                      <span
                        className={cn('h-2.5 w-2.5 shrink-0 rounded-full ring-4', agenda.status === 'ativa' ? 'bg-emerald-500 ring-emerald-100' : 'bg-slate-300 ring-slate-100')}
                        aria-label={agenda.status === 'ativa' ? 'Ativa' : 'Inativa'}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-slate-900">{agenda.title}</span>
                        <span className="block truncate text-sm text-slate-500">{agenda.specialty}</span>
                      </span>
                      <span className="shrink-0 rounded-lg bg-white px-2 py-1 text-right text-sm text-slate-500 ring-1 ring-slate-200">
                        <span className="font-semibold tabular-nums text-slate-900">{agenda.appointmentsThisMonthCount}</span> no mês
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyLine>
                Nenhuma agenda criada.{' '}
                <Link href="/settings" className="font-medium text-primary-700 hover:text-primary-800">Criar agenda</Link>
              </EmptyLine>
            )}
          </SectionCard>
        </aside>
      </div>
    </div>
  )
}

function EmptyLine({ children }: { children: ReactNode }) {
  return (
    <p className="m-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-4 text-sm text-slate-500">{children}</p>
  )
}
