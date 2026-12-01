import { Client } from 'pg'
import { resolveDatabaseUrl } from '../../lib/prisma'
import { EVENTS_CHANNEL, consultationEventHub, parseConsultationEvent } from './consultation-events'

/**
 * Conexao dedicada que escuta os avisos (LISTEN) e entrega aos assinantes SSE deste
 * processo. Reconecta sozinha com espera crescente se o banco cair.
 */
export function startConsultationEventListener(options: { onError?: (error: unknown) => void } = {}) {
  let client: Client | null = null
  let stopped = false
  let retryMs = 1000
  let retryTimer: ReturnType<typeof setTimeout> | null = null

  const scheduleReconnect = () => {
    if (stopped || retryTimer) return
    retryTimer = setTimeout(() => {
      retryTimer = null
      void connect()
    }, retryMs)
    retryTimer.unref?.()
    retryMs = Math.min(retryMs * 2, 30_000)
  }

  const connect = async () => {
    if (stopped) return
    const next = new Client({ connectionString: resolveDatabaseUrl() })
    next.on('notification', (message) => {
      if (message.channel !== EVENTS_CHANNEL || !message.payload) return
      const event = parseConsultationEvent(message.payload)
      if (event) consultationEventHub.dispatch(event)
    })
    next.on('error', (error) => {
      options.onError?.(error)
      void next.end().catch(() => undefined)
      if (client === next) client = null
      scheduleReconnect()
    })
    try {
      await next.connect()
      await next.query(`LISTEN ${EVENTS_CHANNEL}`)
      client = next
      retryMs = 1000
    } catch (error) {
      options.onError?.(error)
      await next.end().catch(() => undefined)
      scheduleReconnect()
    }
  }

  void connect()

  return {
    stop: async () => {
      stopped = true
      if (retryTimer) clearTimeout(retryTimer)
      await client?.end().catch(() => undefined)
      client = null
    },
  }
}
