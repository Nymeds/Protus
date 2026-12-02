import Fastify from 'fastify'
import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import path from 'path'
import dotenv from 'dotenv'
import { clearAuthCookie, getTokenFromRequest, verifyJwt } from './lib/auth'
import { getPrisma } from './lib/prisma'
import { InputValidationError, validationErrorBody } from './lib/validation'
import { authRoutes } from './modules/auth/auth.routes'
import { patientsRoutes } from './modules/patients/patients.routes'
import { consultationsRoutes } from './modules/consultations/consultations.routes'
import { scheduleRoutes } from './modules/schedule/schedule.routes'
import { formTemplatesRoutes } from './modules/forms/form-templates.routes'
import { retentionRoutes } from './modules/retention/retention.routes'
import { captureRoutes } from './modules/capture/capture.routes'

// Carrega a raiz como defaults e o backend/.env por cima (tem prioridade)
dotenv.config({ path: path.resolve(__dirname, '../../.env') })
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true })

const PUBLIC_ROUTES = new Set([
  'GET:/health',
  'POST:/api/auth/login',
  'POST:/api/auth/register',
])

/**
 * Fora de produção, aceita a tela aberta por 127.0.0.1 ou pelo IP da rede local (ex.: o
 * endereço "Network" que o Next mostra), desde que na mesma porta de uma origem do FRONTEND_URL.
 */
export function isDevNetworkOrigin(origin: string, allowedOrigins: string[], env = process.env) {
  if (env.NODE_ENV === 'production') return false
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:') return false
    const host = url.hostname
    const localHost =
      host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ||
      /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    if (!localHost) return false
    return allowedOrigins.some((allowed) => {
      try {
        return new URL(allowed).port === url.port
      } catch {
        return false
      }
    })
  } catch {
    return false
  }
}

export function buildServer() {
  const server = Fastify({
    routerOptions: {
      ignoreTrailingSlash: true,
    },
    logger: {
      transport: {
        target: 'pino-pretty',
        options: { colorize: true },
      },
    },
  })

  // Aceita POST com corpo vazio mesmo com Content-Type: application/json
  server.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    if (!body || (body as string).trim() === '') return done(null, {})
    try {
      done(null, JSON.parse(body as string))
    } catch (err) {
      done(err as Error, undefined)
    }
  })

  server.register(cors, {
    origin: (origin, callback) => {
      const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:3001')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)

      if (!origin || allowedOrigins.includes(origin) || isDevNetworkOrigin(origin, allowedOrigins)) {
        callback(null, true)
        return
      }

      callback(new Error('Origem não permitida pelo CORS'), false)
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    exposedHeaders: ['x-request-id'],
  })

  server.register(multipart, {
    limits: { fileSize: 100 * 1024 * 1024 },
  })

  server.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id)
    if (request.method === 'OPTIONS') return

    const pathname = new URL(request.raw.url || '/', 'http://localhost').pathname
    if (pathname.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store, private')
      reply.header('Pragma', 'no-cache')
      reply.header('Vary', 'Cookie')
    }
    if (PUBLIC_ROUTES.has(`${request.method}:${pathname}`)) return

    const token = getTokenFromRequest(request)
    if (!token) {
      clearAuthCookie(reply, request)
      return reply.status(401).send({ error: 'Sessão expirada ou não autenticada' })
    }

    const payload = verifyJwt(token)
    if (!payload) {
      clearAuthCookie(reply, request)
      return reply.status(401).send({ error: 'Token inválido ou expirado' })
    }

    const user = await getPrisma().user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, name: true, suggestedName: true },
    })

    if (!user) {
      clearAuthCookie(reply, request)
      return reply.status(401).send({ error: 'Usuário autenticado não encontrado' })
    }

    request.authUser = user
  })

  server.register(authRoutes, { prefix: '/api/auth' })
  server.register(patientsRoutes, { prefix: '/api/patients' })
  server.register(consultationsRoutes, { prefix: '/api/consultations' })
  server.register(captureRoutes, { prefix: '/api/consultations' })
  server.register(scheduleRoutes, { prefix: '/api/schedule' })
  server.register(formTemplatesRoutes, { prefix: '/api/form-templates' })
  server.register(retentionRoutes, { prefix: '/api/settings/retention' })

  server.setErrorHandler((error, request, reply) => {
    if (error instanceof InputValidationError) {
      return reply.status(400).send({ ...validationErrorBody(error), requestId: request.id })
    }
    const normalizedError = error instanceof Error ? error : new Error('Erro interno')
    const candidateStatus = typeof error === 'object' && error && 'statusCode' in error
      ? Number((error as { statusCode?: unknown }).statusCode)
      : 500
    const statusCode = Number.isInteger(candidateStatus) && candidateStatus >= 400 ? candidateStatus : 500
    request.log.error({ requestId: request.id, name: normalizedError.name, statusCode }, 'Falha na requisicao')
    return reply.status(statusCode).send({
      error: statusCode >= 500 ? 'Não foi possível concluir a operação' : normalizedError.message,
      code: statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
      requestId: request.id,
    })
  })

  server.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }))

  return server
}
