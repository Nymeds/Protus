'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Ref } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import {
  BarChart3,
  BrainCircuit,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  ExternalLink,
  FileText,
  MoreHorizontal,
  Settings2,
  ShieldCheck,
  UserX,
  Wrench,
  XCircle,
} from 'lucide-react'
import { api } from '@/services/api'
import { AgendaFormOption, listPublishedAgendaForms } from '@/services/agenda-form-options'
import {
  AppointmentOperation,
  CalendarAppointment,
  ScheduleAgenda,
  ScheduleAgendaSlotsResponse,
  ScheduleSlot,
} from '@/types'
import { buildMonthGrid, dateToInput, formatDateHeading, formatMonthHeading, shiftMonth } from '../dashboard/calendar-utils'
import { cn } from '../shared/utils'
import { Button } from '@/components/ui/Button'
import { SectionCard } from '@/components/ui/SectionCard'
import { IconChip } from '@/components/ui/StatCard'
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/AsyncState'
import { AgendaQuickScheduleModal } from './AgendaQuickScheduleModal'
import { AppointmentOperationDialog } from './AppointmentOperationDialog'

type SlotFilter = 'all' | 'free' | 'reserved' | 'in_progress' | 'completed'

interface AgendaRuntimeMetadata {
  specialtyCode?: string | null
  formTemplateId?: string | null
  formTemplateName?: string | null
  formVersion?: number | null
  formTemplate?: {
    id: string
    name: string
    status?: string
    latestVersion?: { id: string; version: number } | null
  } | null
}

interface AppointmentRuntimeMetadata {
  formMode?: 'dynamic' | null
  specialtyCode?: string | null
  formTemplateVersionId?: string | null
  scheduleFormTemplateId?: string | null
  formTemplateName?: string | null
  formVersion?: number | null
  formTemplate?: { id?: string; name?: string } | null
  formTemplateVersion?: {
    id?: string
    version?: number
    template?: { id?: string; name?: string } | null
  } | null
  consentStatus?: string | boolean | null
  consentReady?: boolean | null
  aiReadiness?: string | boolean | null
  aiReady?: boolean | null
}

const FILTERS: Array<{ id: SlotFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'free', label: 'Livres' },
  { id: 'reserved', label: 'Reservados' },
  { id: 'in_progress', label: 'Em consulta' },
  { id: 'completed', label: 'Finalizados' },
]

function parseInputDate(input: string) {
  return new Date(`${input}T00:00:00`)
}

function shiftDate(input: string, offset: number) {
  const date = parseInputDate(input)
  date.setDate(date.getDate() + offset)
  return dateToInput(date)
}

function getWeekDates(selectedDate: string) {
  const start = parseInputDate(selectedDate)
  const day = start.getDay()
  start.setDate(start.getDate() + (day === 0 ? -6 : 1 - day))
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start)
    date.setDate(start.getDate() + index)
    return dateToInput(date)
  })
}

function formatWeekRange(dates: string[]) {
  const format = (date: string) =>
    parseInputDate(date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
  return `${format(dates[0])} a ${format(dates[dates.length - 1])}`
}

function appointmentStatus(status?: string | null) {
  if (status === 'em_consulta' || status === 'active') return 'in_progress'
  if (status === 'finalizado' || status === 'completed') return 'completed'
  if (status === 'cancelado' || status === 'canceled') return 'canceled'
  if (status === 'faltou' || status === 'no_show') return 'no_show'
  return 'reserved'
}

function getSlotStatus(slot: ScheduleSlot) {
  if (slot.unavailableReason === 'capacidade_esgotada' && !slot.appointment) {
    return {
      label: 'Sem vaga',
      badgeClass: 'bg-amber-100 text-amber-800',
      dotClass: 'border-amber-300 bg-amber-50',
      cardClass: 'border-amber-200 bg-amber-50/40',
      description: 'Capacidade diária esgotada',
    }
  }

  if (slot.unavailableReason === 'horario_passado' && !slot.appointment) {
    return {
      label: 'Encerrado',
      badgeClass: 'bg-slate-200 text-slate-600',
      dotClass: 'border-slate-300 bg-slate-100',
      cardClass: 'border-slate-200 bg-slate-50/80',
      description: 'Horário já encerrado',
    }
  }

  if (slot.available || !slot.appointment) {
    return {
      label: 'Livre',
      badgeClass: 'bg-cyan-50 text-cyan-700',
      dotClass: 'border-cyan-500 bg-white',
      cardClass: 'border-slate-200 bg-white',
      description: 'Disponível para agendamento',
    }
  }

  const status = appointmentStatus(slot.appointment.status)
  if (status === 'in_progress') {
    return {
      label: 'Em consulta',
      badgeClass: 'bg-amber-50 text-amber-700',
      dotClass: 'border-amber-500 bg-amber-50',
      cardClass: 'border-amber-200 bg-amber-50/30',
      description: 'Atendimento em andamento',
    }
  }
  if (status === 'completed') {
    return {
      label: 'Finalizada',
      badgeClass: 'bg-emerald-50 text-emerald-700',
      dotClass: 'border-emerald-500 bg-emerald-50',
      cardClass: 'border-emerald-200 bg-emerald-50/20',
      description: 'Atendimento encerrado',
    }
  }
  if (status === 'no_show') {
    return {
      label: 'Faltou',
      badgeClass: 'bg-red-50 text-red-700',
      dotClass: 'border-red-400 bg-red-50',
      cardClass: 'border-red-100 bg-red-50/20',
      description: 'Ausência registrada',
    }
  }
  return {
    label: 'Reservada',
    badgeClass: 'bg-slate-100 text-slate-700',
    dotClass: 'border-primary-500 bg-primary-50',
    cardClass: 'border-slate-200 bg-white',
    description: 'Consulta agendada',
  }
}

function matchesFilter(slot: ScheduleSlot, filter: SlotFilter) {
  if (filter === 'all') return true
  if (filter === 'free') return slot.available
  if (!slot.appointment || slot.available) return false
  return appointmentStatus(slot.appointment.status) === filter
}

function getAgendaFormContext(agenda?: ScheduleAgenda, option?: AgendaFormOption) {
  const metadata = agenda as (ScheduleAgenda & AgendaRuntimeMetadata) | undefined
  const specialtyCode = metadata?.specialtyCode || ''
  const name = metadata?.formTemplate?.name || metadata?.formTemplateName || option?.name || ''
  const version =
    metadata?.formTemplate?.latestVersion?.version ||
    metadata?.formVersion ||
    option?.latestVersion?.version ||
    null
  const dynamic = Boolean(specialtyCode || metadata?.formTemplateId || option)

  return {
    name: name || 'Formulário padrão da especialidade',
    detail: version ? `Versão ${version} publicada` : 'Definido ao agendar',
    dynamic,
  }
}

function getAppointmentContext(appointment: CalendarAppointment, pinnedOption?: AgendaFormOption) {
  const metadata = appointment as CalendarAppointment & AppointmentRuntimeMetadata
  const dynamic = metadata.formMode === 'dynamic' || Boolean(metadata.formTemplateVersionId)
  const formName =
    metadata.formTemplate?.name ||
    metadata.formTemplateVersion?.template?.name ||
    metadata.formTemplateName ||
    pinnedOption?.name ||
    (dynamic ? 'Formulário dinâmico' : '')
  const version =
    metadata.formTemplateVersion?.version ||
    metadata.formVersion ||
    pinnedOption?.latestVersion?.version ||
    null

  const consentValue = metadata.consentStatus ?? metadata.consentReady
  const consentPositive =
    consentValue === true ||
    ['registrado', 'confirmado', 'concedido', 'granted', 'ready'].includes(String(consentValue).toLowerCase())
  const consentLabel =
    consentValue === undefined || consentValue === null
      ? dynamic
        ? 'Consentimento a confirmar'
        : ''
      : consentPositive
        ? 'Consentimento registrado'
        : 'Consentimento pendente'

  const aiValue = metadata.aiReadiness ?? metadata.aiReady
  const aiPositive =
    aiValue === true || ['pronta', 'pronto', 'ready'].includes(String(aiValue).toLowerCase())
  const aiLabel =
    aiValue === undefined || aiValue === null
      ? dynamic
        ? 'IA preparada ao iniciar'
        : ''
      : aiPositive
        ? 'IA pronta'
        : 'IA requer preparação'

  return {
    dynamic,
    formName,
    version,
    consentLabel,
    consentPositive,
    aiLabel,
    aiPositive,
    templateId: metadata.formTemplateVersion?.template?.id || null,
  }
}

function DayButton({
  date,
  data,
  selected,
  today,
  loading,
  onClick,
  buttonRef,
}: {
  date: string
  data?: ScheduleAgendaSlotsResponse
  selected: boolean
  today: boolean
  loading: boolean
  onClick: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const free = data?.slots.filter((slot) => slot.available).length || 0
  const occupied = data?.slots.filter((slot) => Boolean(slot.appointment)).length || 0
  const past = data?.slots.filter(
    (slot) => slot.unavailableReason === 'horario_passado' && !slot.appointment
  ).length || 0
  const dateValue = parseInputDate(date)
  const muted = selected ? 'text-primary-100' : 'text-slate-500'

  let detail: React.ReactNode
  if (loading) detail = 'Carregando...'
  else if (!data?.allowed) detail = 'Fechado'
  else if (!free && past) detail = occupied ? `${occupied} atendido(s)` : 'Encerrado'
  else detail = (
    <>
      {occupied ? (
        <><strong className={selected ? 'text-white' : 'text-slate-900'}>{occupied}</strong> {occupied === 1 ? 'marcada' : 'marcadas'}</>
      ) : (
        <><strong className={selected ? 'text-white' : 'text-primary-700'}>{free}</strong> livres</>
      )}
    </>
  )

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      className={cn(
        'min-w-0 rounded-md border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2',
        selected
          ? 'border-primary-600 bg-primary-600 text-white'
          : today
            ? 'border-primary-300 bg-white hover:bg-primary-50/50'
            : 'border-slate-200 bg-white hover:bg-slate-50',
        !selected && !data?.allowed && !loading && 'bg-slate-50 text-slate-400'
      )}
      aria-pressed={selected}
      aria-label={`Ver agenda de ${formatDateHeading(date)}`}
    >
      <p className={cn('text-xs font-medium capitalize', muted)}>
        {dateValue.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
        {today ? <span className={cn('ml-1 font-semibold', selected ? 'text-white' : 'text-primary-700')}>· hoje</span> : null}
      </p>
      <p className={cn('text-xl font-semibold tabular-nums leading-tight', selected ? 'text-white' : 'text-slate-950')}>
        {dateValue.toLocaleDateString('pt-BR', { day: '2-digit' })}
      </p>
      <p className={cn('mt-0.5 truncate text-xs', muted)}>{detail}</p>
    </button>
  )
}

function MiniMonth({
  selectedDate,
  today,
  appointments,
  onSelect,
}: {
  selectedDate: string
  today: string
  appointments: CalendarAppointment[]
  onSelect: (date: string) => void
}) {
  const month = selectedDate.slice(0, 7)
  const grid = buildMonthGrid(month)
  const counts = new Map<string, number>()
  appointments.forEach((item) => {
    if (!item.scheduledAt || item.status === 'cancelado') return
    const key = dateToInput(new Date(item.scheduledAt))
    counts.set(key, (counts.get(key) || 0) + 1)
  })
  const goMonth = (offset: number) => onSelect(`${shiftMonth(month, offset)}-01`)

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4" aria-label="Calendário do mês">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-base font-semibold text-slate-950 first-letter:uppercase">{formatMonthHeading(month)}</p>
        <div className="flex gap-1">
          <button type="button" onClick={() => goMonth(-1)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Mês anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => goMonth(1)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Próximo mês">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-xs font-medium text-slate-400">
        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((label, index) => <span key={index} className="py-1">{label}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {grid.map((day) => {
          const count = counts.get(day.key) || 0
          const selected = day.key === selectedDate
          return (
            <button
              key={day.key}
              type="button"
              onClick={() => onSelect(day.key)}
              aria-label={`${formatDateHeading(day.key)}${count ? `, ${count} consulta(s)` : ''}`}
              aria-pressed={selected}
              className={cn(
                'relative mx-auto flex h-9 w-9 flex-col items-center justify-center rounded-md text-sm tabular-nums transition-colors',
                selected
                  ? 'bg-primary-600 font-semibold text-white'
                  : day.key === today
                    ? 'font-semibold text-primary-700 ring-1 ring-inset ring-primary-300 hover:bg-primary-50'
                    : day.isCurrentMonth
                      ? 'text-slate-800 hover:bg-slate-100'
                      : 'text-slate-300 hover:bg-slate-50'
              )}
            >
              {day.date.getDate()}
              {count ? (
                <span className={cn('absolute bottom-1 h-1 w-1 rounded-full', selected ? 'bg-white' : 'bg-primary-500')} aria-hidden="true" />
              ) : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}

function AppointmentActionsMenu({
  appointment,
  templateId,
  onOperation,
}: {
  appointment: CalendarAppointment
  templateId?: string | null
  onOperation: (operation: AppointmentOperation) => void
}) {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus()
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div ref={menuRef} className="relative">
      <Button
        ref={triggerRef}
        size="icon"
        className="h-9 w-9"
        onClick={() => setOpen((value) => !value)}
        aria-label={`Mais ações para ${appointment.patientName}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-11 z-30 w-52 rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {templateId ? (
            <Link
              href={`/formularios/${templateId}`}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
            >
              <Wrench className="h-4 w-4 text-primary-600" aria-hidden="true" />
              Editar modelo
            </Link>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onOperation('reschedule')
            }}
            className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Remarcar
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onOperation('no_show')
            }}
            className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
          >
            <UserX className="h-4 w-4" aria-hidden="true" />
            Registrar falta
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onOperation('cancel')
            }}
            className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            Cancelar consulta
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function AgendaCalendarView({ agendaId }: { agendaId: string }) {
  const router = useRouter()
  const today = dateToInput(new Date())
  const [selectedDate, setSelectedDate] = useState(today)
  const [filter, setFilter] = useState<SlotFilter>('all')
  const [quickModalOpen, setQuickModalOpen] = useState(false)
  const [initialSlot, setInitialSlot] = useState<string | null>(null)
  const [operation, setOperation] = useState<AppointmentOperation | null>(null)
  const [operationAppointment, setOperationAppointment] = useState<CalendarAppointment | null>(null)
  const selectedDayButtonRef = useRef<HTMLButtonElement>(null)

  const month = selectedDate.slice(0, 7)
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate])
  const agendasQuery = useQuery({
    queryKey: ['schedule-agendas'],
    queryFn: () => api.schedule.agendas(),
  })
  const calendarQuery = useQuery({
    queryKey: ['agenda-calendar', agendaId, month],
    queryFn: () => api.schedule.agendaCalendar(agendaId, month),
  })
  const weekQueries = useQueries({
    queries: weekDates.map((date) => ({
      queryKey: ['agenda-slots', agendaId, date],
      queryFn: () => api.schedule.agendaSlots(agendaId, date),
      staleTime: 30_000,
    })),
  })

  const selectedDayIndex = weekDates.indexOf(selectedDate)
  const selectedDayQuery = selectedDayIndex >= 0 ? weekQueries[selectedDayIndex] : null
  const selectedDayData = selectedDayQuery?.data
  const selectedAgenda =
    calendarQuery.data?.agenda || agendasQuery.data?.agendas.find((agenda) => agenda.id === agendaId)
  const selectedAgendaMetadata = selectedAgenda as (ScheduleAgenda & AgendaRuntimeMetadata) | undefined
  const agendaSpecialtyCode = selectedAgendaMetadata?.specialtyCode || selectedAgenda?.specialty
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || ''
  const agendaFormsQuery = useQuery({
    queryKey: ['agenda-published-form-options', agendaSpecialtyCode],
    queryFn: () => listPublishedAgendaForms(agendaSpecialtyCode),
    enabled: Boolean(agendaSpecialtyCode),
    retry: false,
  })
  const agendaFormOptions = agendaFormsQuery.data || []
  const explicitAgendaFormOption = agendaFormOptions.find(
    (item) => item.id === selectedAgendaMetadata?.formTemplateId
  )
  const agendaFormOption = selectedAgendaMetadata?.formTemplateId
    ? explicitAgendaFormOption
    : agendaFormOptions.find((item) => item.isDefault)
  const formContext = getAgendaFormContext(selectedAgenda, agendaFormOption)
  const configurableFormId = selectedAgendaMetadata?.formTemplateId || agendaFormOption?.id || null
  const canConfigureForm = Boolean(agendaSpecialtyCode)
  const selectedSlots = selectedDayData?.slots || []
  const visibleSlots = selectedSlots.filter((slot) => matchesFilter(slot, filter))
  const freeCount = selectedSlots.filter((slot) => slot.available).length
  const occupiedCount = selectedSlots.filter((slot) => Boolean(slot.appointment)).length
  const pastCount = selectedSlots.filter(
    (slot) => slot.unavailableReason === 'horario_passado' && !slot.appointment
  ).length
  const filterCounts: Record<SlotFilter, number> = {
    all: selectedSlots.length,
    free: freeCount,
    reserved: selectedSlots.filter(
      (slot) => Boolean(slot.appointment) && appointmentStatus(slot.appointment?.status) === 'reserved'
    ).length,
    in_progress: selectedSlots.filter(
      (slot) => Boolean(slot.appointment) && appointmentStatus(slot.appointment?.status) === 'in_progress'
    ).length,
    completed: selectedSlots.filter(
      (slot) => Boolean(slot.appointment) && appointmentStatus(slot.appointment?.status) === 'completed'
    ).length,
  }

  const openOperation = (appointment: CalendarAppointment, nextOperation: AppointmentOperation) => {
    setOperationAppointment(appointment)
    setOperation(nextOperation)
  }

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      selectedDayButtonRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [selectedDate])

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1480px] flex-col gap-6 px-4 py-6 lg:px-8">
      <AgendaQuickScheduleModal
        agendaId={agendaId}
        open={quickModalOpen}
        date={selectedDate}
        initialSlot={initialSlot}
        onClose={() => {
          setQuickModalOpen(false)
          setInitialSlot(null)
        }}
      />
      <AppointmentOperationDialog
        appointment={operationAppointment}
        operation={operation}
        onClose={() => {
          setOperation(null)
          setOperationAppointment(null)
        }}
      />

      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between" aria-labelledby="agenda-title">
        <div className="min-w-0">
          <p className="text-sm text-slate-500">
            {selectedAgenda?.specialty || 'Agenda'}
            {selectedAgenda && selectedAgenda.status !== 'ativa' ? <span className="ml-2 font-medium text-amber-700">Inativa</span> : null}
          </p>
          <h1 id="agenda-title" className="mt-1 truncate text-[28px] font-semibold leading-tight tracking-tight text-slate-950">
            {selectedAgenda?.title || 'Agenda'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Prontuário usado: <span className="font-medium text-slate-800">{formContext.name}</span>
            <span className="hidden sm:inline"> · {formContext.detail}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(agendasQuery.data?.agendas.length || 0) > 1 ? (
            <>
              <label htmlFor="agenda-select" className="sr-only">Trocar de agenda</label>
              <select
                id="agenda-select"
                value={agendaId}
                onChange={(event) => router.push(`/agendas/${event.target.value}`)}
                className="form-input h-10 w-auto max-w-[16rem] py-2"
              >
                {(agendasQuery.data?.agendas || []).map((agenda) => (
                  <option key={agenda.id} value={agenda.id}>
                    {agenda.title} ({agenda.specialty})
                  </option>
                ))}
              </select>
            </>
          ) : null}
          {canConfigureForm ? (
            <Link
              href={configurableFormId ? `/formularios/${configurableFormId}` : '/formularios'}
              className="btn-secondary h-10"
            >
              <Wrench className="h-4 w-4" aria-hidden="true" />
              {configurableFormId ? 'Configurar formulário' : 'Escolher formulário'}
            </Link>
          ) : null}
          <Link href="/settings" aria-label="Configurar agenda" title="Configurar agenda" className="btn-secondary h-10 px-3">
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Button variant="primary" className="h-10" onClick={() => setQuickModalOpen(true)}>
            <CalendarPlus className="h-4 w-4" />
            Agendar
          </Button>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white" aria-label="Navegação por período">
        <div className="flex flex-col gap-3 px-4 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-base font-semibold text-slate-950">
            Semana de {formatWeekRange(weekDates)}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="icon"
              className="h-9 w-9"
              onClick={() => setSelectedDate(shiftDate(selectedDate, -7))}
              aria-label="Semana anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button className="h-9 px-3" onClick={() => setSelectedDate(today)}>
              Hoje
            </Button>
            <Button
              size="icon"
              className="h-9 w-9"
              onClick={() => setSelectedDate(shiftDate(selectedDate, 7))}
              aria-label="Próxima semana"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="scrollbar-hide overflow-x-auto p-3">
          <div className="grid min-w-[640px] grid-cols-7 gap-1.5">
            {weekDates.map((date, index) => (
              <DayButton
                key={date}
                date={date}
                data={weekQueries[index].data}
                selected={selectedDate === date}
                today={date === today}
                loading={weekQueries[index].isLoading}
                onClick={() => setSelectedDate(date)}
                buttonRef={selectedDate === date ? selectedDayButtonRef : undefined}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white" aria-labelledby="day-timeline-title">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="day-timeline-title" className="text-lg font-semibold text-slate-950 first-letter:uppercase">{formatDateHeading(selectedDate)}</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {selectedDayData?.allowed
                ? [
                    `${selectedSlots.length} horários`,
                    `${freeCount} ${freeCount === 1 ? 'livre' : 'livres'}`,
                    `${occupiedCount} ${occupiedCount === 1 ? 'ocupado' : 'ocupados'}`,
                    pastCount ? `${pastCount} já passaram` : null,
                  ].filter(Boolean).join(' · ')
                : 'Sem atendimento nesta data'}
            </p>
          </div>

          {selectedDayData?.allowed ? (
          <div
            className="scrollbar-hide flex w-fit max-w-full overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-0.5"
            aria-label="Filtrar horários"
            role="group"
          >
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                aria-label={`${item.label}: ${filterCounts[item.id]} horário(s)`}
                className={cn(
                  'whitespace-nowrap rounded px-3 py-1.5 text-sm font-medium',
                  filter === item.id
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                )}
                aria-pressed={filter === item.id}
              >
                {item.label}
                <span aria-hidden="true" className="ml-1.5 text-xs tabular-nums text-slate-400">
                  {filterCounts[item.id]}
                </span>
              </button>
            ))}
          </div>
          ) : null}
        </div>

        {!selectedDayQuery || selectedDayQuery.isLoading ? (
          <LoadingState label="Carregando horários do dia..." />
        ) : selectedDayQuery.isError ? (
          <ErrorState
            message={selectedDayQuery.error.message}
            onRetry={() => void selectedDayQuery.refetch()}
          />
        ) : !selectedDayData?.allowed ? (
          <div className="flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-600">{selectedDayData?.reason || 'A agenda não libera horários nesta data.'}</p>
            <Link href="/settings" className="text-sm font-medium text-primary-700 hover:text-primary-800">Ajustar dias de atendimento</Link>
          </div>
        ) : !visibleSlots.length ? (
          <EmptyState
            title="Nenhum horário neste filtro"
            description="Escolha outro status para visualizar a linha do tempo do dia."
          />
        ) : (
          <div className="min-h-[280px] px-3 py-4 sm:px-5">
            <ol className="space-y-1">
              {visibleSlots.map((slot, slotIndex) => {
                const status = getSlotStatus(slot)
                const shiftHeader =
                  slotIndex === 0 || visibleSlots[slotIndex - 1].shiftLabel !== slot.shiftLabel ? (
                    <p className="pb-1 pt-3 text-xs font-semibold text-slate-500 first:pt-0">{slot.shiftLabel}</p>
                  ) : null
                const appointment = slot.appointment
                const canManage =
                  appointment && appointmentStatus(appointment.status) === 'reserved'
                const appointmentMetadata = appointment as
                  | (CalendarAppointment & AppointmentRuntimeMetadata)
                  | null
                const currentTemplateOption = appointmentMetadata?.scheduleFormTemplateId
                  ? agendaFormOptions.find(
                      (item) => item.id === appointmentMetadata.scheduleFormTemplateId
                    )
                  : undefined
                const pinnedOption = appointmentMetadata?.formTemplateVersionId
                  ? agendaFormOptions.find(
                      (item) => item.latestVersion?.id === appointmentMetadata.formTemplateVersionId
                    ) ||
                    (currentTemplateOption
                      ? { ...currentTemplateOption, latestVersion: null }
                      : undefined)
                  : currentTemplateOption
                const runtime = appointment ? getAppointmentContext(appointment, pinnedOption) : null

                if (!appointment) {
                  return (
                    <li key={slot.isoDateTime}>
                      {shiftHeader}
                      <div
                        className={cn(
                          'group grid grid-cols-[3.75rem_minmax(0,1fr)] items-center gap-2.5 py-0.5 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-3'
                        )}
                      >
                        <time dateTime={slot.isoDateTime} className={cn('text-right text-base tabular-nums', slot.available ? 'font-medium text-slate-700' : 'text-slate-400')}>
                          {slot.label}
                        </time>
                        {slot.available ? (
                          <button
                            type="button"
                            onClick={() => {
                              setInitialSlot(slot.isoDateTime)
                              setQuickModalOpen(true)
                            }}
                            aria-label={`Agendar às ${slot.label}`}
                            className="flex h-9 items-center justify-between rounded-md border border-dashed border-slate-300 px-3 text-left text-sm text-slate-500 transition-colors hover:border-primary-400 hover:bg-primary-50/50 hover:text-primary-800 focus-visible:border-primary-500"
                          >
                            Livre
                            <span className="inline-flex items-center gap-1 font-medium text-primary-700 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" /> Agendar
                            </span>
                          </button>
                        ) : (
                          <div className="h-9 rounded-md bg-slate-50 px-3 text-sm leading-9 text-slate-400">{status.description}</div>
                        )}
                      </div>
                    </li>
                  )
                }

                return (
                  <li key={slot.isoDateTime}>
                  {shiftHeader}
                  <div
                    className="grid grid-cols-[3.75rem_minmax(0,1fr)] items-start gap-2.5 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:gap-3"
                  >
                    <time
                      dateTime={slot.isoDateTime}
                      className="flex items-center justify-end gap-1.5 pt-3 text-right text-base font-semibold tabular-nums text-slate-900"
                    >
                      {slot.label}
                    </time>
                    <article
                      className={cn(
                        'min-w-0 rounded-lg border px-3 py-3 sm:px-4',
                        slot.available
                          ? 'border-dashed shadow-none'
                          : slot.unavailableReason === 'horario_passado' && !appointment
                            ? 'shadow-none'
                            : 'shadow-sm transition-shadow hover:shadow-md',
                        status.cardClass
                      )}
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className={cn('truncate text-base font-semibold', slot.available ? 'text-slate-600 font-medium' : 'text-slate-950')}>
                              {appointment?.patientName || (
                                slot.unavailableReason === 'horario_passado'
                                  ? 'Horário encerrado'
                                  : slot.unavailableReason === 'capacidade_esgotada'
                                    ? 'Capacidade do dia esgotada'
                                    : 'Horário disponível'
                              )}
                            </h3>
                            {!slot.available ? (
                              <span
                                className={cn(
                                  'rounded px-2 py-0.5 text-xs font-medium',
                                  status.badgeClass
                                )}
                              >
                                {status.label}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 truncate text-sm text-slate-500">
                            {appointment?.chiefComplaint || `${slot.shiftLabel} · ${status.description}`}
                          </p>

                          {runtime &&
                          (runtime.formName || runtime.consentLabel || runtime.aiLabel) ? (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {runtime.formName ? (
                                <span className="inline-flex items-center gap-1 rounded bg-primary-50 px-2 py-0.5 text-xs font-medium text-primary-700">
                                  <FileText className="h-3 w-3" aria-hidden="true" />
                                  {runtime.formName}
                                  {runtime.version ? ` · v${runtime.version}` : ''}
                                </span>
                              ) : null}
                              {runtime.consentLabel ? (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium',
                                    runtime.consentPositive
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-amber-50 text-amber-700'
                                  )}
                                >
                                  {runtime.consentPositive ? (
                                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                                  ) : (
                                    <CircleAlert className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  {runtime.consentLabel}
                                </span>
                              ) : null}
                              {runtime.aiLabel ? (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium',
                                    runtime.aiPositive
                                      ? 'bg-cyan-50 text-cyan-700'
                                      : 'bg-slate-100 text-slate-600'
                                  )}
                                >
                                  {runtime.aiPositive ? (
                                    <BrainCircuit className="h-3 w-3" aria-hidden="true" />
                                  ) : (
                                    <BrainCircuit className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  {runtime.aiLabel}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                          {slot.available ? (
                            <Button
                              size="sm"
                              onClick={() => {
                                setInitialSlot(slot.isoDateTime)
                                setQuickModalOpen(true)
                              }}
                            >
                              <CalendarPlus className="h-3.5 w-3.5" />
                              Agendar
                            </Button>
                          ) : appointment ? (
                            <>
                              <Link
                                href={`/consultations/${appointment.id}`}
                                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                                aria-label={`Abrir consulta de ${appointment.patientName}`}
                              >
                                {appointmentStatus(appointment.status) === 'completed' ? (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                ) : (
                                  <ExternalLink className="h-3.5 w-3.5" />
                                )}
                                Abrir
                              </Link>
                              {canManage ? (
                                <AppointmentActionsMenu
                                  appointment={appointment}
                                  templateId={runtime?.templateId}
                                  onOperation={(nextOperation) => openOperation(appointment, nextOperation)}
                                />
                              ) : null}
                            </>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  </div>
                  </li>
                )
              })}
            </ol>
          </div>
        )}

      </section>
      </div>

      <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
        <MiniMonth
          selectedDate={selectedDate}
          today={today}
          appointments={calendarQuery.data?.appointments || []}
          onSelect={setSelectedDate}
        />

        <SectionCard id="month-numbers-title" title="Resumo do mês" icon={BarChart3} tone="violet">
          <dl className="space-y-2 p-3">
            {([
              { label: 'Consultas marcadas', value: calendarQuery.data?.stats.scheduledThisMonthCount, icon: CalendarDays, tone: 'blue' },
              { label: 'Aguardando atendimento', value: calendarQuery.data?.stats.waitingConsultationsCount, icon: Clock3, tone: 'amber' },
              { label: 'Finalizadas', value: calendarQuery.data?.stats.completedConsultationsCount, icon: CheckCircle2, tone: 'green' },
            ] as const).map((row) => (
              <div key={row.label} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                <IconChip icon={row.icon} tone={row.tone} size="sm" />
                <dt className="min-w-0 flex-1 text-sm text-slate-600">{row.label}</dt>
                <dd className="text-xl font-semibold tabular-nums text-slate-950">{row.value ?? '–'}</dd>
              </div>
            ))}
          </dl>
        </SectionCard>
      </aside>
      </div>

      {agendasQuery.isError ? (
        <ErrorState
          message={agendasQuery.error.message}
          onRetry={() => void agendasQuery.refetch()}
        />
      ) : null}
      {calendarQuery.isError ? (
        <ErrorState
          message={calendarQuery.error.message}
          onRetry={() => void calendarQuery.refetch()}
        />
      ) : null}
    </div>
  )
}
