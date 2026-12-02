import { getPrisma, isSqliteDatabase } from '../../lib/prisma'

/**
 * Avisos ao vivo de uma consulta (Server-Sent Events). O aviso diz apenas o que
 * mudou; o navegador busca o estado atualizado pelas rotas normais, que conferem o
 * dono. Nenhum texto clinico passa por aqui nem pelo NOTIFY do Postgres.
 */
export type ConsultationEventType =
  | 'bloco.recebido'
  | 'bloco.transcrito'
  | 'bloco.falhou'
  | 'segmentos.novos'
  | 'interpretacao.iniciada'
  | 'interpretacao.concluida'
  | 'interpretacao.falhou'

export interface ConsultationEvent {
  consultationId: string
  userId: string
  type: ConsultationEventType
  /** Somente numeros, ids e estados. */
  data?: Record<string, string | number | boolean | null>
  at?: string
}

export const EVENTS_CHANNEL = 'pep_eventos_consulta'

type Listener = (event: ConsultationEvent) => void

/** Assinantes deste processo, por consulta. */
class ConsultationEventHub {
  private listeners = new Map<string, Set<Listener>>()

  subscribe(consultationId: string, listener: Listener) {
    const set = this.listeners.get(consultationId) || new Set<Listener>()
    set.add(listener)
    this.listeners.set(consultationId, set)
    return () => {
      set.delete(listener)
      if (!set.size) this.listeners.delete(consultationId)
    }
  }

  dispatch(event: ConsultationEvent) {
    this.listeners.get(event.consultationId)?.forEach((listener) => {
      try {
        listener(event)
      } catch {
        // Um assinante com problema nao derruba os outros.
      }
    })
  }

  subscriberCount(consultationId?: string) {
    if (consultationId) return this.listeners.get(consultationId)?.size || 0
    let total = 0
    this.listeners.forEach((set) => { total += set.size })
    return total
  }
}

export const consultationEventHub = new ConsultationEventHub()

/** Valida a mensagem recebida pelo LISTEN antes de entrega-la aos assinantes. */
export function parseConsultationEvent(raw: string): ConsultationEvent | null {
  try {
    const value = JSON.parse(raw) as Partial<ConsultationEvent>
    if (
      typeof value?.consultationId !== 'string' ||
      typeof value.userId !== 'string' ||
      typeof value.type !== 'string'
    ) {
      return null
    }
    return {
      consultationId: value.consultationId,
      userId: value.userId,
      type: value.type as ConsultationEventType,
      data: value.data && typeof value.data === 'object' ? value.data : undefined,
      at: typeof value.at === 'string' ? value.at : undefined,
    }
  } catch {
    return null
  }
}

/**
 * Publica um aviso para todos os processos (API e worker) via NOTIFY. O aviso so
 * deve sair depois do commit da alteracao que ele anuncia. Falha ao avisar nunca
 * desfaz o trabalho: o navegador tambem atualiza ao reconectar.
 */
export async function publishConsultationEvent(event: ConsultationEvent) {
  const payload = JSON.stringify({ ...event, at: event.at || new Date().toISOString() })
  if (isSqliteDatabase()) {
    // Dev (SQLite): API e worker no mesmo processo; o aviso vai direto aos assinantes.
    const parsed = parseConsultationEvent(payload)
    if (parsed) consultationEventHub.dispatch(parsed)
    return
  }
  try {
    await getPrisma().$executeRaw`SELECT pg_notify(${EVENTS_CHANNEL}, ${payload})`
  } catch (error) {
    console.error('[eventos] Nao foi possivel publicar aviso da consulta:', error instanceof Error ? error.message : error)
  }
}

/** Formata uma mensagem SSE (event, id opcional e data em JSON). */
export function formatSseMessage(event: string, data: unknown, id?: string) {
  const lines = []
  if (id) lines.push(`id: ${id}`)
  lines.push(`event: ${event}`)
  lines.push(`data: ${JSON.stringify(data)}`)
  return `${lines.join('\n')}\n\n`
}
