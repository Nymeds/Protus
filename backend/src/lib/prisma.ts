import { PrismaClient } from '@prisma/client'
import { databaseKind, resolveDatabaseUrl } from './database-url'

export { databaseKind, resolveDatabaseUrl } from './database-url'

let _prisma: PrismaClient | null = null

export function getPrisma(): PrismaClient {
  if (!_prisma) {
    _prisma = new PrismaClient({
      datasources: { db: { url: resolveDatabaseUrl() } },
    })
  }
  return _prisma
}

/** O banco desta execução é o SQLite do ambiente de desenvolvimento? */
export function isSqliteDatabase() {
  return databaseKind() === 'sqlite'
}

export async function disconnectPrisma() {
  if (_prisma) {
    await _prisma.$disconnect()
    _prisma = null
  }
}
