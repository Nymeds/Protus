import { PrismaClient } from '@prisma/client'

/**
 * URL padrão do Postgres local criado pelo docker-compose.yml da raiz. Só vale para
 * desenvolvimento: em produção DATABASE_URL é obrigatória.
 */
export const DEV_DATABASE_URL = 'postgresql://pep:pep_dev@localhost:5432/pep'

export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.DATABASE_URL?.trim()
  if (fromEnv?.startsWith('file:')) {
    throw new Error(
      'DATABASE_URL ainda aponta para o SQLite (file:...). O projeto usa Postgres 16: ' +
      'rode `npm run db:up` e copie DATABASE_URL do .env.EXAMPLE.'
    )
  }
  if (fromEnv) return fromEnv
  if (env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL e obrigatoria em producao')
  }
  return DEV_DATABASE_URL
}

let _prisma: PrismaClient | null = null

export function getPrisma(): PrismaClient {
  if (!_prisma) {
    _prisma = new PrismaClient({
      datasources: { db: { url: resolveDatabaseUrl() } },
    })
  }
  return _prisma
}

export async function disconnectPrisma() {
  if (_prisma) {
    await _prisma.$disconnect()
    _prisma = null
  }
}
