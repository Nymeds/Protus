import { buildServer } from './app'
import { startRetentionWorker } from './services/retention.service'
import { hasSensitiveDataEncryption } from './services/sensitive-data.service'
import { startApiBackground, startWorkerBackground, workerModeFromEnv } from './platform/runtime'
import { disconnectPrisma, isSqliteDatabase } from './lib/prisma'

const server = buildServer()

const start = async () => {
  try {
    if (process.env.NODE_ENV === 'production' && !hasSensitiveDataEncryption()) {
      throw new Error('DATA_ENCRYPTION_KEY e obrigatoria em producao')
    }
    const port = Number(process.env.PORT) || 3000
    let stopRetentionWorker: () => void = () => undefined
    const stops: Array<() => Promise<void> | void> = []
    server.addHook('onClose', async () => {
      stopRetentionWorker()
      for (const stop of stops.reverse()) await stop()
      await disconnectPrisma()
    })

    const apiBackground = startApiBackground(server.log)
    stops.push(apiBackground.stop)
    let workerMode = workerModeFromEnv()
    if (isSqliteDatabase() && workerMode === 'separado') {
      // No SQLite (dev) os avisos só circulam dentro do processo: worker separado não avisaria a tela.
      server.log.warn('JOBS_WORKER=separado exige Postgres; no SQLite o worker roda embutido')
      workerMode = 'embutido'
    }
    if (workerMode === 'embutido') {
      const worker = await startWorkerBackground(server.log)
      stops.push(worker.stop)
    } else {
      server.log.info(`Worker ${workerMode}: a API nao executa tarefas em segundo plano`)
    }

    await server.listen({ port, host: '0.0.0.0' })
    stopRetentionWorker = startRetentionWorker((error) => {
      server.log.error(error, 'Falha no ciclo de retencao segura')
    })
    console.log(`\nBackend rodando em http://localhost:${port}\n`)
  } catch (err) {
    server.log.error(err)
    process.exit(1)
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void server.close().finally(() => process.exit(0))
  })
}

start()
