import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deterministicJobId, publishRows, type OutboxJobSender } from './outbox/outbox'
import { JOB_QUEUE_OPTIONS, JOB_TOPICS } from './jobs/topics'
import {
  consultationEventHub,
  formatSseMessage,
  parseConsultationEvent,
} from './events/consultation-events'
import { workerModeFromEnv } from './runtime'
import { databaseKindFromUrl, resolveDatabaseUrl, sqliteSchemaFrom } from '../lib/database-url'

test('id de tarefa da outbox e estavel por evento e tem formato de UUID', () => {
  const first = deterministicJobId('evento-1')
  assert.equal(first, deterministicJobId('evento-1'))
  assert.notEqual(first, deterministicJobId('evento-2'))
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

test('despacho da outbox publica com a politica da fila e registra falhas sem payload', async () => {
  const sent: Array<{ topic: string; payload: object; options: Record<string, unknown> }> = []
  const sender: OutboxJobSender = {
    async send(topic, payload, options) {
      if ((payload as { blockId?: string }).blockId === 'quebra') throw new Error('fila indisponivel')
      sent.push({ topic, payload, options })
      return null
    },
  }
  const published: string[] = []
  const failed: Array<{ id: string; message: string }> = []
  const result = await publishRows([
    {
      id: 'ev-1',
      topic: JOB_TOPICS.interpretConsultation,
      payloadJson: JSON.stringify({ consultationId: 'c1', userId: 'u1' }),
      singletonKey: 'c1',
      attempts: 0,
    },
    {
      id: 'ev-2',
      topic: JOB_TOPICS.transcribeAudioBlock,
      payloadJson: JSON.stringify({ blockId: 'quebra', consultationId: 'c1', userId: 'u1' }),
      singletonKey: 'quebra',
      attempts: 0,
    },
    { id: 'ev-3', topic: 'topico-que-nao-existe', payloadJson: '{}', singletonKey: null, attempts: 0 },
  ], sender, {
    markPublished: async (id) => { published.push(id) },
    markFailed: async (id, message) => { failed.push({ id, message }) },
  })

  assert.deepEqual(result, { published: 1, failed: 2 })
  assert.deepEqual(published, ['ev-1'])
  assert.equal(sent[0].options.singletonKey, 'c1')
  assert.equal(sent[0].options.id, deterministicJobId('ev-1'))
  assert.equal(sent[0].options.retryLimit, JOB_QUEUE_OPTIONS[JOB_TOPICS.interpretConsultation].retryLimit)
  assert.deepEqual(failed.map((item) => item.id), ['ev-2', 'ev-3'])
  assert.ok(failed.every((item) => !item.message.includes('consultationId')))
})

test('avisos SSE: formato, validacao e entrega somente aos assinantes da consulta', () => {
  assert.equal(
    formatSseMessage('segmentos.novos', { a: 1 }, '7'),
    'id: 7\nevent: segmentos.novos\ndata: {"a":1}\n\n'
  )
  assert.equal(parseConsultationEvent('nao e json'), null)
  assert.equal(parseConsultationEvent(JSON.stringify({ consultationId: 'c1' })), null)
  const parsed = parseConsultationEvent(JSON.stringify({
    consultationId: 'c1', userId: 'u1', type: 'bloco.recebido', data: { sequencia: 2 },
  }))
  assert.deepEqual(parsed?.data, { sequencia: 2 })

  const received: string[] = []
  const unsubscribe = consultationEventHub.subscribe('c1', (event) => received.push(event.type))
  consultationEventHub.dispatch({ consultationId: 'c2', userId: 'u1', type: 'bloco.recebido' })
  consultationEventHub.dispatch({ consultationId: 'c1', userId: 'u1', type: 'segmentos.novos' })
  unsubscribe()
  consultationEventHub.dispatch({ consultationId: 'c1', userId: 'u1', type: 'segmentos.novos' })
  assert.deepEqual(received, ['segmentos.novos'])
  assert.equal(consultationEventHub.subscriberCount('c1'), 0)
})

test('modo do worker e URL do banco', () => {
  assert.equal(workerModeFromEnv(undefined), 'embutido')
  assert.equal(workerModeFromEnv('SEPARADO'), 'separado')
  assert.equal(workerModeFromEnv('desligado'), 'desligado')
  assert.equal(workerModeFromEnv('qualquer'), 'embutido')

  const env = (value: Record<string, string>) => value as unknown as NodeJS.ProcessEnv
  // Dev: SQLite em backend/prisma/dev.db, com ou sem DATABASE_URL.
  assert.match(resolveDatabaseUrl(env({ NODE_ENV: 'test' })), /^file:.*prisma[\\/]dev\.db$/)
  assert.match(resolveDatabaseUrl(env({ DATABASE_URL: 'file:./dev.db' })), /^file:.*prisma[\\/]dev\.db$/)
  assert.equal(databaseKindFromUrl('file:./dev.db'), 'sqlite')
  // Prod: Postgres como veio.
  assert.equal(resolveDatabaseUrl(env({ DATABASE_URL: 'postgresql://a@b/c' })), 'postgresql://a@b/c')
  assert.equal(databaseKindFromUrl('postgres://a@b/c'), 'postgres')
  assert.throws(() => databaseKindFromUrl('mysql://a@b/c'), /invalida/)
  assert.throws(() => resolveDatabaseUrl(env({ NODE_ENV: 'production' })), /obrigatoria/)
  // Mesmo schema nos dois ambientes; só o provider muda.
  assert.match(sqliteSchemaFrom('datasource db {\n  provider = "postgresql"\n}'), /provider = "sqlite"/)
  assert.throws(() => sqliteSchemaFrom('datasource db { provider = "mysql" }'), /provider/)
})

test('preparacao do ambiente: nome do banco e URL de manutencao', async () => {
  const { databaseNameFromUrl, maintenanceUrl } = await import('../scripts/ensure-databases')
  assert.equal(databaseNameFromUrl('postgresql://pep:pep_dev@localhost:5432/pep_test'), 'pep_test')
  assert.equal(maintenanceUrl('postgresql://pep:pep_dev@localhost:5432/pep?schema=public'), 'postgresql://pep:pep_dev@localhost:5432/postgres?schema=public')
  assert.throws(() => databaseNameFromUrl('postgresql://a@b/pep";DROP'), /invalido/)
})
