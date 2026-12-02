import {
  AuthUser,
  CalendarAppointment,
  Consultation,
  Patient,
  PatientListResponse,
  PatientSummary,
  ScheduleAgenda,
  ScheduleAgendaCalendarResponse,
  ScheduleAgendaResponse,
  ScheduleAgendaSlotsResponse,
  ScheduleAgendasResponse,
  ScheduleCalendarResponse,
  ScheduleDashboardResponse,
  ScheduleSettingsResponse,
  ScheduleSlotsResponse,
  RealtimeClientSecretResponse,
  AudioBlockMetadata,
  AudioBlockUploadResponse,
  CaptureStatus,
} from '@/types'
import { notifySessionExpired } from './client-session'
import { resolveApiBase } from './api-base'

export const BASE = resolveApiBase()

export interface ApiErrorPayload {
  error?: string
  message?: string
  code?: string
  requestId?: string
  [key: string]: unknown
}

/** Campos gravaveis do paciente; null limpa o valor. */
export type PatientWriteInput = {
  [K in Exclude<keyof Patient, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'consultations'>]?: Patient[K] | null
}

/** Mensagens por campo devolvidas pelo backend quando a validacao falha (HTTP 400). */
export function apiFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {}
  const fieldErrors = error.payload?.fieldErrors
  if (!fieldErrors || typeof fieldErrors !== 'object') return {}
  return Object.fromEntries(
    Object.entries(fieldErrors as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
}

export class ApiError extends Error {
  status: number
  code?: string
  requestId?: string
  retryable: boolean
  payload?: ApiErrorPayload

  constructor(
    message: string,
    status: number,
    options?: { code?: string; requestId?: string; payload?: ApiErrorPayload }
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = options?.code
    this.requestId = options?.requestId
    this.retryable = status === 408 || status === 429 || status >= 500
    this.payload = options?.payload
  }
}

function buildUrl(path: string, query?: Record<string, string | number | undefined>) {
  const url = new URL(`${BASE}${path}`)
  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value))
    })
  }
  return url.toString()
}

async function parseError(res: Response, notifyAuthenticationFailure = true): Promise<never> {
  if (res.status === 401 && notifyAuthenticationFailure) notifySessionExpired()
  const err = await res.json().catch(() => ({ error: res.statusText })) as ApiErrorPayload
  throw new ApiError(err.message || err.error || 'Não foi possível concluir a solicitação', res.status, {
    code: err.code,
    requestId: res.headers.get('x-request-id') || err.requestId,
    payload: err,
  })
}

interface RequestOptions extends RequestInit {
  timeoutMs?: number
}

async function request<T>(
  path: string,
  options?: RequestOptions,
  query?: Record<string, string | number | undefined>
): Promise<T> {
  const headers: Record<string, string> = { ...(options?.headers as Record<string, string>) }
  if (options?.body) headers['Content-Type'] = 'application/json'

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), options?.timeoutMs || 30_000)
  const externalSignal = options?.signal
  const abortFromExternal = () => controller.abort()
  externalSignal?.addEventListener('abort', abortFromExternal, { once: true })

  let res: Response
  try {
    const { timeoutMs: _timeoutMs, ...fetchOptions } = options || {}
    void _timeoutMs
    res = await fetch(buildUrl(path, query), {
      ...fetchOptions,
      cache: 'no-store',
      headers,
      signal: controller.signal,
      credentials: 'include',
    })
  } catch (error) {
    if (controller.signal.aborted) {
      throw new ApiError('A solicitação demorou mais que o esperado. Tente novamente.', 408)
    }
    throw error
  } finally {
    window.clearTimeout(timeout)
    externalSignal?.removeEventListener('abort', abortFromExternal)
  }

  if (!res.ok) {
    const isPublicAuthenticationRequest =
      path === '/api/auth/login' || path === '/api/auth/register'
    return parseError(res, !isPublicAuthenticationRequest)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

export const api = {
  auth: {
    login: (data: { email: string; password: string }) =>
      request<{ user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    register: (data: { email: string; password: string; name: string; suggestedName: string }) =>
      request<{ user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    me: () => request<{ user: AuthUser }>('/api/auth/me'),
    logout: () => request<{ success: boolean }>('/api/auth/logout', { method: 'POST' }),
  },

  retention: {
    get: () => request<{
      audioRetentionDays: number
      sharedRecordRetentionYears: number
      restrictedRecordRetentionYears: number
      legalHold: boolean
      minimums: {
        audioRetentionDays: number
        sharedRecordRetentionYears: number
        restrictedRecordRetentionYears: number
      }
    }>('/api/settings/retention'),
    update: (data: {
      audioRetentionDays: number
      sharedRecordRetentionYears: number
      restrictedRecordRetentionYears: number
      legalHold: boolean
    }) => request<{
      audioRetentionDays: number
      sharedRecordRetentionYears: number
      restrictedRecordRetentionYears: number
      legalHold: boolean
      minimums: {
        audioRetentionDays: number
        sharedRecordRetentionYears: number
        restrictedRecordRetentionYears: number
      }
    }>('/api/settings/retention', { method: 'PATCH', body: JSON.stringify(data) }),
  },

  patients: {
    page: (params?: {
      query?: string
      cursor?: string
      limit?: number
      sort?: 'name_asc' | 'name_desc' | 'recent'
      filter?: 'all' | 'risk' | 'incomplete'
    }) => request<PatientListResponse>('/api/patients', undefined, params),
    list: (search?: string) =>
      request<PatientListResponse>('/api/patients', undefined, { query: search, limit: 100 })
        .then((response) => response.items),
    duplicates: (data: { cpf?: string; name?: string; birthDate?: string }) =>
      request<{ matches: Patient[] }>('/api/patients/duplicates', undefined, data),
    get: (id: string) => request<Patient>(`/api/patients/${id}`),
    create: (data: PatientWriteInput) =>
      request<Patient>('/api/patients', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: PatientWriteInput) =>
      request<Patient>(`/api/patients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => request<void>(`/api/patients/${id}`, { method: 'DELETE' }),
    summary: (id: string) =>
      request<{ summary: PatientSummary | null; consultationCount?: number; message?: string }>(
        `/api/patients/${id}/summary`,
        { timeoutMs: 60_000 }
      ),
  },

  consultations: {
    start: (id: string) =>
      request<Consultation>(`/api/consultations/${id}/start`, { method: 'POST' }),
    get: (id: string) => request<Consultation>(`/api/consultations/${id}`),

    createRealtimeToken: (id: string) =>
      request<RealtimeClientSecretResponse>(`/api/consultations/${id}/realtime-token`, {
        method: 'POST',
      }),

    /**
     * Envia um bloco da gravação. Os campos vão antes do arquivo para o servidor
     * validá-los sem ler o áudio inteiro. 201 ou 200 (reenvio) confirmam o bloco.
     */
    uploadAudioBlock: async (
      id: string,
      blob: Blob,
      metadata: AudioBlockMetadata,
      signal?: AbortSignal
    ): Promise<AudioBlockUploadResponse> => {
      const formData = new FormData()
      Object.entries(metadata).forEach(([key, value]) => formData.append(key, String(value)))
      formData.append('audio', blob, `bloco-${metadata.sequence}.webm`)
      const res = await fetch(buildUrl(`/api/consultations/${id}/audio-blocks`), {
        method: 'POST',
        body: formData,
        credentials: 'include',
        cache: 'no-store',
        signal,
      })
      if (!res.ok) return parseError(res)
      return res.json()
    },

    captureStatus: (id: string) => request<CaptureStatus>(`/api/consultations/${id}/capture`),

    eventsUrl: (id: string) => `${BASE}/api/consultations/${id}/events`,

    saveAudio: async (id: string, audioBlob: Blob): Promise<{ audioPath: string }> => {
      const formData = new FormData()
      formData.append('audio', audioBlob, 'recording.webm')
      const res = await fetch(buildUrl(`/api/consultations/${id}/audio`), {
        method: 'POST',
        body: formData,
        credentials: 'include',
        cache: 'no-store',
      })
      if (!res.ok) return parseError(res)
      return res.json()
    },

    audioUrl: (id: string) => `${BASE}/api/consultations/${id}/audio-file`,
  },

  schedule: {
    dashboard: (month?: string) =>
      request<ScheduleDashboardResponse>('/api/schedule/dashboard', undefined, { month }),
    agendas: () => request<ScheduleAgendasResponse>('/api/schedule/agendas'),
    createAgenda: (
      data: Omit<
        ScheduleAgenda,
        'id' | 'enabledShiftCount' | 'maxAppointmentsPerDay' | 'createdAt' | 'updatedAt'
      >
    ) =>
      request<ScheduleAgendaResponse>('/api/schedule/agendas', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    getAgenda: (agendaId: string) =>
      request<ScheduleAgendaResponse>(`/api/schedule/agendas/${agendaId}`),
    updateAgenda: (
      agendaId: string,
      data: Omit<
        ScheduleAgenda,
        'id' | 'enabledShiftCount' | 'maxAppointmentsPerDay' | 'createdAt' | 'updatedAt'
      >
    ) =>
      request<ScheduleAgendaResponse>(`/api/schedule/agendas/${agendaId}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    agendaCalendar: (agendaId: string, month?: string) =>
      request<ScheduleAgendaCalendarResponse>(
        `/api/schedule/agendas/${agendaId}/calendar`,
        undefined,
        { month }
      ),
    agendaSlots: (agendaId: string, date: string) =>
      request<ScheduleAgendaSlotsResponse>(
        `/api/schedule/agendas/${agendaId}/slots`,
        undefined,
        { date }
      ),
    quickBook: async (
      agendaIdOrData: string | { patientId?: string; patientName?: string; scheduledAt: string },
      maybeData?: { patientId?: string; patientName?: string; scheduledAt: string }
    ) => {
      if (typeof agendaIdOrData === 'string') {
        return request<Consultation>(`/api/schedule/agendas/${agendaIdOrData}/quick-book`, {
          method: 'POST',
          body: JSON.stringify(maybeData),
        })
      }

      const { agendas } = await api.schedule.agendas()
      const primaryAgenda = agendas[0]
      if (!primaryAgenda) {
        throw new ApiError('Nenhuma agenda cadastrada', 404)
      }

      return request<Consultation>(`/api/schedule/agendas/${primaryAgenda.id}/quick-book`, {
        method: 'POST',
        body: JSON.stringify(agendaIdOrData),
      })
    },
    updateAppointment: (
      consultationId: string,
      data: {
        operation: 'reschedule' | 'cancel' | 'no_show'
        scheduledAt?: string
        reason: string
      }
    ) => request<Consultation>(`/api/schedule/appointments/${consultationId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
    calendar: async (month?: string): Promise<ScheduleCalendarResponse> => {
      const { agendas } = await api.schedule.agendas()
      const primaryAgenda = agendas[0]
      if (!primaryAgenda) {
        throw new ApiError('Nenhuma agenda cadastrada', 404)
      }
      const [calendar, dashboard] = await Promise.all([
        api.schedule.agendaCalendar(primaryAgenda.id, month),
        api.schedule.dashboard(month),
      ])
      return {
        month: calendar.month,
        settings: calendar.agenda,
        enabledShiftCount: calendar.agenda.enabledShiftCount,
        appointments: calendar.appointments,
        stats: {
          patientsCount: dashboard.stats.patientsCount,
          consultationsCount: dashboard.stats.consultationsCount,
          todayAppointmentsCount: dashboard.stats.todayAppointmentsCount,
          completedConsultationsCount: dashboard.stats.completedConsultationsCount,
          scheduledThisMonthCount: calendar.stats.scheduledThisMonthCount,
        },
      }
    },
    settings: async (): Promise<ScheduleSettingsResponse> => {
      const { agendas } = await api.schedule.agendas()
      const primaryAgenda = agendas[0]
      if (!primaryAgenda) {
        throw new ApiError('Nenhuma agenda cadastrada', 404)
      }
      return { settings: primaryAgenda, enabledShiftCount: primaryAgenda.enabledShiftCount, maxAppointmentsPerDay: primaryAgenda.maxAppointmentsPerDay }
    },
    updateSettings: async (
      data: Pick<
        ScheduleAgenda,
        'activeWeekDays' | 'workOnHolidays' | 'appointmentDurationMinutes' | 'shifts'
      >
    ): Promise<ScheduleSettingsResponse> => {
      const { agendas } = await api.schedule.agendas()
      const primaryAgenda = agendas[0]
      if (!primaryAgenda) {
        throw new ApiError('Nenhuma agenda cadastrada', 404)
      }
      const response = await api.schedule.updateAgenda(primaryAgenda.id, {
        title: primaryAgenda.title,
        specialty: primaryAgenda.specialty,
        status: primaryAgenda.status,
        ...data,
      })
      return {
        settings: response.agenda,
        enabledShiftCount: response.agenda.enabledShiftCount,
        maxAppointmentsPerDay: response.agenda.maxAppointmentsPerDay,
      }
    },
    slots: async (date: string): Promise<ScheduleSlotsResponse> => {
      const { agendas } = await api.schedule.agendas()
      const primaryAgenda = agendas[0]
      if (!primaryAgenda) {
        throw new ApiError('Nenhuma agenda cadastrada', 404)
      }
      const response = await api.schedule.agendaSlots(primaryAgenda.id, date)
      return {
        ...response,
        settings: response.agenda,
      }
    },
  },
}

export type { CalendarAppointment }
