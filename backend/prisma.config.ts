import fs from 'node:fs'
import path from 'node:path'
import dotenv from 'dotenv'
import { defineConfig } from 'prisma/config'
import {
  absoluteSqliteUrl,
  databaseKindFromUrl,
  DEFAULT_SQLITE_URL,
  sqliteSchemaFrom,
} from './src/lib/database-url'

// Mesma ordem do app (src/app.ts): o .env da raiz como base e o backend/.env por cima.
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true })
dotenv.config({ path: path.resolve(__dirname, '.env'), override: true, quiet: true })

const POSTGRES_SCHEMA = path.join(__dirname, 'prisma', 'schema.prisma')

/**
 * Um schema só (prisma/schema.prisma, Postgres). Quando DATABASE_URL e file: (ambiente
 * de dev), todo comando do Prisma (generate, db push, studio) usa uma copia SQLite gerada
 * aqui, em prisma/sqlite/schema.prisma (fora do git).
 */
function schemaForEnvironment() {
  const url = process.env.DATABASE_URL?.trim() || DEFAULT_SQLITE_URL
  if (databaseKindFromUrl(url) === 'postgres') return POSTGRES_SCHEMA

  const directory = path.join(__dirname, 'prisma', 'sqlite')
  const target = path.join(directory, 'schema.prisma')
  const content = sqliteSchemaFrom(fs.readFileSync(POSTGRES_SCHEMA, 'utf8'))
  fs.mkdirSync(directory, { recursive: true })
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== content) {
    fs.writeFileSync(target, content)
  }
  // O caminho do arquivo SQLite fica absoluto (backend/prisma/dev.db), igual ao do app,
  // e nao relativo a pasta da copia do schema.
  process.env.DATABASE_URL = absoluteSqliteUrl(url)
  return target
}

export default defineConfig({
  schema: schemaForEnvironment(),
})
