/**
 * Teste de integracao da etapa 4 contra um Postgres de verdade (TEST_DATABASE_URL,
 * banco pep_test criado pelo docker-compose). Cobre: migracoes, blocos de audio com
 * hash e ordem, outbox publicada no pg-boss e avisos por LISTEN/NOTIFY.
 *
 * Uso: `npm run db:up` e depois `npm run test:integracao --workspace=backend`.
 * A transcricao usa um fornecedor falso: nenhuma chamada sai para a OpenAI.
 */
import assert from 'node:assert/strict'
import { after, before, mock, test } from 'node:test'
import { execSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import dotenv from 'dotenv'

dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true })
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://pep:pep_dev@localhost:5432/pep_test'
process.env.DATABASE_URL = TEST_DATABASE_URL

import { getPrisma, disconnectPrisma } from '../lib/prisma'
import { aiProviders } from '../services/ai/providers'
import { sha256Hex } from '../modules/capture/audio-blocks'
import {
  AudioBlockConflictError,
  appendReadyAudioBlocks,
  handleTranscribeAudioBlockJob,
  receiveAudioBlock,
} from '../modules/capture/audio-block.service'
import { jobSender, startJobQueue, stopJobQueue } from '../platform/jobs/queue'
import { publishPendingOutbox } from '../platform/outbox/outbox'
import { JOB_TOPICS } from '../platform/jobs/topics'
import { startConsultationEventListener } from '../platform/events/listener'
import {
  consultationEventHub,
  publishConsultationEvent,
  type ConsultationEvent,
} from '../platform/events/consultation-events'

const UPLOADS_BLOCKS = path.resolve(__dirname, '../../uploads/audio/blocos')
let consultationId = ''
let userId = ''

before(async () => {
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', {
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
  })
  const prisma = getPrisma()
  const user = await prisma.user.create({
    data: { email: 'integracao@protus.local', passwordHash: 'x', name: 'Teste', suggestedName: 'Teste' },
  })
  const patient = await prisma.patient.create({ data: { userId: user.id, name: 'Paciente Ficticio' } })
  // Sem formulario dinamico pinado: o consentimento por participante nao se aplica
  // e o teste foca na captura.
  const consultation = await prisma.consultation.create({
    data: { userId: user.id, patientId: patient.id, status: 'em_consulta', startedAt: new Date(Date.now() - 60_000) },
  })
  userId = user.id
  consultationId = consultation.id
})

after(async () => {
  await stopJobQueue()
  await rm(path.join(UPLOADS_BLOCKS, consultationId), { recursive: true, force: true })
  await disconnectPrisma()
})

const SESSION_STARTED_AT = new Date(Date.now() - 30_000)

function metadata(sequence: number, audio: Buffer) {
  return {
    captureSessionId: 'cap-integracao-1',
    sessionStartedAt: SESSION_STARTED_AT,
    sequence,
    startOffsetMs: (sequence - 1) * 5_000,
    durationMs: 5_000,
    sha256: sha256Hex(audio),
    mimeType: 'audio/webm',
  }
}

test('blocos chegam fora de ordem, viram transcricao em ordem e geram tarefas na outbox', async (t) => {
  const speech = mock.method(aiProviders, 'speech', () => ({
    name: 'falso',
    transcribe: async ({ audio }: { audio: Buffer }) => ({ model: 'falso', text: `fala ${audio.toString()}` }),
  }))
  t.after(() => speech.mock.restore())

  const second = Buffer.from('dois')
  const first = Buffer.from('um')
  const base = { consultationId, userId, consultationStartedAt: null }
  const received2 = await receiveAudioBlock({ ...base, metadata: metadata(2, second), audio: second })
  const received1 = await receiveAudioBlock({ ...base, metadata: metadata(1, first), audio: first })
  assert.equal(received2.duplicate, false)

  // Reenvio identico e idempotente; conteudo diferente na mesma posicao e conflito.
  const again = await receiveAudioBlock({ ...base, metadata: metadata(1, first), audio: first })
  assert.equal(again.duplicate, true)
  const other = Buffer.from('outro')
  await assert.rejects(
    receiveAudioBlock({ ...base, metadata: { ...metadata(1, other) }, audio: other }),
    AudioBlockConflictError
  )

  const context = { id: 'job', retryCount: 0, retryLimit: 3 }
  const payload = (blockId: string) => ({ blockId, consultationId, userId })
  await handleTranscribeAudioBlockJob(payload(received2.block.id), context)
  assert.equal(await getPrisma().consultationTranscriptSegment.count({ where: { consultationId } }), 0)

  await handleTranscribeAudioBlockJob(payload(received1.block.id), context)
  const segments = await getPrisma().consultationTranscriptSegment.findMany({
    where: { consultationId },
    orderBy: { sequence: 'asc' },
  })
  assert.deepEqual(segments.map((segment) => segment.text), ['fala um', 'fala dois'])
  assert.ok(segments.every((segment) => segment.source === 'bloco_audio'))

  // Repetir a anexacao nao duplica nada.
  assert.deepEqual(await appendReadyAudioBlocks(consultationId, userId), [])
  const blocks = await getPrisma().audioBlock.findMany({ where: { consultationId } })
  assert.ok(blocks.every((block) => block.appendedAt && block.segmentId && block.transcriptText === null))

  const outbox = await getPrisma().outboxEvent.findMany({ where: { aggregateId: consultationId } })
  assert.equal(outbox.filter((event) => event.topic === JOB_TOPICS.transcribeAudioBlock).length, 2)
  assert.equal(outbox.filter((event) => event.topic === JOB_TOPICS.interpretConsultation).length, 2)
})

test('outbox publica no pg-boss uma vez e coalesce a interpretacao por consulta', async () => {
  const boss = await startJobQueue()
  const result = await publishPendingOutbox(getPrisma(), jobSender(boss))
  assert.equal(result.failed, 0)
  assert.equal(result.published, 4)
  assert.equal(
    await getPrisma().outboxEvent.count({ where: { aggregateId: consultationId, publishedAt: null } }),
    0
  )
  const again = await publishPendingOutbox(getPrisma(), jobSender(boss))
  assert.deepEqual(again, { published: 0, failed: 0 })

  const queued = await boss.getQueueSize(JOB_TOPICS.interpretConsultation)
  assert.equal(queued, 1)
  assert.equal(await boss.getQueueSize(JOB_TOPICS.transcribeAudioBlock), 2)
})

test('avisos atravessam o Postgres (NOTIFY/LISTEN) ate os assinantes da consulta', async () => {
  const listener = startConsultationEventListener()
  try {
    await new Promise((resolve) => setTimeout(resolve, 500))
    const received = new Promise<ConsultationEvent>((resolve) => {
      const unsubscribe = consultationEventHub.subscribe(consultationId, (event) => {
        unsubscribe()
        resolve(event)
      })
    })
    await publishConsultationEvent({ consultationId, userId, type: 'segmentos.novos', data: { quantidade: 2 } })
    const event = await Promise.race([
      received,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('aviso nao chegou')), 5_000)),
    ])
    assert.equal(event.type, 'segmentos.novos')
    assert.deepEqual(event.data, { quantidade: 2 })
  } finally {
    await listener.stop()
  }
})
