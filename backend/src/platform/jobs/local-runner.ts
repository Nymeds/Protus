import type { PrismaClient } from '@prisma/client'
import { JOB_QUEUE_OPTIONS, JOB_TOPICS, JobTopic, isJobTopic } from './topics'
import type { JobHandlers } from './queue'

/**
 * Executor de tarefas do ambiente de dev (SQLite, um processo só). Lê a mesma outbox do
 * prod, mas executa as tarefas aqui mesmo, sem pg-boss:
 * - uma fila por tópico, uma tarefa por vez em cada fila;
 * - interpretação coalescida por consulta (como a política "stately" do prod): eventos
 *   pendentes da mesma consulta viram uma rodada só;
 * - novas tentativas com espera crescente, até o limite da fila; depois disso a tarefa
 *   fica registrada como falha (lastError) e sai da fila.
 */
export interface LocalOutboxRow {
  id: string
  topic: string
  payloadJson: string
  singletonKey: string | null
  attempts: number
}

export interface LocalOutboxStore {
  pending(topic: JobTopic, limit: number): Promise<LocalOutboxRow[]>
  /** Marca como tratados (publishedAt). Devolve quantos estavam pendentes. */
  markDone(ids: string[], error?: string | null): Promise<number>
  markRetry(id: string, error: string): Promise<void>
}

export function prismaLocalOutboxStore(prisma: PrismaClient): LocalOutboxStore {
  return {
    pending: (topic, limit) => prisma.outboxEvent.findMany({
      where: { topic, publishedAt: null },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: { id: true, topic: true, payloadJson: true, singletonKey: true, attempts: true },
    }),
    markDone: async (ids, error = null) => {
      const result = await prisma.outboxEvent.updateMany({
        where: { id: { in: ids }, publishedAt: null },
        data: { publishedAt: new Date(), lastError: error },
      })
      return result.count
    },
    markRetry: async (id, error) => {
      await prisma.outboxEvent.update({
        where: { id },
        data: { attempts: { increment: 1 }, lastError: error.slice(0, 500) },
      })
    },
  }
}

function safeError(error: unknown) {
  return (error instanceof Error ? `${error.name}: ${error.message}` : 'Erro desconhecido').slice(0, 500)
}

export function createLocalJobRunner(options: {
  store: LocalOutboxStore
  handlers: JobHandlers
  intervalMs?: number
  now?: () => number
  onError?: (error: unknown) => void
}) {
  const now = options.now || Date.now
  const notBefore = new Map<string, number>()
  const running = new Map<JobTopic, boolean>()
  const again = new Map<JobTopic, boolean>()
  let stopped = false

  /** Processa o que estiver pronto num tópico. Devolve quantas tarefas executou. */
  async function drainTopic(topic: JobTopic): Promise<number> {
    const rows = await options.store.pending(topic, 50)
    let executed = 0
    const seenKeys = new Set<string>()
    for (const row of rows) {
      if (stopped) break
      if ((notBefore.get(row.id) || 0) > now()) continue
      const coalesce = topic === JOB_TOPICS.interpretConsultation && row.singletonKey
      if (coalesce) {
        if (seenKeys.has(row.singletonKey!)) continue
        seenKeys.add(row.singletonKey!)
      }
      // Tarefas equivalentes da mesma consulta já são cobertas por esta rodada.
      const covered = coalesce
        ? rows.filter((other) => other.singletonKey === row.singletonKey && other.id !== row.id).map((other) => other.id)
        : []
      const queueOptions = JOB_QUEUE_OPTIONS[topic]
      try {
        await options.handlers[topic](JSON.parse(row.payloadJson), {
          id: row.id,
          retryCount: row.attempts,
          retryLimit: queueOptions.retryLimit,
        } as never)
        await options.store.markDone([row.id, ...covered])
        notBefore.delete(row.id)
      } catch (error) {
        const message = safeError(error)
        if (row.attempts >= queueOptions.retryLimit) {
          await options.store.markDone([row.id], message)
          notBefore.delete(row.id)
        } else {
          await options.store.markRetry(row.id, message)
          const delaySeconds = queueOptions.retryBackoff
            ? queueOptions.retryDelay * 2 ** row.attempts
            : queueOptions.retryDelay
          notBefore.set(row.id, now() + delaySeconds * 1000)
        }
      }
      executed += 1
    }
    return executed
  }

  async function runTopic(topic: JobTopic) {
    if (stopped) return
    if (running.get(topic)) {
      again.set(topic, true)
      return
    }
    running.set(topic, true)
    try {
      do {
        again.set(topic, false)
        await drainTopic(topic)
      } while (again.get(topic) && !stopped)
    } catch (error) {
      options.onError?.(error)
    } finally {
      running.set(topic, false)
    }
  }

  const tick = () => {
    for (const topic of Object.values(JOB_TOPICS)) void runTopic(topic)
  }

  let timer: ReturnType<typeof setInterval> | null = null
  return {
    start() {
      timer = setInterval(tick, options.intervalMs ?? 1000)
      timer.unref?.()
      tick()
    },
    kick: tick,
    /** Para testes: processa uma rodada de um tópico e espera terminar. */
    drainTopic: (topic: string) => (isJobTopic(topic) ? drainTopic(topic) : Promise.resolve(0)),
    stop() {
      stopped = true
      if (timer) clearInterval(timer)
    },
  }
}
