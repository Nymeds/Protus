'use client'

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarPlus, Search, UserRound, X } from 'lucide-react'
import { api } from '@/services/api'
import { formatPhone } from '@/lib/masks'
import { LIMITS, personNameError } from '@/lib/validation'
import { isSelectedScheduleSlotAvailable } from '@/services/schedule-slots'
import { Consultation, Patient } from '@/types'
import { formatDateHeading, formatDateTimeLabel } from '../dashboard/calendar-utils'
import { cn } from '../shared/utils'

interface Props {
  agendaId: string
  open: boolean
  date: string | null
  initialSlot?: string | null
  onClose: () => void
  onBooked?: (consultation: Consultation) => void
}

export function AgendaQuickScheduleModal({
  agendaId,
  open,
  date,
  initialSlot,
  onClose,
  onBooked,
}: Props) {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)
  const [selectedSlot, setSelectedSlot] = useState<string>('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const onCloseRef = useRef(onClose)
  const bookingPendingRef = useRef(false)
  const deferredSearch = useDeferredValue(search.trim())

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return
    setSearch('')
    setSelectedPatient(null)
    setSelectedSlot(initialSlot || '')
  }, [date, initialSlot, open])

  const patientsQuery = useQuery({
    queryKey: ['patients', 'helper', deferredSearch],
    queryFn: () => api.patients.list(deferredSearch || undefined),
    enabled: open,
  })

  const slotsQuery = useQuery({
    queryKey: ['agenda-slots', agendaId, date],
    queryFn: () => api.schedule.agendaSlots(agendaId, date || ''),
    enabled: open && Boolean(date),
  })

  const booking = useMutation({
    mutationFn: () =>
      api.schedule.quickBook(agendaId, {
        patientId: selectedPatient?.id || undefined,
        patientName: selectedPatient ? undefined : search.trim(),
        scheduledAt: selectedSlot,
      }),
    onSuccess: async (consultation) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['schedule-dashboard'] }),
        qc.invalidateQueries({ queryKey: ['agenda-calendar', agendaId] }),
        qc.invalidateQueries({ queryKey: ['agenda-slots', agendaId, date] }),
        qc.invalidateQueries({ queryKey: ['patients'] }),
      ])
      onBooked?.(consultation)
      onClose()
    },
    onError: () => {
      setSelectedSlot('')
      void slotsQuery.refetch()
    },
  })

  useEffect(() => {
    bookingPendingRef.current = booking.isPending
  }, [booking.isPending])

  useEffect(() => {
    if (
      selectedSlot &&
      slotsQuery.data &&
      !isSelectedScheduleSlotAvailable(slotsQuery.data.slots, selectedSlot)
    ) {
      setSelectedSlot('')
    }
  }, [selectedSlot, slotsQuery.data])

  useEffect(() => {
    if (!open) return

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const animationFrame = window.requestAnimationFrame(() => searchInputRef.current?.focus())
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || bookingPendingRef.current) return
      event.preventDefault()
      onCloseRef.current()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.cancelAnimationFrame(animationFrame)
      document.removeEventListener('keydown', handleKeyDown)
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [open])

  const quickNameError = search.trim().length >= 2
    ? personNameError(search, 'O nome do paciente')
    : null

  const canSubmit =
    isSelectedScheduleSlotAvailable(slotsQuery.data?.slots, selectedSlot) &&
    Boolean(selectedPatient || (search.trim().length >= 2 && !quickNameError)) &&
    slotsQuery.data?.allowed

  const helperLabel = useMemo(() => {
    if (selectedPatient) return `${selectedPatient.name} selecionado`
    if (quickNameError) return quickNameError
    if (search.trim().length >= 2) return `Cadastro rápido: ${search.trim()}`
    return 'Escolha ou digite um paciente'
  }, [quickNameError, search, selectedPatient])

  if (!open || !date) return null

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="agenda-quick-schedule-title"
        className="card w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4">
          <div>
            <p className="mb-0.5 text-sm text-slate-500">Agendamento rápido</p>
            <h3 id="agenda-quick-schedule-title" className="text-lg font-semibold text-slate-900 capitalize">
              {formatDateHeading(date)}
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              Selecione pelo nome e reserve um horário sem abrir o cadastro completo.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-secondary p-2" aria-label="Fechar agendamento rápido">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid lg:grid-cols-[1.05fr_1.2fr] gap-0 overflow-y-auto">
          <section className="p-6 border-b lg:border-b-0 lg:border-r border-slate-100">
            <label className="form-label">Paciente</label>
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 mb-4">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                ref={searchInputRef}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setSelectedPatient(null)
                }}
                maxLength={LIMITS.personName.max}
                placeholder="Buscar paciente por nome"
                className="flex-1 text-sm bg-transparent outline-none text-slate-800 placeholder-slate-400"
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 mb-4">
              <p className="text-sm text-slate-500 mb-1">Seleção atual</p>
              <p className="text-sm font-medium text-slate-800">{helperLabel}</p>
              {!selectedPatient && search.trim().length >= 2 && (
                <p className="text-xs text-slate-500 mt-1">
                  Se o paciente não existir, o sistema cria um cadastro rápido com esse nome.
                </p>
              )}
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {patientsQuery.isLoading ? (
                <div className="text-sm text-slate-400 py-6 text-center">Buscando pacientes...</div>
              ) : patientsQuery.data?.length ? (
                patientsQuery.data.map((patient) => {
                  const active = selectedPatient?.id === patient.id
                  return (
                    <button
                      key={patient.id}
                      type="button"
                      onClick={() => {
                        setSelectedPatient(patient)
                        setSearch(patient.name)
                      }}
                      className={cn(
                        'w-full text-left rounded-lg border px-4 py-3 transition-colors',
                        active
                          ? 'border-primary-500 bg-primary-50'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-slate-800">{patient.name}</p>
                          <p className="text-xs text-slate-500">
                            {formatPhone(patient.phone) ||
                              patient.email ||
                              (patient.quickCreated
                                ? 'Cadastro rápido'
                                : 'Sem contato informado')}
                          </p>
                        </div>
                        <UserRound
                          className={cn('w-4 h-4', active ? 'text-primary-600' : 'text-slate-300')}
                        />
                      </div>
                    </button>
                  )
                })
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center">
                  <p className="text-sm text-slate-500">Nenhum paciente encontrado com esse nome.</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Você ainda pode fazer o cadastro rápido ao confirmar.
                  </p>
                </div>
              )}
            </div>
          </section>

          <section className="p-6">
            {!slotsQuery.data ? (
              <div className="text-sm text-slate-400 py-10 text-center">Carregando horários...</div>
            ) : !slotsQuery.data.allowed ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-5 py-6">
                <p className="text-sm font-semibold text-amber-800">Dia indisponível para atendimento</p>
                <p className="text-sm text-amber-700 mt-2">{slotsQuery.data.reason}</p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3 mb-5">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3">
                    <p className="text-sm text-slate-500">Capacidade do dia</p>
                    <p className="text-sm font-medium text-slate-800 mt-1">
                      {slotsQuery.data.occupiedCount} / {slotsQuery.data.maxAppointmentsPerDay} horário(s) ocupado(s)
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3">
                    <p className="text-sm text-slate-500">Turnos ativos</p>
                    <p className="text-sm font-medium text-slate-800 mt-1">
                      {slotsQuery.data.enabledShiftCount} turno(s) configurado(s)
                    </p>
                  </div>
                </div>

                <div className="space-y-5">
                  {Array.from(new Set(slotsQuery.data.slots.map((slot) => slot.shiftLabel))).map((shiftLabel) => (
                    <div key={shiftLabel}>
                      <p className="text-sm font-semibold text-slate-800 mb-3">{shiftLabel}</p>
                      <div className="flex flex-wrap gap-2">
                        {slotsQuery.data.slots
                          .filter((slot) => slot.shiftLabel === shiftLabel)
                          .map((slot) => {
                            const isPast = slot.unavailableReason === 'horario_passado'
                            const isAtCapacity = slot.unavailableReason === 'capacidade_esgotada'
                            const unavailableLabel = isPast
                              ? 'Horário já encerrado'
                              : isAtCapacity
                                ? 'Capacidade do dia esgotada'
                                : !slot.available
                                  ? 'Horário indisponível'
                                  : undefined
                            return (
                              <button
                                key={slot.localDateTime}
                                type="button"
                                disabled={!slot.available}
                                title={unavailableLabel}
                                aria-label={`${slot.label}${unavailableLabel ? `, ${unavailableLabel.toLowerCase()}` : ''}`}
                                onClick={() => {
                                  booking.reset()
                                  setSelectedSlot(slot.isoDateTime)
                                }}
                                className={cn(
                                  'px-3 py-2 rounded-lg border text-sm transition-colors',
                                  !slot.available
                                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                                    : selectedSlot === slot.isoDateTime
                                      ? 'bg-primary-600 text-white border-primary-600'
                                      : 'bg-white border-slate-200 hover:border-primary-400 text-slate-700'
                                )}
                              >
                                {slot.label}
                                {isAtCapacity ? <span className="ml-1 text-[10px]">Sem vaga</span> : null}
                              </button>
                            )
                          })}
                      </div>
                    </div>
                  ))}
                </div>

                {slotsQuery.data.appointments.length > 0 && (
                  <div className="mt-6 pt-5 border-t border-slate-100">
                    <p className="text-sm font-semibold text-slate-800 mb-3">Ja agendados neste dia</p>
                    <div className="space-y-2">
                      {slotsQuery.data.appointments.map((appointment) => (
                        <Link
                          key={appointment.id}
                          href={`/consultations/${appointment.id}`}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3 hover:border-primary-300 hover:bg-primary-50/40 transition-colors"
                        >
                          <div>
                            <p className="text-sm font-medium text-slate-800">{appointment.patientName}</p>
                            <p className="text-xs text-slate-500">
                              {appointment.scheduleTitle
                                ? `${appointment.scheduleTitle} - ${appointment.chiefComplaint || 'Consulta agendada'}`
                                : appointment.chiefComplaint || 'Consulta agendada'}
                            </p>
                          </div>
                          <span className="text-xs text-slate-500">
                            {formatDateTimeLabel(appointment.scheduledAt)}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3">
          <div className="text-sm text-slate-500">
            {selectedSlot
              ? `Horário selecionado: ${formatDateTimeLabel(selectedSlot)}`
              : 'Escolha um horário para continuar.'}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="btn-secondary">
              Cancelar
            </button>
            <button
              onClick={() => booking.mutate()}
              disabled={!canSubmit || booking.isPending}
              className="btn-primary"
            >
              <CalendarPlus className="w-4 h-4" />
              {booking.isPending ? 'Agendando...' : 'Confirmar agendamento'}
            </button>
          </div>
        </div>

        {booking.isError && (
          <div className="px-6 pb-5 text-sm text-red-500">{booking.error.message}</div>
        )}
      </div>
    </div>
  )
}
