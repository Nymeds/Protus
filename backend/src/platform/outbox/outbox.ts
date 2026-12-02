import { createHash } from 'crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { JOB_QUEUE_OPTIONS, JobPayloads, JobTopic, isJobTopic } from '../jobs/topics'

type OutboxWriter = Pick<Prisma.TransactionClient, 'outboxEvent'>

/**
 * Registra uma tarefa na outbox. Chame dentro da mesma transacao da alteracao de
 * origem: se a transacao falhar, a tarefa nao existe; se confirmar, a tarefa sera
 * publicada mesmo que o processo caia logo em seguida.
 */
export async function addOutboxEvent<T extends JobTopic>(
  tx: OutboxWriter,
  topic: T,
  payload: JobPayloads[T],
  options: { aggregateId: string; singletonKey?: string }
) {
  return tx.outboxEvent.create({
    data: {
      topic,
      aggregateId: options.aggregateId,
      payloadJson: JSON.stringify(payload),
      singletonKey: options.singletonKey ?? null,
    },
    select: { id: true },
  })
}

/**
 * Id de tarefa derivado do id do evento. Republicar o mesmo evento (por exemplo,
 * apos uma queda entre o envio e a marcacao) gera o mesmo id e o pg-boss ignora.
 */
export function deterministicJobId(eventId: string) {
  const hex = createHash('sha256').update(`outbox:${eventId}`).digest('hex').slice(0, 32).split('')
  hex[12] = '4'
  hex[16] = ['8', '9', 'a', 'b'][parseInt(hex[16], 16) % 4]
  const value = hex.join('')
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
}

export interface OutboxJobSender {
  send(
    topic: JobTopic,
    payload: object,
    options: { id: string; singletonKey?: string } & (typeof JOB_QUEUE_OPTIONS)[JobTopic]
  ): Promise<string | null>
}

export interface PendingOutboxRow {
  id: string
  topic: string
  payloadJson: string
  singletonKey: string | null
  attempts: number
}

/** Erro guardado na outbox: so o tipo e a mensagem curta, sem payload. */
function safeErrorMessage(error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : 'Erro desconhecido'
  return message.slice(0, 500)
}

export const OUTBOX_MAX_ATTEMPTS = 20

/**
 * Publica um lote de eventos pendentes. Usa FOR UPDATE SKIP LOCKED, entao varios
 * despachantes (API e worker, ou dois workers) podem rodar ao mesmo tempo sem
 * publicar o mesmo evento duas vezes no mesmo instante.
 */
export async function publishPendingOutbox(
  prisma: PrismaClient,
  sender: OutboxJobSender,
  batchSize = 50
): Promise<{ published: number; failed: number }> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<PendingOutboxRow[]>`
      SELECT "id", "topic", "payloadJson", "singletonKey", "attempts"
      FROM "OutboxEvent"
      WHERE "publishedAt" IS NULL AND "attempts" < ${OUTBOX_MAX_ATTEMPTS}
      ORDER BY "createdAt" ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    `
    return publishRows(rows, sender, {
      markPublished: (id) => tx.outboxEvent.update({
        where: { id },
        data: { publishedAt: new Date(), lastError: null },
      }),
      markFailed: (id, message) => tx.outboxEvent.update({
        where: { id },
        data: { attempts: { increment: 1 }, lastError: message },
      }),
    })
  }, { timeout: 30_000 })
}

/** Nucleo testavel do despacho: envia cada linha e registra o resultado. */
export async function publishRows(
  rows: PendingOutboxRow[],
  sender: OutboxJobSender,
  store: {
    markPublished(id: string): Promise<unknown>
    markFailed(id: string, message: string): Promise<unknown>
  }
) {
  let published = 0
  let failed = 0
  for (const row of rows) {
    try {
      if (!isJobTopic(row.topic)) throw new Error(`Topico desconhecido: ${row.topic}`)
      const payload = JSON.parse(row.payloadJson) as object
      await sender.send(row.topic, payload, {
        ...JOB_QUEUE_OPTIONS[row.topic],
        id: deterministicJobId(row.id),
        ...(row.singletonKey ? { singletonKey: row.singletonKey } : {}),
      })
      // `send` devolve null quando a fila recusa por singletonKey (ja ha uma tarefa
      // equivalente na fila) ou pelo id repetido: nos dois casos o trabalho esta coberto.
      await store.markPublished(row.id)
      published += 1
    } catch (error) {
      await store.markFailed(row.id, safeErrorMessage(error))
      failed += 1
    }
  }
  return { published, failed }
}

type Kick = () => void
let kickDispatcher: Kick = () => undefined

/** Executor local (dev, SQLite) registra aqui como ser acordado. */
export function registerOutboxKick(kick: Kick) {
  kickDispatcher = kick
}

/** Acorda o despachante deste processo logo apos um commit (evita esperar o intervalo). */
export function kickOutbox() {
  kickDispatcher()
}

/**
 * Laco do despachante: roda a cada `intervalMs` e sempre que `kickOutbox` e chamado.
 * Nunca roda duas publicacoes em paralelo no mesmo processo.
 */
export function startOutboxDispatcher(options: {
  publish: () => Promise<{ published: number; failed: number }>
  intervalMs?: number
  onError?: (error: unknown) => void
}) {
  const intervalMs = options.intervalMs ?? 1000
  let running = false
  let again = false
  let stopped = false

  const run = async () => {
    if (stopped) return
    if (running) {
      again = true
      return
    }
    running = true
    try {
      do {
        again = false
        const result = await options.publish()
        // Lote cheio: provavelmente ha mais pendentes.
        if (result.published + result.failed >= 50) again = true
      } while (again && !stopped)
    } catch (error) {
      options.onError?.(error)
    } finally {
      running = false
    }
  }

  const timer = setInterval(() => void run(), intervalMs)
  timer.unref?.()
  kickDispatcher = () => void run()
  void run()

  return {
    kick: () => void run(),
    stop: () => {
      stopped = true
      clearInterval(timer)
      kickDispatcher = () => undefined
    },
  }
}
