'use client'

import Link from 'next/link'
import { startTransition, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  CalendarPlus,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Stethoscope,
  TrendingUp,
  Users,
} from 'lucide-react'
import { api } from '@/services/api'
import { useSession } from '@/components/providers/SessionProvider'
import { CalendarAppointment, ScheduleCalendarResponse } from '@/types'
import { cn, format } from '../shared/utils'
import {
  buildMonthGrid,
  dateToInput,
  formatMonthHeading,
  monthToInput,
  shiftMonth,
  WEEKDAY_LABELS,
} from './calendar-utils'
import { QuickScheduleModal } from './QuickScheduleModal'
import { formatPhone } from '@/lib/masks'

export function DashboardContent() {
  const { user } = useSession()
  const [month, setMonth] = useState(() => monthToInput(new Date()))
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [quickModalOpen, setQuickModalOpen] = useState(false)

  const calendarQuery = useQuery<ScheduleCalendarResponse>({
    queryKey: ['schedule-calendar', month],
    queryFn: () => api.schedule.calendar(month),
  })

  const patientsQuery = useQuery({
    queryKey: ['patients', 'dashboard'],
    queryFn: () => api.patients.list(),
  })

  const appointmentsByDate = useMemo(() => {
    const grouped = new Map<string, CalendarAppointment[]>()
    for (const appointment of calendarQuery.data?.appointments || []) {
      const key = appointment.localDateTime?.slice(0, 10)
      if (!key) continue
      const list = grouped.get(key) || []
      list.push(appointment)
      grouped.set(key, list)
    }
    return grouped
  }, [calendarQuery.data?.appointments])

  const monthDays = useMemo(() => buildMonthGrid(month), [month])
  const recentPatients = useMemo(() => {
    return [...(patientsQuery.data || [])]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5)
  }, [patientsQuery.data])

  const stats = [
    {
      label: 'Pacientes',
      value: calendarQuery.data?.stats.patientsCount ?? 0,
      icon: Users,
      color: 'text-blue-600 bg-blue-50',
    },
    {
      label: 'Consultas',
      value: calendarQuery.data?.stats.consultationsCount ?? 0,
      icon: ClipboardList,
      color: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Agenda de hoje',
      value: calendarQuery.data?.stats.todayAppointmentsCount ?? 0,
      icon: CalendarRange,
      color: 'text-amber-600 bg-amber-50',
    },
    {
      label: 'Concluidas',
      value: calendarQuery.data?.stats.completedConsultationsCount ?? 0,
      icon: TrendingUp,
      color: 'text-cyan-600 bg-cyan-50',
    },
  ]

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <QuickScheduleModal
        open={quickModalOpen}
        date={selectedDate}
        onClose={() => setQuickModalOpen(false)}
      />

      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 mb-8">
        <div>
          <p className="text-xs uppercase tracking-[0.22em] text-primary-600 mb-2">Dashboard medico</p>
          <h1 className="text-3xl font-bold text-slate-900">
            Bem-vindo, {user?.suggestedName || user?.name}
          </h1>
          <p className="text-sm text-slate-500 mt-2 max-w-2xl">
            Acompanhe o calendario da consulta, configure os turnos da agenda e marque pacientes em poucos cliques.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => {
              setSelectedDate(dateToInput(new Date()))
              setQuickModalOpen(true)
            }}
            className="btn-primary"
          >
            <CalendarPlus className="w-4 h-4" />
            Agendar rapido
          </button>
          <Link href="/settings" className="btn-secondary">
            <Stethoscope className="w-4 h-4" />
            Configurar agenda
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-8">
        {stats.map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="card p-4">
            <div className={`w-11 h-11 rounded-2xl ${color} flex items-center justify-center mb-3`}>
              <Icon className="w-5 h-5" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{value}</p>
            <p className="text-xs text-slate-500 mt-1">{label}</p>
          </div>
        ))}
      </div>

      <div className="grid xl:grid-cols-[1.35fr_0.65fr] gap-6">
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 capitalize">
                {formatMonthHeading(month)}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Clique em qualquer dia para abrir o helper de agendamento.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => startTransition(() => setMonth(shiftMonth(month, -1)))}
                className="btn-secondary p-2"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => startTransition(() => setMonth(monthToInput(new Date())))}
                className="btn-secondary"
              >
                Hoje
              </button>
              <button
                onClick={() => startTransition(() => setMonth(shiftMonth(month, 1)))}
                className="btn-secondary p-2"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="px-4 py-4">
            <div className="grid grid-cols-7 gap-2 mb-2">
              {WEEKDAY_LABELS.map((label) => (
                <div key={label} className="px-2 py-2 text-xs font-semibold text-slate-400 uppercase tracking-[0.16em]">
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-2">
              {monthDays.map((day) => {
                const appointments = appointmentsByDate.get(day.key) || []
                return (
                  <button
                    key={day.key}
                    onClick={() => {
                      setSelectedDate(day.key)
                      setQuickModalOpen(true)
                    }}
                    className={cn(
                      'min-h-[126px] rounded-2xl border p-3 text-left transition-colors',
                      day.isCurrentMonth
                        ? 'bg-white border-slate-200 hover:border-primary-300 hover:bg-primary-50/30'
                        : 'bg-slate-50 border-slate-100 text-slate-300',
                      day.isToday && 'border-primary-500 shadow-sm'
                    )}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span
                        className={cn(
                          'inline-flex w-8 h-8 rounded-xl items-center justify-center text-sm font-semibold',
                          day.isToday
                            ? 'bg-primary-600 text-white'
                            : day.isCurrentMonth
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-slate-100 text-slate-300'
                        )}
                      >
                        {day.date.getDate()}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {appointments.length ? `${appointments.length} ag.` : 'Livre'}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {appointments.slice(0, 3).map((appointment) => (
                        <Link
                          key={appointment.id}
                          href={`/consultations/${appointment.id}`}
                          onClick={(event) => event.stopPropagation()}
                          className="block rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 hover:border-primary-300 hover:bg-primary-50 transition-colors"
                        >
                          <p className="text-xs font-medium text-slate-800 truncate">
                            {appointment.patientName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {appointment.localDateTime?.slice(11, 16)} {appointment.chiefComplaint ? `· ${appointment.chiefComplaint}` : ''}
                          </p>
                        </Link>
                      ))}
                      {appointments.length > 3 && (
                        <p className="text-[11px] text-primary-600 font-medium">
                          +{appointments.length - 3} agendamento(s)
                        </p>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="card">
            <div className="px-5 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-800">Resumo da agenda</h2>
            </div>
            <div className="p-5 space-y-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
                <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Turnos ativos</p>
                <p className="text-sm font-semibold text-slate-900 mt-1">
                  {calendarQuery.data?.enabledShiftCount ?? 0} turno(s)
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
                <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Agendados no mes</p>
                <p className="text-sm font-semibold text-slate-900 mt-1">
                  {calendarQuery.data?.stats.scheduledThisMonthCount ?? 0} consulta(s)
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3">
                <p className="text-xs uppercase tracking-[0.18em] text-slate-400">Dias de atendimento</p>
                <p className="text-sm font-semibold text-slate-900 mt-1">
                  {(calendarQuery.data?.settings.activeWeekDays.length || 0)} dia(s) por semana
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {calendarQuery.data?.settings.workOnHolidays
                    ? 'Feriados habilitados'
                    : 'Feriados desabilitados'}
                </p>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-800">Pacientes recentes</h2>
              <Link href="/patients" className="text-xs text-primary-600 hover:text-primary-700">
                Ver todos
              </Link>
            </div>

            {!recentPatients.length ? (
              <div className="p-8 text-center">
                <Users className="w-10 h-10 text-slate-200 mx-auto mb-3" />
                <p className="text-sm text-slate-400">Nenhum paciente cadastrado</p>
                <Link href="/patients/new" className="btn-primary mt-4">
                  Cadastrar paciente
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-slate-50">
                {recentPatients.map((patient) => {
                  const lastConsultation = patient.consultations?.[0]
                  return (
                    <Link
                      key={patient.id}
                      href={`/patients/${patient.id}`}
                      className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800 truncate">{patient.name}</p>
                        <p className="text-xs text-slate-400">
                          {lastConsultation
                            ? `Ultima movimentacao: ${format(lastConsultation.scheduledAt || lastConsultation.createdAt)}`
                            : 'Sem consultas'}
                        </p>
                      </div>
                      <span className="text-xs text-slate-400 whitespace-nowrap">
                        {patient.quickCreated ? 'Rapido' : formatPhone(patient.phone) || '—'}
                      </span>
                    </Link>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {calendarQuery.isLoading && (
        <div className="text-sm text-slate-400 mt-4">Carregando agenda...</div>
      )}
      {calendarQuery.isError && (
        <div className="text-sm text-red-500 mt-4">{calendarQuery.error.message}</div>
      )}
    </div>
  )
}
