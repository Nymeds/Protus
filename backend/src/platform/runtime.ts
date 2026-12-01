import { getPrisma } from '../lib/prisma'
import { startConsultationEventListener } from './events/listener'
import { jobSender, registerJobHandlers, startJobQueue, stopJobQueue } from './jobs/queue'
import { JOB_TOPICS } from './jobs/topics'
import { publishPendingOutbox, startOutboxDispatcher } from './outbox/outbox'
import { handleInterpretConsultationJob } from '../modules/consultations/interpretation.job'
import {
  handleTranscribeAudioBlockJob,
  sweepStalledAudioBlocks,
} from '../modules/capture/audio-block.service'

/**
 * Modo do worker no processo da API:
 * - embutido (padrao): a API tambem despacha a outbox e executa as tarefas;
 * - separado: a API so escuta os avisos; rode `npm run worker` em outro processo;
 * - desligado: nada de tarefas (transcricao em blocos e interpretacao no servidor param).
 */
export type WorkerMode = 'embutido' | 'separado' | 'desligado'

export function workerModeFromEnv(value = process.env.JOBS_WORKER): WorkerMode {
  const normalized = (value || 'embutido').trim().toLowerCase()
  if (normalized === 'separado' || normalized === 'desligado') return normalized
  return 'embutido'
}

type Logger = { error: (payload: unknown, message?: string) => void; info?: (message: string) => void }

/** API: escuta os avisos do Postgres e entrega aos navegadores conectados por SSE. */
export function startApiBackground(logger: Logger) {
  const listener = startConsultationEventListener({
    onError: (error) => logger.error({ name: error instanceof Error ? error.name : 'Error' }, 'Falha na escuta de avisos'),
  })
  return { stop: () => listener.stop() }
}

/** Worker: fila pg-boss, despachante da outbox e varredura de blocos parados. */
export async function startWorkerBackground(logger: Logger) {
  const boss = await startJobQueue((error) => logger.error(
    { name: error instanceof Error ? error.name : 'Error', message: error instanceof Error ? error.message : '' },
    'Falha na fila de tarefas'
  ))
  await registerJobHandlers(boss, {
    [JOB_TOPICS.transcribeAudioBlock]: handleTranscribeAudioBlockJob,
    [JOB_TOPICS.interpretConsultation]: handleInterpretConsultationJob,
  })
  const sender = jobSender(boss)
  const dispatcher = startOutboxDispatcher({
    publish: () => publishPendingOutbox(getPrisma(), sender),
    onError: (error) => logger.error({ name: error instanceof Error ? error.name : 'Error' }, 'Falha ao despachar a outbox'),
  })
  const sweep = setInterval(() => {
    void sweepStalledAudioBlocks().catch((error) => logger.error(
      { name: error instanceof Error ? error.name : 'Error' },
      'Falha na varredura de blocos de audio'
    ))
  }, 15_000)
  sweep.unref?.()

  return {
    stop: async () => {
      clearInterval(sweep)
      dispatcher.stop()
      await stopJobQueue()
    },
  }
}
