import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLocalJobRunner, type LocalOutboxRow, type LocalOutboxStore } from './local-runner'
import { JOB_QUEUE_OPTIONS, JOB_TOPICS } from './topics'

function memoryStore(rows: Array<LocalOutboxRow & { done?: boolean; lastError?: string | null }>): LocalOutboxStore & { rows: typeof rows } {
  return {
    rows,
    pending: async (topic, limit) => rows.filter((row) => row.topic === topic && !row.done).slice(0, limit),
    markDone: async (ids, error = null) => {
      let count = 0
      for (const row of rows) {
        if (ids.includes(row.id) && !row.done) {
          row.done = true
          row.lastError = error
          count += 1
        }
      }
      return count
    },
    markRetry: async (id, error) => {
      const row = rows.find((item) => item.id === id)!
      row.attempts += 1
      row.lastError = error
    },
  }
}

const interpret = (id: string, consultationId: string): LocalOutboxRow => ({
  id,
  topic: JOB_TOPICS.interpretConsultation,
  payloadJson: JSON.stringify({ consultationId, userId: 'u1' }),
  singletonKey: consultationId,
  attempts: 0,
})

test('executor local (dev): interpretação coalescida por consulta', async () => {
  const calls: string[] = []
  const store = memoryStore([interpret('e1', 'c1'), interpret('e2', 'c1'), interpret('e3', 'c2')])
  const runner = createLocalJobRunner({
    store,
    handlers: {
      [JOB_TOPICS.interpretConsultation]: async (payload) => { calls.push(payload.consultationId) },
      [JOB_TOPICS.transcribeAudioBlock]: async () => undefined,
    },
  })
  await runner.drainTopic(JOB_TOPICS.interpretConsultation)
  assert.deepEqual(calls, ['c1', 'c2'])
  assert.ok(store.rows.every((row) => row.done))
})

test('executor local (dev): falha tenta de novo com espera e desiste no limite', async () => {
  let clock = 0
  let calls = 0
  const store = memoryStore([{
    id: 'b1',
    topic: JOB_TOPICS.transcribeAudioBlock,
    payloadJson: JSON.stringify({ blockId: 'b1', consultationId: 'c1', userId: 'u1' }),
    singletonKey: 'b1',
    attempts: 0,
  }])
  const runner = createLocalJobRunner({
    store,
    now: () => clock,
    handlers: {
      [JOB_TOPICS.interpretConsultation]: async () => undefined,
      [JOB_TOPICS.transcribeAudioBlock]: async (_payload, context) => {
        calls += 1
        assert.equal(context.retryLimit, JOB_QUEUE_OPTIONS[JOB_TOPICS.transcribeAudioBlock].retryLimit)
        throw new Error('fornecedor fora do ar')
      },
    },
  })

  await runner.drainTopic(JOB_TOPICS.transcribeAudioBlock)
  assert.equal(calls, 1)
  assert.equal(store.rows[0].attempts, 1)
  // Ainda dentro da espera: não roda de novo.
  await runner.drainTopic(JOB_TOPICS.transcribeAudioBlock)
  assert.equal(calls, 1)

  for (let attempt = 0; attempt < 10 && !store.rows[0].done; attempt += 1) {
    clock += 10 * 60_000
    await runner.drainTopic(JOB_TOPICS.transcribeAudioBlock)
  }
  const limit = JOB_QUEUE_OPTIONS[JOB_TOPICS.transcribeAudioBlock].retryLimit
  assert.equal(calls, limit + 1)
  assert.equal(store.rows[0].done, true)
  assert.match(store.rows[0].lastError || '', /fornecedor fora do ar/)
})
