/**
 * Pipeline do ambiente de dev, rodada por `npm run dev` antes de subir os servidores
 * (também sozinha: `npm run ambiente:dev`). Idempotente e sem Docker:
 *
 *   1. .env e frontend/.env.local (cria a partir dos exemplos se faltarem)
 *   2. Prisma Client do tipo certo (SQLite no dev, Postgres no prod); só gera se mudou
 *   3. schema no banco: `db push` no SQLite (estrutura sem migrações), `migrate deploy` no Postgres
 *   4. seed de demonstração (não duplica)
 */
import { spawnSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import dotenv from 'dotenv'

const BACKEND_DIR = path.resolve(__dirname, '../..')
const ROOT_DIR = path.resolve(BACKEND_DIR, '..')

function copyIfMissing(target: string, example: string, label: string) {
  if (fs.existsSync(target)) {
    console.log(`  ✓ ${label} já existe`)
    return
  }
  fs.copyFileSync(example, target)
  console.log(`  + ${label} criado a partir do exemplo`)
}

copyIfMissing(path.join(ROOT_DIR, '.env'), path.join(ROOT_DIR, '.env.EXAMPLE'), '.env')
copyIfMissing(
  path.join(ROOT_DIR, 'frontend', '.env.local'),
  path.join(ROOT_DIR, 'frontend', '.env.example'),
  'frontend/.env.local'
)
dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true })
dotenv.config({ path: path.join(BACKEND_DIR, '.env'), override: true, quiet: true })

// Importado depois do dotenv: a escolha do banco depende de DATABASE_URL.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { databaseKind, sqliteSchemaFrom } = require('../lib/database-url') as typeof import('../lib/database-url')

function run(label: string, args: string[], options: { allowFailure?: boolean } = {}) {
  const result = spawnSync('npx', args, {
    cwd: BACKEND_DIR,
    stdio: 'pipe',
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: process.env,
  })
  if (result.status !== 0 && !options.allowFailure) {
    const output = `${result.stdout || ''}${result.stderr || ''}`.trim().split('\n').slice(-25).join('\n')
    console.error(`  ✗ ${label}\n${output.replace(/^/gm, '    ')}`)
    process.exit(1)
  }
  return result
}

/** Schema sem comentários nem espaços, para comparar o que o Prisma copiou com a fonte. */
export function normalizeSchema(content: string) {
  return content
    .split(/\r?\n/)
    .map((line) => line.replace(/\/\/.*$/, '').trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * Schema do Prisma Client já gerado em node_modules (ou null se não houver). Comparar só o
 * provider não basta: um client de um schema antigo (sem modelos novos) passaria na checagem
 * e o app quebraria com `prisma.<modelo>` indefinido.
 */
export function generatedClientSchema(searchFrom = ROOT_DIR): string | null {
  for (const base of [path.join(searchFrom, 'node_modules'), path.join(BACKEND_DIR, 'node_modules')]) {
    const schema = path.join(base, '.prisma', 'client', 'schema.prisma')
    if (fs.existsSync(schema)) return fs.readFileSync(schema, 'utf8')
  }
  return null
}

/** Schema que o client deveria refletir: a cópia SQLite no dev, o original no Postgres. */
function expectedSchema(kind: 'sqlite' | 'postgres') {
  const source = fs.readFileSync(path.join(BACKEND_DIR, 'prisma', 'schema.prisma'), 'utf8')
  return kind === 'sqlite' ? sqliteSchemaFrom(source) : source
}

function main() {
  const kind = databaseKind()
  const expectedProvider = kind === 'sqlite' ? 'sqlite' : 'postgresql'
  console.log(kind === 'sqlite'
    ? '  ✓ ambiente de dev: SQLite em backend/prisma/dev.db (sem Docker)'
    : '  ✓ banco Postgres (DATABASE_URL); o ambiente com Docker sobe por scripts/bootstrap.sh')

  const generated = generatedClientSchema()
  if (generated && normalizeSchema(generated) === normalizeSchema(expectedSchema(kind))) {
    console.log(`  ✓ Prisma Client já gerado para ${expectedProvider} e em dia com o schema`)
  } else {
    run('prisma generate', ['prisma', 'generate'])
    console.log(`  + Prisma Client gerado para ${expectedProvider}`)
  }

  if (kind === 'sqlite') {
    const push = run('prisma db push', ['prisma', 'db', 'push', '--skip-generate'], { allowFailure: true })
    const output = `${push.stdout || ''}${push.stderr || ''}`
    if (push.status !== 0) {
      console.error('  ✗ o schema não pôde ser aplicado ao SQLite sem perder dados.')
      console.error(output.trim().split('\n').slice(-15).join('\n').replace(/^/gm, '    '))
      console.error('    Os dados do dev.db são fictícios: `npm run db:reset:dev` apaga e recria com a seed.')
      process.exit(1)
    }
    console.log(/already in sync/i.test(output) ? '  ✓ schema do SQLite em dia' : '  + schema aplicado ao SQLite')
  } else {
    run('prisma migrate deploy', ['prisma', 'migrate', 'deploy'])
    console.log('  ✓ migrações do Postgres em dia')
  }

  if (!process.env.SEED_DEMO_PASSWORD?.trim()) {
    console.log('  ! SEED_DEMO_PASSWORD vazia no .env: seed de demonstração pulada')
    return
  }
  run('seed', ['tsx', 'src/scripts/seed.ts'])
  console.log(`  ✓ seed de demonstração (${process.env.SEED_DEMO_EMAIL || 'demo@protus.local'})`)
}

if (require.main === module) {
  console.log('Preparando o banco…')
  main()
}
