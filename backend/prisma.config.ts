import path from 'node:path'
import dotenv from 'dotenv'
import { defineConfig } from 'prisma/config'

// Mesma ordem do app (src/app.ts): o .env da raiz como base e o backend/.env por cima.
// Sem isto, o CLI do Prisma (db push, generate, studio) so enxergaria o backend/.env.
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true })
dotenv.config({ path: path.resolve(__dirname, '.env'), override: true, quiet: true })

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
})
