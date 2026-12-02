import path from 'path'
import dotenv from 'dotenv'

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true })
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true, quiet: true })

import { startWorkerBackground } from './platform/runtime'
import { disconnectPrisma, isSqliteDatabase } from './lib/prisma'

/**
 * Worker separado (`npm run worker`): mesmo codigo da API, sem HTTP. Use com
 * JOBS_WORKER=separado na API. Pode haver mais de um worker ao mesmo tempo.
 */
const logger = {
  error: (payload: unknown, message?: string) => console.error(`[worker] ${message || 'Erro'}`, payload),
}

async function main() {
  if (isSqliteDatabase()) {
    throw new Error('o worker separado exige Postgres. No dev (SQLite) ele ja roda dentro de `npm run dev`.')
  }
  const worker = await startWorkerBackground(logger)
  console.log('[worker] Fila de tarefas em execucao')
  const shutdown = async () => {
    await worker.stop()
    await disconnectPrisma()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

main().catch((error) => {
  console.error('[worker] Falha ao iniciar:', error instanceof Error ? error.message : error)
  process.exit(1)
})
