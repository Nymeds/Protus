'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, CalendarPlus, ChevronRight, PlayCircle, UserPlus } from 'lucide-react'
import { api } from '@/services/api'
import type { CalendarAppointment } from '@/types'
import { useSession } from '@/components/providers/SessionProvider'
import { ErrorState, LoadingState } from '@/components/ui/AsyncState'
import { Mascote } from '@/components/ui/Mascote'
import { cn } from '@/components/shared/utils'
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
  em_espera: { label: 'Agendada', cls: 'text-slate-600' },
  em_consulta: { label: 'Em atendimento', cls: 'text-amber-700' },
  finalizado: { label: 'Finalizada', cls: 'text-emerald-700' },
  cancelado: { label: 'Cancelada', cls: 'text-slate-400 line-through' },
  faltou: { label: 'Faltou', cls: 'text-red-600' },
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

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 lg:px-8 lg:py-8">
      <header className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-4">
          <Mascote estado={dashboardQuery.isError ? 'atencao' : 'parado'} tamanho="lg" />
          <div>
            <p className="text-sm text-slate-500">{dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}</p>
            <h1 className="mt-1 text-[28px] font-semibold leading-tight tracking-tight text-slate-950">
              {greeting(now)}{name ? `, ${name}` : ''}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/patients/new" className="btn-secondary"><UserPlus className="h-4 w-4" aria-hidden="true" /> Novo paciente</Link>
          <Link href="/agendas" className="btn-primary"><CalendarPlus className="h-4 w-4" aria-hidden="true" /> Marcar consulta</Link>
        </div>
      </header>

      {view.inProgress.map((item) => (
        <div key={item.id} className="mb-5 flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between" role="status">
          <div>
            <p className="text-base font-semibold text-amber-950">Atendimento em andamento com {item.patientName}</p>
            <p className="text-sm text-amber-800">
              Marcado para {new Date(item.scheduledAt as string).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
              {item.scheduleTitle ? ` na ${item.scheduleTitle}` : ''}. Finalize para liberar o prontuário.
            </p>
          </div>
          <Link href={`/consultations/${item.id}`} className="btn-primary shrink-0 justify-center bg-amber-600 hover:bg-amber-700 focus:ring-amber-500">
            <PlayCircle className="h-4 w-4" aria-hidden="true" /> Retomar atendimento
          </Link>
        </div>
      ))}

      {showFirstSteps ? (
        <section className="mb-6 rounded-lg border border-slate-200 bg-white" aria-labelledby="first-steps-title">
          <h2 id="first-steps-title" className="border-b border-slate-200 px-5 py-3.5 text-base font-semibold text-slate-950">Para começar</h2>
          <ol className="grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
            {FIRST_STEPS.map((step, index) => (
              <li key={step.href}>
                <Link href={step.href} className="group flex h-full gap-3 px-5 py-4 transition-colors hover:bg-slate-50">
                  <span className="text-sm font-semibold tabular-nums text-primary-600">{index + 1}.</span>
                  <span>
                    <span className="block text-[15px] font-medium text-slate-900 group-hover:text-primary-700">{step.title}</span>
                    <span className="mt-0.5 block text-sm text-slate-500">{step.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {dashboardQuery.isError ? (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white">
          <ErrorState message={dashboardQuery.error.message} onRetry={() => void dashboardQuery.refetch()} />
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white" aria-labelledby="today-title">
            <div className={cn('flex items-baseline justify-between gap-4 px-5 py-4', (loadingAppointments || view.today.length > 0) && 'border-b border-slate-200')}>
              <div>
                <h2 id="today-title" className="text-lg font-semibold text-slate-950">Hoje</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {loadingAppointments
                    ? 'Carregando...'
                    : view.today.length
                      ? `${view.today.length} ${view.today.length === 1 ? 'consulta' : 'consultas'}${nextToday ? ` · próxima às ${timeLabel(nextToday.scheduledAt as string)}` : ''}`
                      : 'Nenhuma consulta marcada para hoje.'}
                </p>
              </div>
              <Link href="/agendas" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary-700 hover:text-primary-800">
                Abrir agenda <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
            {loadingAppointments ? (
              <LoadingState label="Carregando consultas..." />
            ) : view.today.length ? (
              <ol className="divide-y divide-slate-100">
                {view.today.map((item) => {
                  const status = STATUS[item.status] || STATUS.em_espera
                  const isNext = nextToday?.id === item.id
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/consultations/${item.id}`}
                        className={cn(
                          'grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50',
                          isNext && 'bg-primary-50/60',
                        )}
                      >
                        <time className="text-lg font-semibold tabular-nums text-slate-900" dateTime={item.scheduledAt as string}>
                          {timeLabel(item.scheduledAt as string)}
                        </time>
                        <span className="min-w-0">
                          <span className="block truncate text-base font-medium text-slate-950">{item.patientName}</span>
                          <span className="block truncate text-sm text-slate-500">
                            {[item.scheduleTitle, item.chiefComplaint].filter(Boolean).join(' · ') || 'Consulta'}
                          </span>
                        </span>
                        <span className={cn('text-sm font-medium', status.cls)}>{isNext ? 'Próxima' : status.label}</span>
                      </Link>
                    </li>
                  )
                })}
              </ol>
            ) : null}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white" aria-labelledby="next-days-title">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 id="next-days-title" className="text-lg font-semibold text-slate-950">Próximos 7 dias</h2>
              <p className="mt-0.5 text-sm text-slate-500">Consultas marcadas em todas as agendas ativas.</p>
            </div>
            {loadingAppointments ? (
              <LoadingState label="Carregando consultas..." />
            ) : view.upcomingDays.length ? (
              <div className="divide-y divide-slate-100">
                {view.upcomingDays.map(([key, items]) => (
                  <div key={key} className="grid gap-x-6 gap-y-1 px-5 py-4 md:grid-cols-[11rem_minmax(0,1fr)]">
                    <p className="text-sm font-semibold text-slate-700">{dayLabel(key)}</p>
                    <ul className="space-y-1">
                      {items.map((item) => (
                        <li key={item.id}>
                          <Link href={`/consultations/${item.id}`} className="-mx-2 flex items-baseline gap-3 rounded px-2 py-1 hover:bg-slate-50">
                            <span className="w-12 shrink-0 text-sm font-semibold tabular-nums text-slate-900">{timeLabel(item.scheduledAt as string)}</span>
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
              <p className="px-5 py-5 text-sm text-slate-500">Nada marcado para os próximos dias.</p>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white" aria-labelledby="numbers-title">
            <h2 id="numbers-title" className="border-b border-slate-200 px-5 py-3.5 text-base font-semibold text-slate-950">Em números</h2>
            <dl className="divide-y divide-slate-100">
              {[
                { label: 'Consultas nesta semana', value: appointmentsQuery.data ? view.weekCount : '–' },
                { label: 'Finalizadas no mês', value: stats?.completedConsultationsCount ?? '–' },
                { label: 'Aguardando atendimento', value: stats?.waitingConsultationsCount ?? '–' },
                { label: 'Pacientes cadastrados', value: stats?.patientsCount ?? '–' },
              ].map((row) => (
                <div key={row.label} className="flex items-baseline justify-between px-5 py-3">
                  <dt className="text-sm text-slate-600">{row.label}</dt>
                  <dd className="text-xl font-semibold tabular-nums text-slate-950">{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white" aria-labelledby="recent-patients-title">
            <div className="flex items-baseline justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 id="recent-patients-title" className="text-base font-semibold text-slate-950">Pacientes recentes</h2>
              <Link href="/patients" className="text-sm font-medium text-primary-700 hover:text-primary-800">Ver todos</Link>
            </div>
            {recentPatientsQuery.isLoading ? (
              <LoadingState label="Carregando pacientes..." />
            ) : recentPatientsQuery.data?.items.length ? (
              <ul className="divide-y divide-slate-100">
                {recentPatientsQuery.data.items.map((patient) => (
                  <li key={patient.id}>
                    <Link href={`/patients/${patient.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-slate-900">{patient.name}</span>
                        <span className="block truncate text-sm text-slate-500">{formatPhone(patient.phone) || patient.email || 'Sem contato cadastrado'}</span>
                      </span>
                      {patient.allergies ? (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" aria-label={`Alergias: ${patient.allergies}`} />
                      ) : null}
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-slate-500">
                Nenhum paciente ainda.{' '}
                <Link href="/patients/new" className="font-medium text-primary-700 hover:text-primary-800">Cadastrar</Link>
              </p>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white" aria-labelledby="agendas-title">
            <div className="flex items-baseline justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 id="agendas-title" className="text-base font-semibold text-slate-950">Agendas</h2>
              <Link href="/settings" className="text-sm font-medium text-primary-700 hover:text-primary-800">Gerenciar</Link>
            </div>
            {dashboardQuery.isLoading ? (
              <LoadingState label="Carregando agendas..." />
            ) : agendas.length ? (
              <ul className="divide-y divide-slate-100">
                {agendas.map((agenda) => (
                  <li key={agenda.id}>
                    <Link href={`/agendas/${agenda.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-slate-50">
                      <span className={cn('h-2 w-2 shrink-0 rounded-full', agenda.status === 'ativa' ? 'bg-emerald-500' : 'bg-slate-300')} aria-label={agenda.status === 'ativa' ? 'Ativa' : 'Inativa'} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-slate-900">{agenda.title}</span>
                        <span className="block truncate text-sm text-slate-500">{agenda.specialty}</span>
                      </span>
                      <span className="shrink-0 text-right text-sm text-slate-500">
                        <span className="font-semibold tabular-nums text-slate-900">{agenda.appointmentsThisMonthCount}</span> no mês
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-sm text-slate-500">
                Nenhuma agenda criada.{' '}
                <Link href="/settings" className="font-medium text-primary-700 hover:text-primary-800">Criar agenda</Link>
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
