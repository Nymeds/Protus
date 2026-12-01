/**
 * Garante que os bancos de DATABASE_URL e TEST_DATABASE_URL existem no servidor
 * Postgres. Cria so os que faltam; rodar de novo nao muda nada.
 *
 * Usado por scripts/bootstrap.sh. Uso direto: `npx tsx src/scripts/ensure-databases.ts`.
 */
import path from 'path'
import dotenv from 'dotenv'
import { Client } from 'pg'

dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true })
dotenv.config({ path: path.resolve(__dirname, '../../.env'), override: true, quiet: true })

/** Nome do banco a partir da URL, so com caracteres seguros para CREATE DATABASE. */
export function databaseNameFromUrl(url: string) {
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''))
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(name)) {
    throw new Error(`Nome de banco invalido na URL: "${name}"`)
  }
  return name
}

/** Mesma URL apontando para o banco de manutencao `postgres`. */
export function maintenanceUrl(url: string) {
  const parsed = new URL(url)
  parsed.pathname = '/postgres'
  return parsed.toString()
}

async function ensureDatabase(url: string) {
  const name = databaseNameFromUrl(url)
  const client = new Client({ connectionString: maintenanceUrl(url) })
  await client.connect()
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])
    if (existing.rowCount) {
      console.log(`  ✓ banco ${name} ja existe`)
      return
    }
    await client.query(`CREATE DATABASE "${name}"`)
    console.log(`  + banco ${name} criado`)
  } finally {
    await client.end()
  }
}

async function main() {
  const urls = [process.env.DATABASE_URL, process.env.TEST_DATABASE_URL]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value && value.startsWith('postgres')))
  if (!urls.length) throw new Error('DATABASE_URL nao configurada')
  for (const url of new Set(urls)) await ensureDatabase(url)
}

if (require.main === module) {
  main().catch((error) => {
    console.error('  ✗ nao foi possivel garantir os bancos:', error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
