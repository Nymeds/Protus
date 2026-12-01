import { FastifyReply, FastifyRequest } from 'fastify'
import { Prisma } from '@prisma/client'
import { getPrisma } from '../../lib/prisma'
import {
  CONSULTATION_STATUS,
  formatLocalDate,
  formatLocalDateTime,
  fromPrismaScheduleSettings,
  generateSlotsForDate,
  getDateAvailability,
  getEnabledShiftCount,
  getMaxAppointmentsPerDay,
  getScheduleSlotUnavailableReason,
  isScheduleSlotInPast,
  normalizeConsultationStatus,
  normalizeScheduleSettings,
  normalizeScheduleStatus,
  toPrismaScheduleSettings,
} from '../../lib/schedule'
import {
  ensureSpecialtyProfile,
  resolvePublishedVersionForSchedule,
  resolveScheduleTemplate,
  ScheduleFormConfigurationError,
} from '../../services/form-templates.service'
import {
  agendaTextSchema,
  LIMITS,
  parseInput,
  personNameSchema,
  reasonSchema,
} from '../../lib/validation'

interface ScheduleSettingsBody {
  title?: string
  specialty?: string
  specialtyCode?: string | null
  formTemplateId?: string | null
  status?: string
  activeWeekDays?: number[]
  workOnHolidays?: boolean
  appointmentDurationMinutes?: number
  shifts?: Array<{
    id?: string
    label?: string
    enabled?: boolean
    start?: string
    end?: string
    slots?: number
  }>
}

const appointmentInclude = Prisma.validator<Prisma.ConsultationInclude>()({
  patient: { select: { name: true } },
  schedule: {
    select: {
      id: true,
      title: true,
      specialty: true,
      specialtyCode: true,
      formTemplateId: true,
    },
  },
  formTemplateVersion: {
    select: {
      id: true,
      version: true,
      template: { select: { id: true, name: true, status: true } },
    },
  },
  consents: { orderBy: { recordedAt: 'desc' } },
  participants: { select: { id: true, role: true, active: true, authorized: true } },
  aiState: { select: { processingThroughSequence: true } },
})

type AppointmentRecord = Prisma.ConsultationGetPayload<{ include: typeof appointmentInclude }>
type ScheduleQueryClient = Pick<Prisma.TransactionClient, 'consultation'>

interface AgendaParams {
  agendaId: string
}

interface CalendarQuery {
  month?: string
}

interface SlotsQuery {
  date?: string
}

interface QuickBookBody {
  patientId?: string
  patientName?: string
  scheduledAt?: string
}

interface AppointmentOperationBody {
  operation?: 'reschedule' | 'cancel' | 'no_show'
  scheduledAt?: string
  reason?: string
}

interface ScheduleRecord {
  id: string
  userId: string
  title: string
  specialty: string
  specialtyCode: string | null
  formTemplateId: string | null
  status: string
  activeWeekDaysJson: string
  workOnHolidays: boolean
  appointmentDurationMinutes: number
  shiftsJson: string
  createdAt: Date
  updatedAt: Date
}

function createHttpError(message: string, status: number) {
  return Object.assign(new Error(message), { status })
}

function getErrorStatus(error: unknown, fallback: number) {
  if (typeof error === 'object' && error && 'status' in error) {
    const status = Number((error as { status?: unknown }).status)
    if (Number.isInteger(status)) return status
  }
  return fallback
}

function parseMonth(month?: string) {
  const now = new Date()
  const fallback = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const value = month?.trim() || fallback

  if (!/^\d{4}-\d{2}$/.test(value)) {
    throw new Error('Mês inválido. Use o formato AAAA-MM')
  }

  const [year, monthValue] = value.split('-').map(Number)
  const start = new Date(year, monthValue - 1, 1, 0, 0, 0, 0)
  const end = new Date(year, monthValue, 0, 23, 59, 59, 999)
  return { value, start, end }
}

function parseDate(value?: string): { input: string; date: Date } {
  const input = value?.trim() || ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) {
    throw new Error('Data inválida. Use o formato AAAA-MM-DD')
  }

  const date = new Date(`${input}T00:00:00`)
  if (Number.isNaN(date.getTime())) {
    throw new Error('Data inválida')
  }

  return { input, date }
}

function serializeAgenda(record: ScheduleRecord) {
  const settings = fromPrismaScheduleSettings(record)
  return {
    id: record.id,
    title: record.title,
    specialty: record.specialty,
    specialtyCode: record.specialtyCode,
    formTemplateId: record.formTemplateId,
    status: normalizeScheduleStatus(record.status),
    activeWeekDays: settings.activeWeekDays,
    workOnHolidays: settings.workOnHolidays,
    appointmentDurationMinutes: settings.appointmentDurationMinutes,
    shifts: settings.shifts,
    enabledShiftCount: getEnabledShiftCount(settings),
    maxAppointmentsPerDay: getMaxAppointmentsPerDay(settings),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

function serializeAppointment(consultation: AppointmentRecord) {
  const latestConsent = (type: string, participantId?: string) => consultation.consents.find(
    (consent) => consent.type === type &&
      (participantId === undefined || consent.participantId === participantId)
  )
  const activeClinicalParticipants = consultation.participants.filter(
    (participant) => participant.active && participant.role !== 'profissional'
  )
  const consentReady = (
    latestConsent('gravacao_audio')?.granted === true &&
    latestConsent('transcricao_ia')?.granted === true &&
    activeClinicalParticipants.every((participant) =>
      participant.authorized && latestConsent('participacao', participant.id)?.granted === true
    )
  )
  const aiReady = consentReady &&
    Boolean(consultation.formTemplateVersionId) &&
    consultation.aiState?.processingThroughSequence == null
  return {
    id: consultation.id,
    patientId: consultation.patientId,
    patientName: consultation.patient.name,
    scheduledAt: consultation.scheduledAt?.toISOString() || null,
    localDateTime: consultation.scheduledAt
      ? formatLocalDateTime(new Date(consultation.scheduledAt))
      : null,
    status: normalizeConsultationStatus(consultation.status),
    chiefComplaint: consultation.chiefComplaint,
    formMode: consultation.formMode,
    specialtyCode: consultation.specialtyCode,
    formTemplateVersionId: consultation.formTemplateVersionId,
    formTemplateName: consultation.formTemplateVersion?.template.name || null,
    formVersion: consultation.formTemplateVersion?.version || null,
    formTemplateVersion: consultation.formTemplateVersion,
    consentStatus: consentReady ? 'confirmado' : 'pendente',
    consentReady,
    aiReadiness: aiReady ? 'pronta' : 'preparacao_pendente',
    aiReady,
    scheduleId: consultation.schedule?.id || null,
    scheduleTitle: consultation.schedule?.title || null,
    scheduleSpecialty: consultation.schedule?.specialty || null,
    scheduleSpecialtyCode: consultation.schedule?.specialtyCode || null,
    scheduleFormTemplateId: consultation.schedule?.formTemplateId || null,
  }
}

async function findOwnedAgenda(agendaId: string, userId: string) {
  return getPrisma().schedule.findFirst({
    where: { id: agendaId, userId },
  })
}

async function listDayAppointments(
  userId: string,
  dateString: string,
  database: ScheduleQueryClient = getPrisma()
) {
  const dayStart = new Date(`${dateString}T00:00:00`)
  const dayEnd = new Date(`${dateString}T23:59:59.999`)
  return database.consultation.findMany({
    where: {
      userId,
      scheduledAt: { gte: dayStart, lte: dayEnd },
    },
    include: appointmentInclude,
    orderBy: { scheduledAt: 'asc' },
  })
}

async function validateAgendaSlot(
  userId: string,
  agenda: ScheduleRecord,
  requestedAt: Date,
  excludeConsultationId?: string,
  database: ScheduleQueryClient = getPrisma()
) {
  if (isScheduleSlotInPast(requestedAt)) {
    throw createHttpError('Não é possível agendar consultas no passado', 400)
  }

  const settings = fromPrismaScheduleSettings(agenda)
  const dateString = formatLocalDate(requestedAt)
  const availability = getDateAvailability(new Date(`${dateString}T00:00:00`), settings, {
    scheduleStatus: agenda.status,
  })

  if (!availability.allowed) {
    throw createHttpError(availability.reason || 'Dia indisponível na agenda', 400)
  }

  const dayAppointments = await listDayAppointments(userId, dateString, database)
  const blockingAppointments = dayAppointments.filter(
    (appointment) =>
      appointment.id !== excludeConsultationId &&
      normalizeConsultationStatus(appointment.status) !== CONSULTATION_STATUS.CANCELED
  )
  if (blockingAppointments.length >= getMaxAppointmentsPerDay(settings)) {
    throw createHttpError('Não há mais vagas disponíveis para este dia', 409)
  }

  const requestedLocalDateTime = formatLocalDateTime(requestedAt)
  const generatedSlots = generateSlotsForDate(dateString, settings)
  if (!generatedSlots.some((slot) => slot.localDateTime === requestedLocalDateTime)) {
    throw createHttpError('O horário informado não pertence a um turno ativo da agenda', 400)
  }

  if (
    blockingAppointments.some(
      (appointment) =>
        appointment.scheduledAt &&
        formatLocalDateTime(new Date(appointment.scheduledAt)) === requestedLocalDateTime
    )
  ) {
    throw createHttpError('Este horário já está ocupado por outra consulta deste profissional', 409)
  }

  return { settings, dayAppointments: blockingAppointments }
}

function parseAgendaPayload(body: ScheduleSettingsBody, existing?: ScheduleRecord) {
  const { title, specialty } = parseInput(agendaTextSchema, {
    title: body.title ?? '',
    specialty: body.specialty ?? '',
  })

  if (body.activeWeekDays !== undefined && (
    !Array.isArray(body.activeWeekDays) ||
    body.activeWeekDays.length > 7 ||
    body.activeWeekDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  )) {
    throw createHttpError('Dias da semana inválidos', 400)
  }
  if (body.workOnHolidays !== undefined && typeof body.workOnHolidays !== 'boolean') {
    throw createHttpError('Indique se a agenda atende em feriados com verdadeiro ou falso', 400)
  }
  if (body.appointmentDurationMinutes !== undefined) {
    const duration = Number(body.appointmentDurationMinutes)
    if (!Number.isInteger(duration) || duration < 10 || duration > 180) {
      throw createHttpError('A duração da consulta deve ser um número inteiro entre 10 e 180 minutos', 400)
    }
  }
  if (body.shifts !== undefined) {
    if (!Array.isArray(body.shifts) || body.shifts.length > LIMITS.shiftsPerAgenda.max) {
      throw createHttpError(`Informe no máximo ${LIMITS.shiftsPerAgenda.max} turnos`, 400)
    }
    for (const shift of body.shifts) {
      const label = typeof shift?.label === 'string' ? shift.label.trim() : ''
      if (label.length > LIMITS.shiftLabel.max) {
        throw createHttpError(`O nome do turno deve ter no máximo ${LIMITS.shiftLabel.max} caracteres`, 400)
      }
      if (shift?.id !== undefined && (typeof shift.id !== 'string' || shift.id.length > 40)) {
        throw createHttpError('Identificador de turno inválido', 400)
      }
      const slots = Number(shift?.slots ?? 0)
      if (!Number.isInteger(slots) || slots < 0 || slots > 24) {
        throw createHttpError('As vagas por turno devem ser um número inteiro entre 0 e 24', 400)
      }
      for (const time of [shift?.start, shift?.end]) {
        if (time !== undefined && (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
          throw createHttpError('Horário de turno inválido. Use HH:MM', 400)
        }
      }
    }
  }
  if (body.specialtyCode != null && (typeof body.specialtyCode !== 'string' || body.specialtyCode.length > 80)) {
    throw createHttpError('Código de especialidade inválido', 400)
  }
  if (body.formTemplateId != null && (typeof body.formTemplateId !== 'string' || body.formTemplateId.length > 64)) {
    throw createHttpError('Formulário inválido', 400)
  }

  const settings = normalizeScheduleSettings({
    activeWeekDays: body.activeWeekDays,
    workOnHolidays: body.workOnHolidays,
    appointmentDurationMinutes: body.appointmentDurationMinutes,
    shifts: body.shifts?.map((shift) => ({
      id: shift.id || '',
      label: shift.label || '',
      enabled: Boolean(shift.enabled),
      start: shift.start || '',
      end: shift.end || '',
      slots: Number(shift.slots) || 0,
    })),
  })

  const specialtyCode =
    body.specialtyCode === undefined
      ? existing?.specialtyCode || null
      : body.specialtyCode?.trim().toLowerCase() || null
  if (!specialtyCode) throw createHttpError('Informe o código da especialidade da agenda', 400)
  const specialtyChanged =
    body.specialtyCode !== undefined && specialtyCode !== (existing?.specialtyCode || null)

  return {
    title,
    specialty,
    specialtyCode,
    formTemplateId:
      body.formTemplateId === undefined
        ? specialtyChanged ? null : existing?.formTemplateId || null
        : body.formTemplateId?.trim() || null,
    status: normalizeScheduleStatus(body.status),
    settings,
  }
}

export async function listSchedules(req: FastifyRequest, reply: FastifyReply) {
  const agendas = await getPrisma().schedule.findMany({
    where: { userId: req.authUser!.id },
    orderBy: [{ status: 'asc' }, { title: 'asc' }],
  })

  return reply.send({
    agendas: agendas.map((agenda) => serializeAgenda(agenda)),
  })
}

export async function createSchedule(
  req: FastifyRequest<{ Body: ScheduleSettingsBody }>,
  reply: FastifyReply
) {
  try {
    const payload = parseAgendaPayload(req.body || {})
    await ensureSpecialtyProfile(payload.specialtyCode, payload.specialty)
    const selectedTemplate = await resolveScheduleTemplate({
      userId: req.authUser!.id,
      specialtyCode: payload.specialtyCode,
      formTemplateId: payload.formTemplateId,
    })
    const agenda = await getPrisma().schedule.create({
      data: {
        userId: req.authUser!.id,
        title: payload.title,
        specialty: payload.specialty,
        specialtyCode: payload.specialtyCode,
        formTemplateId: selectedTemplate?.id || null,
        status: payload.status,
        ...toPrismaScheduleSettings(payload.settings),
      },
    })

    return reply.status(201).send({ agenda: serializeAgenda(agenda) })
  } catch (error) {
    return reply.status(getErrorStatus(error, 400)).send({
      error: error instanceof Error ? error.message : 'Não foi possível criar a agenda',
    })
  }
}

export async function getSchedule(
  req: FastifyRequest<{ Params: AgendaParams }>,
  reply: FastifyReply
) {
  const agenda = await findOwnedAgenda(req.params.agendaId, req.authUser!.id)
  if (!agenda) return reply.status(404).send({ error: 'Agenda não encontrada' })
  return reply.send({ agenda: serializeAgenda(agenda) })
}

export async function updateSchedule(
  req: FastifyRequest<{ Params: AgendaParams; Body: ScheduleSettingsBody }>,
  reply: FastifyReply
) {
  try {
    const existing = await findOwnedAgenda(req.params.agendaId, req.authUser!.id)
    if (!existing) return reply.status(404).send({ error: 'Agenda não encontrada' })

    const payload = parseAgendaPayload(req.body || {}, existing)
    await ensureSpecialtyProfile(payload.specialtyCode, payload.specialty)
    const selectedTemplate = await resolveScheduleTemplate({
      userId: req.authUser!.id,
      specialtyCode: payload.specialtyCode,
      formTemplateId: payload.formTemplateId,
    })
    const agenda = await getPrisma().schedule.update({
      where: { id: existing.id },
      data: {
        title: payload.title,
        specialty: payload.specialty,
        specialtyCode: payload.specialtyCode,
        formTemplateId: selectedTemplate?.id || null,
        status: payload.status,
        ...toPrismaScheduleSettings(payload.settings),
      },
    })

    return reply.send({ agenda: serializeAgenda(agenda) })
  } catch (error) {
    return reply.status(getErrorStatus(error, 400)).send({
      error: error instanceof Error ? error.message : 'Não foi possível atualizar a agenda',
    })
  }
}

export async function getDashboard(
  req: FastifyRequest<{ Querystring: CalendarQuery }>,
  reply: FastifyReply
) {
  try {
    const { value, start, end } = parseMonth(req.query?.month)
    const userId = req.authUser!.id
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const todayEnd = new Date()
    todayEnd.setHours(23, 59, 59, 999)

    const [
      agendas,
      monthAppointments,
      futureAppointments,
      patientsCount,
      consultationsCount,
      waitingConsultationsCount,
      inProgressConsultationsCount,
      completedConsultationsCount,
      todayAppointmentsCount,
    ] = await Promise.all([
      getPrisma().schedule.findMany({
        where: { userId },
        orderBy: [{ status: 'asc' }, { title: 'asc' }],
      }),
      getPrisma().consultation.findMany({
        where: {
          userId,
          scheduleId: { not: null },
          scheduledAt: { gte: start, lte: end },
        },
        include: appointmentInclude,
        orderBy: { scheduledAt: 'asc' },
      }),
      getPrisma().consultation.findMany({
        where: {
          userId,
          scheduleId: { not: null },
          scheduledAt: { gte: new Date() },
        },
        include: appointmentInclude,
        orderBy: { scheduledAt: 'asc' },
      }),
      getPrisma().patient.count({ where: { userId } }),
      getPrisma().consultation.count({ where: { userId } }),
      getPrisma().consultation.count({
        where: { userId, status: { in: [CONSULTATION_STATUS.WAITING, 'scheduled'] } },
      }),
      getPrisma().consultation.count({
        where: { userId, status: { in: [CONSULTATION_STATUS.IN_PROGRESS, 'active'] } },
      }),
      getPrisma().consultation.count({
        where: { userId, status: { in: [CONSULTATION_STATUS.FINISHED, 'completed'] } },
      }),
      getPrisma().consultation.count({
        where: {
          userId,
          scheduledAt: { gte: todayStart, lte: todayEnd },
        },
      }),
    ])

    const monthAppointmentsByAgenda = new Map<string, typeof monthAppointments>()
    for (const appointment of monthAppointments) {
      const scheduleId = appointment.schedule?.id
      if (!scheduleId) continue
      const current = monthAppointmentsByAgenda.get(scheduleId) || []
      current.push(appointment)
      monthAppointmentsByAgenda.set(scheduleId, current)
    }

    const nextAppointmentByAgenda = new Map<string, (typeof futureAppointments)[number]>()
    for (const appointment of futureAppointments) {
      const scheduleId = appointment.schedule?.id
      if (!scheduleId || nextAppointmentByAgenda.has(scheduleId)) continue
      nextAppointmentByAgenda.set(scheduleId, appointment)
    }

    return reply.send({
      month: value,
      agendas: agendas.map((agenda) => {
        const agendaAppointments = monthAppointmentsByAgenda.get(agenda.id) || []
        const todayCount = agendaAppointments.filter((appointment) => {
          return (
            appointment.scheduledAt &&
            formatLocalDate(new Date(appointment.scheduledAt)) === formatLocalDate(new Date())
          )
        }).length

        return {
          ...serializeAgenda(agenda),
          appointmentsThisMonthCount: agendaAppointments.length,
          todayAppointmentsCount: todayCount,
          nextAppointment: nextAppointmentByAgenda.has(agenda.id)
            ? serializeAppointment(nextAppointmentByAgenda.get(agenda.id)!)
            : null,
        }
      }),
      stats: {
        patientsCount,
        consultationsCount,
        waitingConsultationsCount,
        inProgressConsultationsCount,
        completedConsultationsCount,
        todayAppointmentsCount,
      },
    })
  } catch (error) {
    return reply.status(400).send({
      error: error instanceof Error ? error.message : 'Não foi possível carregar o dashboard',
    })
  }
}

export async function getCalendar(
  req: FastifyRequest<{ Params: AgendaParams; Querystring: CalendarQuery }>,
  reply: FastifyReply
) {
  try {
    const agenda = await findOwnedAgenda(req.params.agendaId, req.authUser!.id)
    if (!agenda) return reply.status(404).send({ error: 'Agenda não encontrada' })

    const { value, start, end } = parseMonth(req.query?.month)
    const appointments = await getPrisma().consultation.findMany({
      where: {
        userId: req.authUser!.id,
        scheduleId: agenda.id,
        scheduledAt: { gte: start, lte: end },
      },
      include: appointmentInclude,
      orderBy: { scheduledAt: 'asc' },
    })

    const waitingConsultationsCount = appointments.filter(
      (appointment) => normalizeConsultationStatus(appointment.status) === CONSULTATION_STATUS.WAITING
    ).length
    const completedConsultationsCount = appointments.filter(
      (appointment) =>
        normalizeConsultationStatus(appointment.status) === CONSULTATION_STATUS.FINISHED
    ).length
    const todayKey = formatLocalDate(new Date())
    const todayAppointmentsCount = appointments.filter((appointment) => {
      return (
        appointment.scheduledAt &&
        formatLocalDate(new Date(appointment.scheduledAt)) === todayKey
      )
    }).length

    return reply.send({
      month: value,
      agenda: serializeAgenda(agenda),
      appointments: appointments.map(serializeAppointment),
      stats: {
        scheduledThisMonthCount: appointments.length,
        waitingConsultationsCount,
        completedConsultationsCount,
        todayAppointmentsCount,
      },
    })
  } catch (error) {
    return reply.status(400).send({
      error: error instanceof Error ? error.message : 'Não foi possível carregar o calendário',
    })
  }
}

export async function getAvailableSlots(
  req: FastifyRequest<{ Params: AgendaParams; Querystring: SlotsQuery }>,
  reply: FastifyReply
) {
  try {
    const agenda = await findOwnedAgenda(req.params.agendaId, req.authUser!.id)
    if (!agenda) return reply.status(404).send({ error: 'Agenda não encontrada' })

    const { input, date } = parseDate(req.query?.date)
    const settings = fromPrismaScheduleSettings(agenda)
    const availability = getDateAvailability(date, settings, { scheduleStatus: agenda.status })
    const appointments = await listDayAppointments(req.authUser!.id, input)

    const generatedSlots = availability.allowed ? generateSlotsForDate(input, settings) : []
    const blockingAppointments = appointments.filter(
      (appointment) => normalizeConsultationStatus(appointment.status) !== CONSULTATION_STATUS.CANCELED
    )
    const dailyCapacityReached =
      blockingAppointments.length >= getMaxAppointmentsPerDay(settings)
    const appointmentsBySlot = new Map(
      blockingAppointments
        .filter((appointment) => appointment.scheduledAt)
        .map((appointment) => [
          formatLocalDateTime(new Date(appointment.scheduledAt as Date)),
          serializeAppointment(appointment),
        ])
    )
    const slotsReferenceTime = Date.now()

    return reply.send({
      date: input,
      allowed: availability.allowed,
      reason: availability.reason || null,
      isHoliday: availability.isHoliday,
      agenda: serializeAgenda(agenda),
      enabledShiftCount: getEnabledShiftCount(settings),
      maxAppointmentsPerDay: getMaxAppointmentsPerDay(settings),
      occupiedCount: blockingAppointments.length,
      slots: generatedSlots.map((slot) => {
        const appointment = appointmentsBySlot.get(slot.localDateTime) || null
        const unavailableReason = getScheduleSlotUnavailableReason({
          isoDateTime: slot.isoDateTime,
          hasAppointment: Boolean(appointment),
          dailyCapacityReached,
          now: slotsReferenceTime,
        })
        return {
          ...slot,
          available: unavailableReason === null,
          unavailableReason,
          appointment,
        }
      }),
      appointments: appointments.map(serializeAppointment),
    })
  } catch (error) {
    return reply.status(400).send({
      error: error instanceof Error ? error.message : 'Não foi possível carregar os horários',
    })
  }
}

export async function quickBookAppointment(
  req: FastifyRequest<{ Params: AgendaParams; Body: QuickBookBody }>,
  reply: FastifyReply
) {
  try {
    const userId = req.authUser!.id
    const rawPatientName = typeof req.body?.patientName === 'string' ? req.body.patientName : ''
    const patientName = rawPatientName.trim()
      ? parseInput(personNameSchema('o nome do paciente'), rawPatientName)
      : ''
    const patientId = typeof req.body?.patientId === 'string' ? req.body.patientId.trim() : ''
    const scheduledAt = typeof req.body?.scheduledAt === 'string' ? req.body.scheduledAt.trim() : ''
    if (patientId.length > 64 || scheduledAt.length > 40) {
      return reply.status(400).send({ error: 'Dados do agendamento inválidos' })
    }

    if (!scheduledAt) {
      return reply.status(400).send({ error: 'Informe a data e hora do agendamento' })
    }

    const requestedAt = new Date(scheduledAt)
    if (Number.isNaN(requestedAt.getTime())) {
      return reply.status(400).send({ error: 'Data e hora do agendamento inválidas' })
    }

    if (!patientId && !patientName) {
      return reply.status(400).send({
        error: 'Selecione um paciente ou informe um nome para cadastro rapido',
      })
    }

    const agenda = await findOwnedAgenda(req.params.agendaId, userId)
    if (!agenda) return reply.status(404).send({ error: 'Agenda não encontrada' })

    let pinnedForm
    try {
      pinnedForm = await resolvePublishedVersionForSchedule({
        userId,
        specialtyCode: agenda.specialtyCode,
        formTemplateId: agenda.formTemplateId,
      })
    } catch (error) {
      if (error instanceof ScheduleFormConfigurationError) {
        throw createHttpError(error.message, 409)
      }
      throw error
    }
    if (!pinnedForm) {
      throw createHttpError(
        'Configure uma especialidade e um formulario publicado para esta agenda antes de agendar',
        409
      )
    }

    const prisma = getPrisma()
    const consultation = await prisma.$transaction(async (tx) => {
      // O no-op trava a linha da agenda no Postgres ate o fim da transacao antes de
      // reler o slot. Assim, duas abas nao conseguem validar e gravar a mesma vaga
      // simultaneamente.
      const lockedAgendaCount = await tx.$executeRaw`
        UPDATE "Schedule" SET "updatedAt" = "updatedAt" WHERE "id" = ${agenda.id}
      `
      if (lockedAgendaCount !== 1) {
        throw createHttpError('Agenda não encontrada', 404)
      }
      const lockedAgenda = await tx.schedule.findFirst({
        where: { id: agenda.id, userId },
      })
      if (!lockedAgenda) {
        throw createHttpError('Agenda não encontrada', 404)
      }
      const agendaChanged =
        lockedAgenda.updatedAt.getTime() !== agenda.updatedAt.getTime() ||
        lockedAgenda.status !== agenda.status ||
        lockedAgenda.specialtyCode !== agenda.specialtyCode ||
        lockedAgenda.formTemplateId !== agenda.formTemplateId ||
        lockedAgenda.activeWeekDaysJson !== agenda.activeWeekDaysJson ||
        lockedAgenda.workOnHolidays !== agenda.workOnHolidays ||
        lockedAgenda.appointmentDurationMinutes !== agenda.appointmentDurationMinutes ||
        lockedAgenda.shiftsJson !== agenda.shiftsJson
      if (agendaChanged) {
        throw createHttpError(
          'A agenda foi alterada enquanto o agendamento era realizado. Atualize as vagas e tente novamente',
          409
        )
      }
      await validateAgendaSlot(userId, lockedAgenda, requestedAt, undefined, tx)

      let patient = patientId
        ? await tx.patient.findFirst({
            where: { id: patientId, userId },
            select: { id: true, name: true },
          })
        : null

      if (!patient && patientName) {
        patient = await tx.patient.findFirst({
          where: {
            userId,
            OR: [{ name: patientName }, { socialName: patientName }],
          },
          select: { id: true, name: true },
        })
      }

      if (!patient && patientName) {
        patient = await tx.patient.create({
          data: {
            userId,
            name: patientName,
            quickCreated: true,
          },
          select: { id: true, name: true },
        })
      }

      if (!patient) {
        throw createHttpError('Paciente não encontrado para este usuário', 404)
      }

      const created = await tx.consultation.create({
        data: {
          userId,
          patientId: patient.id,
          scheduleId: lockedAgenda.id,
          specialtyCode: lockedAgenda.specialtyCode,
          formMode: 'dynamic',
          formTemplateVersionId: pinnedForm.version.id,
          formDefinitionSnapshot: pinnedForm.version.definitionJson,
          formPinnedAt: new Date(),
          status: CONSULTATION_STATUS.WAITING,
          scheduledAt: requestedAt,
        },
        include: {
          patient: true,
          schedule: true,
        },
      })
      await tx.consultationAppointmentEvent.create({
        data: {
          consultationId: created.id,
          operation: 'book',
          scheduledAt: requestedAt,
          status: CONSULTATION_STATUS.WAITING,
        },
      })
      return created
    })

    return reply.status(201).send(consultation)
  } catch (error) {
    const prismaCode = typeof error === 'object' && error && 'code' in error
      ? String((error as { code?: unknown }).code)
      : ''
    if (['P1008', 'P2028', 'P2034'].includes(prismaCode)) {
      return reply.status(409).send({
        error: 'O horário acabou de ser atualizado. Recarregue as vagas e tente novamente',
      })
    }
    const status = getErrorStatus(error, 500)
    if (status >= 500) {
      req.log.error(
        { err: error, agendaId: req.params.agendaId },
        'Falha inesperada ao realizar agendamento rapido'
      )
    }
    return reply.status(status).send({
      error: status >= 500
        ? 'Nao foi possivel agendar a consulta'
        : error instanceof Error
          ? error.message
          : 'Nao foi possivel agendar a consulta',
    })
  }
}

export async function updateAppointment(
  req: FastifyRequest<{ Params: { consultationId: string }; Body: AppointmentOperationBody }>,
  reply: FastifyReply
) {
  try {
    const userId = req.authUser!.id
    const operation = req.body?.operation
    if (!operation || !['reschedule', 'cancel', 'no_show'].includes(operation)) {
      return reply.status(400).send({ error: 'Operação de agendamento inválida' })
    }
    if (typeof req.body?.reason !== 'string' || !req.body.reason.trim()) {
      return reply.status(400).send({ error: 'Informe o motivo da alteração do agendamento' })
    }
    const reason = parseInput(reasonSchema, req.body.reason)

    const prisma = getPrisma()
    const consultation = await prisma.consultation.findFirst({
      where: { id: req.params.consultationId, userId },
      include: { patient: true, schedule: true },
    })
    if (!consultation) return reply.status(404).send({ error: 'Agendamento não encontrado' })

    const currentStatus = normalizeConsultationStatus(consultation.status)
    if (
      currentStatus === CONSULTATION_STATUS.IN_PROGRESS ||
      currentStatus === CONSULTATION_STATUS.FINISHED
    ) {
      return reply.status(409).send({ error: 'Consultas iniciadas ou finalizadas não podem alterar o agendamento' })
    }

    let nextScheduledAt = consultation.scheduledAt
    let nextStatus: string = consultation.status

    if (operation === 'reschedule') {
      const scheduledAt = req.body?.scheduledAt?.trim() || ''
      const requestedAt = new Date(scheduledAt)
      if (!scheduledAt || Number.isNaN(requestedAt.getTime())) {
        return reply.status(400).send({ error: 'Informe uma nova data e hora validas' })
      }
      if (!consultation.schedule) {
        return reply.status(409).send({ error: 'A consulta não possui uma agenda vinculada' })
      }
      const agenda = await findOwnedAgenda(consultation.schedule.id, userId)
      if (!agenda) return reply.status(404).send({ error: 'Agenda não encontrada' })
      await validateAgendaSlot(userId, agenda, requestedAt, consultation.id)
      nextScheduledAt = requestedAt
      nextStatus = CONSULTATION_STATUS.WAITING
    } else if (operation === 'cancel') {
      nextStatus = CONSULTATION_STATUS.CANCELED
    } else {
      if (consultation.scheduledAt && consultation.scheduledAt.getTime() > Date.now() + 5 * 60_000) {
        return reply.status(400).send({ error: 'A falta só pode ser registrada no horário da consulta ou depois' })
      }
      nextStatus = CONSULTATION_STATUS.NO_SHOW
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.consultation.update({
        where: { id: consultation.id },
        data: { scheduledAt: nextScheduledAt, status: nextStatus },
        include: { patient: true, schedule: true },
      })
      await tx.consultationAppointmentEvent.create({
        data: {
          consultationId: consultation.id,
          operation,
          previousScheduledAt: consultation.scheduledAt,
          scheduledAt: nextScheduledAt,
          previousStatus: consultation.status,
          status: nextStatus,
          reason,
        },
      })
      return saved
    })

    return reply.send(updated)
  } catch (error) {
    return reply.status(getErrorStatus(error, 400)).send({
      error: error instanceof Error ? error.message : 'Não foi possível alterar o agendamento',
    })
  }
}
