import PgBoss from 'pg-boss'
import { resolveDatabaseUrl } from '../../lib/prisma'
import { JOB_QUEUE_OPTIONS, JOB_TOPICS, JobPayloads, JobTopic } from './topics'
import type { OutboxJobSender } from '../outbox/outbox'

export interface JobContext {
  id: string
  /** Quantas vezes esta tarefa ja falhou antes desta execucao. */
  retryCount: number
  retryLimit: number
}

export type JobHandler<T extends JobTopic> = (payload: JobPayloads[T], context: JobContext) => Promise<void>

export type JobHandlers = { [T in JobTopic]: JobHandler<T> }

let boss: PgBoss | null = null

/** pg-boss no mesmo Postgres, em um schema proprio (pgboss). */
export async function startJobQueue(onError?: (error: unknown) => void) {
  if (boss) return boss
  const instance = new PgBoss({
    connectionString: resolveDatabaseUrl(),
    schema: 'pgboss',
    max: 5,
  })
  instance.on('error', (error) => onError?.(error))
  await instance.start()
  for (const topic of Object.values(JOB_TOPICS)) {
    const { policy, ...options } = JOB_QUEUE_OPTIONS[topic]
    await instance.createQueue(topic, { name: topic, policy, ...options })
  }
  boss = instance
  return instance
}

export function jobSender(instance: PgBoss): OutboxJobSender {
  return {
    send: (topic, payload, options) => instance.send(topic, payload, options),
  }
}

/**
 * Registra os handlers. Cada tarefa roda uma por vez por worker; em caso de erro o
 * pg-boss agenda nova tentativa conforme a politica da fila.
 */
export async function registerJobHandlers(instance: PgBoss, handlers: JobHandlers) {
  for (const topic of Object.values(JOB_TOPICS)) {
    const handler = handlers[topic] as JobHandler<JobTopic>
    await instance.work<JobPayloads[JobTopic]>(
      topic,
      { batchSize: 1, includeMetadata: true, pollingIntervalSeconds: 1 },
      async ([job]) => {
        if (!job) return
        await handler(job.data, {
          id: job.id,
          retryCount: job.retryCount,
          retryLimit: job.retryLimit,
        })
      }
    )
  }
}

export async function stopJobQueue() {
  const instance = boss
  boss = null
  await instance?.stop({ graceful: true, timeout: 10_000 }).catch(() => undefined)
}
