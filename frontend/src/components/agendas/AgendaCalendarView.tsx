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
import { PageHeader } from '@/components/ui/PageHeader'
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
      badgeClass: 'bg-state-warn-soft text-state-warn',
      dotClass: 'border-amber-300 bg-amber-50',
      cardClass: 'border-transparent bg-state-warn-soft/60',
      description: 'Capacidade diária esgotada',
    }
  }

  if (slot.unavailableReason === 'horario_passado' && !slot.appointment) {
    return {
      label: 'Encerrado',
      badgeClass: 'bg-surface-sunken text-ink-muted',
      dotClass: 'border-slate-300 bg-slate-100',
      cardClass: 'border-transparent bg-surface-tint',
      description: 'Horário já encerrado',
    }
  }

  if (slot.available || !slot.appointment) {
    return {
      label: 'Livre',
      badgeClass: 'bg-primary-100 text-primary-700',
      dotClass: 'border-cyan-500 bg-white',
      cardClass: 'border-transparent bg-surface-tint',
      description: 'Disponível para agendamento',
    }
  }

  const status = appointmentStatus(slot.appointment.status)
  if (status === 'in_progress') {
    return {
      label: 'Em consulta',
      badgeClass: 'bg-white text-state-warn',
      dotClass: 'border-amber-500 bg-amber-50',
      cardClass: 'border-transparent bg-state-warn-soft shadow-[inset_3px_0_0_rgb(var(--state-warn))]',
      description: 'Atendimento em andamento',
    }
  }
  if (status === 'completed') {
    return {
      label: 'Finalizada',
      badgeClass: 'bg-white text-state-ok',
      dotClass: 'border-emerald-500 bg-emerald-50',
      cardClass: 'border-transparent bg-state-ok-soft/70',
      description: 'Atendimento encerrado',
    }
  }
  if (status === 'no_show') {
    return {
      label: 'Faltou',
      badgeClass: 'bg-white text-state-danger',
      dotClass: 'border-red-400 bg-red-50',
      cardClass: 'border-transparent bg-state-danger-soft/60',
      description: 'Ausência registrada',
    }
  }
  return {
    label: 'Reservada',
    badgeClass: 'bg-white text-ink-secondary',
    dotClass: 'border-primary-500 bg-primary-50',
    cardClass: 'border-transparent bg-primary-100/70 shadow-[inset_3px_0_0_rgb(47_107_168)]',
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
  const muted = selected ? 'text-sidebar-muted' : 'text-ink-muted'

  let detail: React.ReactNode
  if (loading) detail = 'Carregando...'
  else if (!data?.allowed) detail = 'Fechado'
  else if (!free && past) detail = occupied ? `${occupied} atendido(s)` : 'Encerrado'
  else detail = (
    <>
      {occupied ? (
        <><strong className={selected ? 'text-primary-300' : 'text-primary-600'}>{occupied}</strong> {occupied === 1 ? 'marcada' : 'marcadas'}</>
      ) : (
        <><strong className={selected ? 'text-primary-300' : 'text-primary-600'}>{free}</strong> livres</>
      )}
    </>
  )

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      className={cn(
        'min-w-0 rounded-xl border border-transparent px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2',
        selected
          ? 'bg-sidebar text-white'
          : 'bg-surface-tint hover:bg-surface-sunken',
        !selected && !data?.allowed && !loading && 'border-line bg-transparent text-ink-muted hover:bg-surface-tint'
      )}
      aria-pressed={selected}
      aria-label={`Ver agenda de ${formatDateHeading(date)}`}
    >
      <p className={cn('text-xs font-medium capitalize', muted)}>
        {dateValue.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
        {today ? <span className={cn('ml-1 font-semibold', selected ? 'text-white' : 'text-primary-600')}>· hoje</span> : null}
      </p>
      <p className={cn('text-xl font-bold tabular-nums leading-tight', selected ? 'text-white' : !data?.allowed && !loading ? 'text-ink-muted' : 'text-ink')}>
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
    <section className="rounded-2xl bg-surface p-5" aria-label="Calendário do mês">
      <div className="mb-3 flex items-center justify-between">
        <p className="font-serif text-lg font-semibold text-ink first-letter:uppercase">{formatMonthHeading(month)}</p>
        <div className="flex gap-1">
          <button type="button" onClick={() => goMonth(-1)} className="rounded-lg bg-surface-tint p-1.5 text-ink-secondary hover:bg-surface-sunken" aria-label="Mês anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => goMonth(1)} className="rounded-lg bg-surface-tint p-1.5 text-ink-secondary hover:bg-surface-sunken" aria-label="Próximo mês">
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
                  ? 'bg-sidebar font-semibold text-white'
                  : day.key === today
                    ? 'font-semibold text-primary-600 ring-1 ring-inset ring-primary-300 hover:bg-primary-50'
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
    <div className="mx-auto flex min-h-0 w-full max-w-[1480px] flex-col gap-7 px-4 py-6 lg:px-8 lg:py-8">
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

      <PageHeader
        eyebrow={(
          <>
            {selectedAgenda?.specialty || 'Agenda'}
            {selectedAgenda && selectedAgenda.status !== 'ativa' ? <span className="ml-2 font-semibold text-amber-300">Inativa</span> : null}
          </>
        )}
        title={<span id="agenda-title">{selectedAgenda?.title || 'Agenda'}</span>}
        description={(
          <>
            Prontuário usado: <span className="font-semibold text-white">{formContext.name}</span>
            <span className="hidden sm:inline"> · {formContext.detail}</span>
          </>
        )}
        actions={(
          <>
          {(agendasQuery.data?.agendas.length || 0) > 1 ? (
            <>
              <label htmlFor="agenda-select" className="sr-only">Trocar de agenda</label>
              <select
                id="agenda-select"
                value={agendaId}
                onChange={(event) => router.push(`/agendas/${event.target.value}`)}
                className="form-input h-10 w-auto max-w-[16rem] border-transparent bg-sidebar-raised py-2 text-white hover:bg-[#2A4466]"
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
          </>
        )}
      />

      <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
      <section className="rounded-2xl bg-surface" aria-label="Navegação por período">
        <div className="flex flex-col gap-3 px-5 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-serif text-[19px] font-semibold text-ink">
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
        <div className="scrollbar-hide overflow-x-auto px-5 pb-5 pt-3.5">
          <div className="grid min-w-[640px] grid-cols-7 gap-2">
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

      <section className="flex flex-col overflow-hidden rounded-2xl bg-surface" aria-labelledby="day-timeline-title">
        <div className="flex flex-col gap-3 px-5 pb-2 pt-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 id="day-timeline-title" className="font-serif text-xl font-semibold text-ink first-letter:uppercase">{formatDateHeading(selectedDate)}</h2>
            <p className="mt-0.5 text-sm text-ink-muted">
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
            className="scrollbar-hide flex w-fit max-w-full overflow-x-auto rounded-[10px] bg-surface-tint p-[3px]"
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
                  'whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] font-medium',
                  filter === item.id
                    ? 'bg-white font-semibold text-ink'
                    : 'text-ink-muted hover:text-ink'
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
                    <p className="pb-1.5 pt-4 text-xs font-semibold text-ink-muted first:pt-0">{slot.shiftLabel}</p>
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
                        <time dateTime={slot.isoDateTime} className={cn('text-right text-sm tabular-nums', slot.available ? 'font-semibold text-ink' : 'text-ink-muted')}>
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
                            className="flex h-10 items-center justify-between rounded-[10px] bg-surface-subtle px-3.5 text-left text-[13px] text-ink-muted transition-colors hover:bg-primary-50 hover:text-primary-700"
                          >
                            Livre
                            <span className="inline-flex items-center gap-1 font-semibold text-primary-600 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                              <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" /> Agendar
                            </span>
                          </button>
                        ) : (
                          <div className="h-10 rounded-[10px] bg-surface-subtle px-3.5 text-[13px] leading-10 text-ink-muted">{status.description}</div>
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
                      className="flex items-center justify-end gap-1.5 pt-3.5 text-right text-sm font-semibold tabular-nums text-ink"
                    >
                      {slot.label}
                    </time>
                    <article
                      className={cn(
                        'min-w-0 rounded-xl border px-3.5 py-3 sm:px-4',
                        status.cardClass
                      )}
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className={cn('truncate text-[15px] font-semibold', slot.available ? 'font-medium text-ink-secondary' : 'text-ink')}>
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
                                  'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                                  status.badgeClass
                                )}
                              >
                                {status.label}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 truncate text-[13px] text-ink-muted">
                            {appointment?.chiefComplaint || `${slot.shiftLabel} · ${status.description}`}
                          </p>

                          {runtime &&
                          (runtime.formName || runtime.consentLabel || runtime.aiLabel) ? (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {runtime.formName ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-primary-700">
                                  <FileText className="h-3 w-3" aria-hidden="true" />
                                  {runtime.formName}
                                  {runtime.version ? ` · v${runtime.version}` : ''}
                                </span>
                              ) : null}
                              {runtime.consentLabel ? (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
                                    runtime.consentPositive
                                      ? 'bg-state-ok-soft text-state-ok'
                                      : 'bg-state-warn-soft text-state-warn'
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
                                    'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
                                    runtime.aiPositive
                                      ? 'bg-primary-50 text-primary-700'
                                      : 'bg-white text-ink-muted'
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
                                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-white px-3.5 text-sm font-semibold text-ink hover:bg-surface-tint"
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

      <aside className="space-y-6 xl:sticky xl:top-[84px] xl:self-start">
        <MiniMonth
          selectedDate={selectedDate}
          today={today}
          appointments={calendarQuery.data?.appointments || []}
          onSelect={setSelectedDate}
        />

        <section aria-labelledby="month-numbers-title">
          <h2 id="month-numbers-title" className="section-label">Resumo do mês</h2>
          <dl className="divide-y divide-line rounded-2xl bg-surface">
            {([
              { label: 'Consultas marcadas', value: calendarQuery.data?.stats.scheduledThisMonthCount },
              { label: 'Aguardando atendimento', value: calendarQuery.data?.stats.waitingConsultationsCount },
              { label: 'Finalizadas', value: calendarQuery.data?.stats.completedConsultationsCount },
            ] as const).map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <dt className="text-sm text-ink-muted">{row.label}</dt>
                <dd className="text-lg font-bold tabular-nums text-ink">{row.value ?? '–'}</dd>
              </div>
            ))}
          </dl>
        </section>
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
