import path from 'path'

/**
 * Dois ambientes, um schema só (prisma/schema.prisma):
 * - dev: SQLite em arquivo (DATABASE_URL=file:...), schema aplicado com `db push`, fila e
 *   avisos dentro do próprio processo. Não precisa de Docker nem de Postgres.
 * - prod: Postgres 16 (DATABASE_URL=postgresql://...), migrações versionadas, pg-boss e
 *   avisos por LISTEN/NOTIFY. Sobe com Docker (scripts/bootstrap.sh).
 *
 * O tipo do banco sai da própria DATABASE_URL.
 */
export type DatabaseKind = 'sqlite' | 'postgres'

/** backend/prisma: caminhos relativos de file: são ancorados aqui (CLI e app iguais). */
export const PRISMA_DIR = path.resolve(__dirname, '../../prisma')

export const DEFAULT_SQLITE_URL = 'file:./dev.db'

export function databaseKindFromUrl(url: string): DatabaseKind {
  const value = url.trim()
  if (value.startsWith('file:')) return 'sqlite'
  if (/^postgres(ql)?:\/\//.test(value)) return 'postgres'
  throw new Error(
    'DATABASE_URL invalida: use file:./dev.db (dev, SQLite) ou postgresql://... (prod, Postgres)'
  )
}

/** URL efetiva: sem DATABASE_URL, o dev usa o SQLite em backend/prisma/dev.db. */
export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.DATABASE_URL?.trim()
  if (!fromEnv) {
    if (env.NODE_ENV === 'production') throw new Error('DATABASE_URL e obrigatoria em producao')
    return absoluteSqliteUrl(DEFAULT_SQLITE_URL)
  }
  return databaseKindFromUrl(fromEnv) === 'sqlite' ? absoluteSqliteUrl(fromEnv) : fromEnv
}

export function absoluteSqliteUrl(url: string) {
  const filePath = url.slice('file:'.length)
  return `file:${path.isAbsolute(filePath) ? filePath : path.resolve(PRISMA_DIR, filePath)}`
}

export function databaseKind(env: NodeJS.ProcessEnv = process.env): DatabaseKind {
  return databaseKindFromUrl(resolveDatabaseUrl(env))
}

/** Schema do Postgres reescrito para SQLite (o único ponto que muda é o provider). */
export function sqliteSchemaFrom(postgresSchema: string) {
  const converted = postgresSchema.replace(/provider\s*=\s*"postgresql"/, 'provider = "sqlite"')
  if (converted === postgresSchema) {
    throw new Error('schema.prisma sem provider "postgresql": nao foi possivel gerar a versao SQLite')
  }
  return (
    '// ARQUIVO GERADO por prisma.config.ts a partir de prisma/schema.prisma. Nao edite.\n' +
    converted
  )
}
