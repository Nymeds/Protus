'use client'

import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Mic,
  PlayCircle,
  UserPlus,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { api } from '@/services/api'
import type { CalendarAppointment } from '@/types'
import { useSession } from '@/components/providers/SessionProvider'
import { ErrorState, LoadingState } from '@/components/ui/AsyncState'
import { cn } from '@/components/shared/utils'
import { StatCard, StatStrip, type AccentTone } from '@/components/ui/StatCard'
import { PageHeader } from '@/components/ui/PageHeader'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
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

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  em_espera: { label: 'Agendada', tone: 'neutral' },
  em_consulta: { label: 'Em atendimento', tone: 'warn' },
  finalizado: { label: 'Finalizada', tone: 'ok' },
  cancelado: { label: 'Cancelada', tone: 'neutral' },
  faltou: { label: 'Faltou', tone: 'danger' },
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

function timeLabel(value: string) {
  return new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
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
  const [selectedDay, setSelectedDay] = useState(todayKey)
  const view = useMemo(() => {
    const list = appointments || []
    const keyOf = (item: CalendarAppointment) => dateToInput(new Date(item.scheduledAt as string))
    const weekStart = startOfWeek(new Date())
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekEnd.getDate() + 7)

    const today = list.filter((item) => keyOf(item) === todayKey)
    const inProgress = list.filter((item) => item.status === 'em_consulta')
    const week = list.filter((item) => {
      const at = new Date(item.scheduledAt as string)
      return at >= weekStart && at < weekEnd && item.status !== 'cancelado'
    })
    const openWeekDays = new Set(
      agendas.filter((agenda) => agenda.status === 'ativa').flatMap((agenda) => agenda.activeWeekDays || []),
    )
    const weekDays = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart)
      date.setDate(date.getDate() + index)
      const key = dateToInput(date)
      const items = list.filter((item) => keyOf(item) === key && item.status !== 'cancelado')
      return {
        key,
        date,
        items,
        past: key < todayKey,
        closed: openWeekDays.size > 0 && !openWeekDays.has(date.getDay()) && !items.length,
      }
    })
    return { today, inProgress, weekDays, weekCount: week.length }
  }, [appointments, todayKey, agendas])

  const stats = dashboardQuery.data?.stats
  const showFirstSteps = Boolean(stats && stats.patientsCount === 0 && stats.consultationsCount === 0)
  const nextToday = view.today.find(
    (item) => item.status === 'em_espera' && new Date(item.scheduledAt as string).getTime() >= Date.now(),
  )
  // Próximo a atender: o primeiro ainda não iniciado a partir de hoje (inclui
  // quem está atrasado hoje), senão o próximo dia com consulta.
  const nextAppointment = (appointments || []).find(
    (item) => item.status === 'em_espera' && dateToInput(new Date(item.scheduledAt as string)) >= todayKey,
  )
  const name = displayName(user)
  const dateLabel = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const loadingAppointments = dashboardQuery.isLoading || appointmentsQuery.isLoading
  const selected = view.weekDays.find((day) => day.key === selectedDay) || view.weekDays.find((day) => day.key === todayKey)
  const selectedTitle = selected
    ? selected.key === todayKey
      ? `Hoje, ${selected.date.toLocaleDateString('pt-BR', { weekday: 'long' })}`
      : capitalize(selected.date.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))
    : 'Hoje'
  const weekRange = view.weekDays.length
    ? `${view.weekDays[0].date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} a ${view.weekDays[6].date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
    : ''

  const kpis: Array<{ label: string; value: number | string; hint: string; icon: LucideIcon; tone: AccentTone }> = [
    { label: 'Consultas hoje', value: appointmentsQuery.data ? view.today.length : '–', hint: 'Em todas as agendas', icon: CalendarDays, tone: 'blue' },
    { label: 'Aguardando atendimento', value: stats?.waitingConsultationsCount ?? '–', hint: 'Marcadas e não iniciadas', icon: Clock3, tone: 'blue' },
    { label: 'Finalizadas no mês', value: stats?.completedConsultationsCount ?? '–', hint: 'Prontuários concluídos', icon: CheckCircle2, tone: 'blue' },
    { label: 'Pacientes cadastrados', value: stats?.patientsCount ?? '–', hint: 'Total na base', icon: Users, tone: 'blue' },
  ]

  return (
    <div className="mx-auto w-full max-w-[1328px] px-4 py-6 lg:px-8 lg:py-8">
      <PageHeader
        eyebrow={capitalize(dateLabel)}
        title={`${greeting(now)}${name ? `, ${name}` : ''}.`}
        description={loadingAppointments
          ? 'Carregando o seu dia...'
          : view.today.length
            ? `Você tem ${view.today.length} ${view.today.length === 1 ? 'consulta' : 'consultas'} hoje${nextToday ? `. A próxima começa às ${timeLabel(nextToday.scheduledAt as string)}` : ''}.`
            : 'Sua agenda de hoje está livre.'}
        actions={(
          <>
            <Link href="/patients/new" className="btn-secondary"><UserPlus className="h-4 w-4" aria-hidden="true" /> Novo paciente</Link>
            <Link href="/agendas" className="btn-primary"><CalendarPlus className="h-4 w-4" aria-hidden="true" /> Marcar consulta</Link>
          </>
        )}
      />

      <section aria-labelledby="summary-title">
        <h2 id="summary-title" className="section-label text-sidebar-muted">Resumo</h2>
        <StatStrip>
          {kpis.map((kpi) => <StatCard key={kpi.label} {...kpi} />)}
        </StatStrip>
      </section>

      {view.inProgress.map((item) => (
        <div key={item.id} className="mt-6 flex flex-col gap-3 rounded-2xl bg-state-warn-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between" role="status">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-state-warn" aria-hidden="true">
              <PlayCircle className="h-5 w-5" />
            </span>
            <div>
              <p className="text-base font-semibold text-ink">Atendimento em andamento com {item.patientName}</p>
              <p className="text-sm text-ink-secondary">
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

      {showFirstSteps ? (
        <section className="mt-8" aria-labelledby="first-steps-title">
          <h2 id="first-steps-title" className="section-label">Para começar</h2>
          <ol className="grid gap-4 md:grid-cols-3">
            {FIRST_STEPS.map((step, index) => (
              <li key={step.href}>
                <Link href={step.href} className="card-interactive group flex h-full gap-3 px-5 py-4">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-100 text-sm font-semibold tabular-nums text-primary-700">{index + 1}</span>
                  <span>
                    <span className="block text-[15px] font-semibold text-ink group-hover:text-primary-700">{step.title}</span>
                    <span className="mt-0.5 block text-sm text-ink-muted">{step.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {dashboardQuery.isError ? (
        <div className="card mt-6">
          <ErrorState message={dashboardQuery.error.message} onRetry={() => void dashboardQuery.refetch()} />
        </div>
      ) : null}

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0" aria-labelledby="agenda-title">
          <h2 id="agenda-title" className="section-label">Agenda</h2>
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3.5 pt-5">
              <h3 className="font-serif text-[19px] text-ink">Semana de {weekRange}</h3>
              <Link href="/agendas" className="text-sm font-semibold text-primary-600 hover:text-primary-700">Abrir agenda</Link>
            </div>
            <div className="grid grid-cols-4 gap-2 px-5 sm:grid-cols-7" role="tablist" aria-label="Dias da semana">
              {view.weekDays.map((day) => {
                const isToday = day.key === todayKey
                const isSelected = day.key === selected?.key
                const count = day.items.length
                const status = day.closed
                  ? 'Fechado'
                  : day.past && !count
                    ? 'Encerrado'
                    : count
                      ? null
                      : 'Livre'
                return (
                  <button
                    key={day.key}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedDay(day.key)}
                    className={cn(
                      'rounded-xl px-3 py-2.5 text-left transition-colors',
                      isSelected
                        ? 'bg-sidebar text-white'
                        : day.closed
                          ? 'bg-transparent text-ink-muted ring-1 ring-inset ring-line hover:bg-surface-tint'
                          : 'bg-surface-tint text-ink hover:bg-surface-sunken',
                    )}
                  >
                    <span className={cn('block text-xs font-medium', isSelected ? 'text-sidebar-muted' : 'text-ink-muted')}>
                      {WEEKDAY_SHORT[day.date.getDay()]}{isToday ? ' · Hoje' : ''}
                    </span>
                    <span className={cn('mt-0.5 block text-xl font-bold tabular-nums', day.closed && !isSelected ? 'text-ink-muted' : '')}>
                      {String(day.date.getDate()).padStart(2, '0')}
                    </span>
                    <span className={cn('mt-0.5 block truncate text-xs', isSelected ? 'text-sidebar-muted' : 'text-ink-muted')}>
                      {status || (
                        <>
                          <b className={cn('font-semibold', isSelected ? 'text-primary-300' : 'text-primary-600')}>{count}</b>{' '}
                          {count === 1 ? 'marcada' : 'marcadas'}
                        </>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="mt-5 border-t border-line px-5 pb-5 pt-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-ink">{selectedTitle}</h3>
                <p className="text-sm text-ink-muted">
                  {selected?.items.length
                    ? `${selected.items.length} ${selected.items.length === 1 ? 'consulta marcada' : 'consultas marcadas'}`
                    : ''}
                </p>
              </div>
              {loadingAppointments ? (
                <LoadingState label="Carregando consultas..." />
              ) : selected?.items.length ? (
                <ol className="space-y-2">
                  {selected.items.map((item) => {
                    const status = STATUS[item.status] || STATUS.em_espera
                    const isNext = nextAppointment?.id === item.id
                    return (
                      <li key={item.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3 sm:gap-4">
                        <time className="text-right text-sm font-semibold tabular-nums text-ink" dateTime={item.scheduledAt as string}>
                          {timeLabel(item.scheduledAt as string)}
                        </time>
                        <Link
                          href={`/consultations/${item.id}`}
                          className={cn(
                            'flex min-w-0 items-center gap-3 rounded-xl px-3.5 py-3 transition-colors',
                            isNext ? 'bg-primary-100 shadow-[inset_3px_0_0] shadow-primary-600 hover:bg-primary-200/60' : 'bg-surface-tint hover:bg-surface-sunken',
                          )}
                        >
                          <Avatar name={item.patientName} size="sm" className={isNext ? 'bg-white text-primary-700' : 'bg-white'} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold text-ink">{item.patientName}</span>
                            <span className="block truncate text-[13px] text-ink-muted">
                              {[item.scheduleTitle, item.chiefComplaint].filter(Boolean).join(' · ') || 'Consulta'}
                            </span>
                          </span>
                          {isNext ? (
                            <span className="btn-primary hidden min-h-8 px-3 py-1.5 text-[13px] sm:inline-flex"><Mic className="h-3.5 w-3.5" aria-hidden="true" /> Iniciar</span>
                          ) : (
                            <Badge tone={status.tone} className="bg-white">{status.label}</Badge>
                          )}
                        </Link>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <EmptyLine>
                  {selected?.closed ? 'Sem atendimento neste dia.' : 'Nenhuma consulta marcada neste dia.'}{' '}
                  <Link href="/agendas" className="font-semibold text-primary-600 hover:text-primary-700">Abrir agenda</Link>
                </EmptyLine>
              )}
            </div>
          </div>
        </section>

        <aside className="space-y-8">
          <section aria-labelledby="next-title">
            <h2 id="next-title" className="section-label">Próximo atendimento</h2>
            {nextAppointment ? (
              <div className="card p-6">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-primary-600">
                  {dateToInput(new Date(nextAppointment.scheduledAt as string)) === todayKey
                    ? 'Hoje'
                    : new Date(nextAppointment.scheduledAt as string).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}
                  {' · '}{timeLabel(nextAppointment.scheduledAt as string)}
                </p>
                <p className="mt-2 font-serif text-[26px] font-semibold leading-tight text-ink">{nextAppointment.patientName}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {[nextAppointment.scheduleTitle, nextAppointment.formTemplateName || nextAppointment.formTemplateVersion?.template?.name, nextAppointment.chiefComplaint]
                    .filter(Boolean)
                    .map((text) => (
                      <span key={text as string} className="rounded-lg bg-surface-tint px-2.5 py-1 text-[13px] text-ink-secondary">{text}</span>
                    ))}
                </div>
                <Link href={`/consultations/${nextAppointment.id}`} className="btn-primary mt-5 w-full justify-center py-3">
                  <Mic className="h-4 w-4" aria-hidden="true" /> Começar atendimento
                </Link>
              </div>
            ) : (
              <EmptyLine>
                Nenhuma consulta marcada pela frente.{' '}
                <Link href="/agendas" className="font-semibold text-primary-600 hover:text-primary-700">Marcar consulta</Link>
              </EmptyLine>
            )}
          </section>

          <section aria-labelledby="recent-patients-title">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 id="recent-patients-title" className="section-label mb-0">Pacientes recentes</h2>
              <Link href="/patients" className="text-sm font-semibold text-primary-600 hover:text-primary-700">Ver todos</Link>
            </div>
            <div className="card px-2 py-1.5">
              {recentPatientsQuery.isLoading ? (
                <LoadingState label="Carregando pacientes..." />
              ) : recentPatientsQuery.data?.items.length ? (
                <ul className="divide-y divide-line">
                  {recentPatientsQuery.data.items.map((patient) => (
                    <li key={patient.id}>
                      <Link href={`/patients/${patient.id}`} className="flex items-center gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-surface-tint">
                        <Avatar name={patient.name} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-ink">{patient.name}</span>
                          <span className="block truncate text-[13px] text-ink-muted">{formatPhone(patient.phone) || patient.email || 'Sem contato cadastrado'}</span>
                        </span>
                        {patient.allergies ? (
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-state-danger-soft">
                            <AlertTriangle className="h-3.5 w-3.5 text-state-danger" aria-label={`Alergias: ${patient.allergies}`} />
                          </span>
                        ) : null}
                        <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-4 text-sm text-ink-muted">
                  Nenhum paciente ainda.{' '}
                  <Link href="/patients/new" className="font-semibold text-primary-600 hover:text-primary-700">Cadastrar</Link>
                </p>
              )}
            </div>
          </section>

          {agendas.length > 1 ? (
            <section aria-labelledby="agendas-title">
              <div className="mb-3 flex items-baseline justify-between">
                <h2 id="agendas-title" className="section-label mb-0">Agendas</h2>
                <Link href="/settings" className="text-sm font-semibold text-primary-600 hover:text-primary-700">Gerenciar</Link>
              </div>
              <ul className="card divide-y divide-line px-2 py-1.5">
                {agendas.map((agenda) => (
                  <li key={agenda.id}>
                    <Link href={`/agendas/${agenda.id}`} className="flex items-center gap-3 rounded-xl px-3 py-3 hover:bg-surface-tint">
                      <span
                        className={cn('h-2 w-2 shrink-0 rounded-full', agenda.status === 'ativa' ? 'bg-state-ok' : 'bg-line-strong')}
                        aria-label={agenda.status === 'ativa' ? 'Ativa' : 'Inativa'}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-ink">{agenda.title}</span>
                        <span className="block truncate text-[13px] text-ink-muted">{agenda.specialty}</span>
                      </span>
                      <span className="shrink-0 text-[13px] text-ink-muted">
                        <b className="font-semibold tabular-nums text-ink">{agenda.appointmentsThisMonthCount}</b> no mês
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  )
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function EmptyLine({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl bg-surface-tint px-4 py-4 text-sm text-ink-muted">{children}</p>
  )
}
