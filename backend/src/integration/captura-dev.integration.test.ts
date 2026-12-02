/**
 * Integração do ambiente de dev (SQLite, sem Docker): schema aplicado com db push,
 * blocos de áudio, outbox executada pelo executor local e avisos dentro do processo.
 *
 * Uso: `npm run ambiente:dev` (gera o Prisma Client para SQLite) e depois
 * `npm run test:integracao:dev --workspace=backend`. Usa um arquivo SQLite temporário,
 * sem tocar no dev.db. A transcrição usa um fornecedor falso.
 */
import assert from 'node:assert/strict'
import { after, before, mock, test } from 'node:test'
import { execSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const TEMP_DIR = mkdtempSync(path.join(tmpdir(), 'protus-dev-'))
process.env.DATABASE_URL = `file:${path.join(TEMP_DIR, 'integracao.db')}`

import { getPrisma, disconnectPrisma } from '../lib/prisma'
import { aiProviders } from '../services/ai/providers'
import { sha256Hex } from '../modules/capture/audio-blocks'
import { handleTranscribeAudioBlockJob, receiveAudioBlock } from '../modules/capture/audio-block.service'
import { createLocalJobRunner, prismaLocalOutboxStore } from '../platform/jobs/local-runner'
import { JOB_TOPICS } from '../platform/jobs/topics'
import { consultationEventHub, type ConsultationEvent } from '../platform/events/consultation-events'

const UPLOADS_BLOCKS = path.resolve(__dirname, '../../uploads/audio/blocos')
let consultationId = ''
let userId = ''

before(async () => {
  // Arquivo novo numa pasta temporária: um db push simples cria tudo.
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '../..'),
    env: { ...process.env },
    stdio: 'pipe',
    shell: process.platform === 'win32' ? 'cmd.exe' : undefined,
  })
  const prisma = getPrisma()
  const user = await prisma.user.create({
    data: { email: 'integracao-dev@protus.local', passwordHash: 'x', name: 'Teste', suggestedName: 'Teste' },
  })
  const patient = await prisma.patient.create({ data: { userId: user.id, name: 'Paciente Ficticio' } })
  const consultation = await prisma.consultation.create({
    data: { userId: user.id, patientId: patient.id, status: 'em_consulta', startedAt: new Date(Date.now() - 60_000) },
  })
  userId = user.id
  consultationId = consultation.id
})

after(async () => {
  rmSync(path.join(UPLOADS_BLOCKS, consultationId), { recursive: true, force: true })
  await disconnectPrisma()
  rmSync(TEMP_DIR, { recursive: true, force: true })
})

test('dev (SQLite): blocos viram transcrição em ordem pelo executor local, com aviso na tela', async (t) => {
  const speech = mock.method(aiProviders, 'speech', () => ({
    name: 'falso',
    transcribe: async ({ audio }: { audio: Buffer }) => ({ model: 'falso', text: `fala ${audio.toString()}` }),
  }))
  t.after(() => speech.mock.restore())

  const events: ConsultationEvent[] = []
  const unsubscribe = consultationEventHub.subscribe(consultationId, (event) => events.push(event))
  t.after(unsubscribe)

  const base = { consultationId, userId, consultationStartedAt: null }
  const sessionStartedAt = new Date(Date.now() - 30_000)
  for (const [sequence, text] of [[2, 'dois'], [1, 'um']] as const) {
    const audio = Buffer.from(text)
    await receiveAudioBlock({
      ...base,
      audio,
      metadata: {
        captureSessionId: 'cap-dev-1234',
        sessionStartedAt,
        sequence,
        startOffsetMs: (sequence - 1) * 5_000,
        durationMs: 5_000,
        sha256: sha256Hex(audio),
        mimeType: 'audio/webm',
      },
    })
  }

  const interpretations: string[] = []
  const runner = createLocalJobRunner({
    store: prismaLocalOutboxStore(getPrisma()),
    handlers: {
      [JOB_TOPICS.transcribeAudioBlock]: handleTranscribeAudioBlockJob,
      [JOB_TOPICS.interpretConsultation]: async (payload) => { interpretations.push(payload.consultationId) },
    },
  })
  assert.equal(await runner.drainTopic(JOB_TOPICS.transcribeAudioBlock), 2)
  await runner.drainTopic(JOB_TOPICS.interpretConsultation)

  const segments = await getPrisma().consultationTranscriptSegment.findMany({
    where: { consultationId },
    orderBy: { sequence: 'asc' },
  })
  assert.deepEqual(segments.map((segment) => segment.text), ['fala um', 'fala dois'])
  // Dois segmentos, uma rodada de interpretação (coalescida por consulta).
  assert.deepEqual(interpretations, [consultationId])
  assert.equal(await getPrisma().outboxEvent.count({ where: { publishedAt: null } }), 0)
  assert.ok(events.some((event) => event.type === 'segmentos.novos'))
  assert.ok(events.some((event) => event.type === 'bloco.recebido'))
})
