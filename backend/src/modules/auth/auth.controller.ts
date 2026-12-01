import { FastifyReply, FastifyRequest } from 'fastify'
import { getPrisma } from '../../lib/prisma'
import {
  clearAuthCookie,
  hashPassword,
  sanitizeUser,
  setAuthCookie,
  signJwt,
  verifyPassword,
} from '../../lib/auth'
import { getDefaultSettingsPayload } from '../../lib/schedule'
import {
  InputValidationError,
  loginSchema,
  parseInput,
  registerSchema,
  validationErrorBody,
} from '../../lib/validation'
import {
  ensureBaseFormTemplatesForUser,
  ensureBaseSpecialties,
  GENERAL_CLINIC_SPECIALTY_CODE,
  migrateOwnedRecordsToDynamic,
} from '../../services/form-templates.service'

interface RegisterBody {
  email?: string
  password?: string
  name?: string
  suggestedName?: string
}

interface LoginBody {
  email?: string
  password?: string
}

function validateRegister(body: RegisterBody) {
  return parseInput(registerSchema, body)
}

export async function registerUser(
  req: FastifyRequest<{ Body: RegisterBody }>,
  reply: FastifyReply
) {
  try {
    const { email, password, name, suggestedName } = validateRegister(req.body || {})

    await ensureBaseSpecialties()

    const existing = await getPrisma().user.findUnique({ where: { email } })
    if (existing) {
      return reply.status(409).send({ error: 'Já existe um usuário com este e-mail' })
    }

    const passwordHash = await hashPassword(password)
    const user = await getPrisma().user.create({
      data: {
        email,
        passwordHash,
        name,
        suggestedName,
        schedules: {
          create: {
            title: 'Agenda principal',
            specialty: 'Clínica Geral',
            specialtyCode: GENERAL_CLINIC_SPECIALTY_CODE,
            status: 'ativa',
            ...getDefaultSettingsPayload(),
          },
        },
      },
      select: { id: true, email: true, name: true, suggestedName: true },
    })

    // O cadastro nao deve falhar por uma indisponibilidade transitória do seed;
    // a listagem de formularios repete esta operacao de forma idempotente.
    try {
      const templates = await ensureBaseFormTemplatesForUser(user.id)
      const generalTemplate = templates.find(
        (template) => template.specialtyCode === GENERAL_CLINIC_SPECIALTY_CODE
      )
      if (generalTemplate) {
        await getPrisma().schedule.updateMany({
          where: { userId: user.id, specialtyCode: GENERAL_CLINIC_SPECIALTY_CODE },
          data: { formTemplateId: generalTemplate.id },
        })
      }
    } catch (seedError) {
      console.error('[formularios] Nao foi possivel criar o preset inicial:', seedError)
    }

    const token = signJwt(user)
    setAuthCookie(reply, req, token)

    return reply.status(201).send({ user })
  } catch (error) {
    if (error instanceof InputValidationError) {
      return reply.status(400).send(validationErrorBody(error))
    }
    return reply.status(400).send({
      error: error instanceof Error ? error.message : 'Não foi possível cadastrar o usuário',
    })
  }
}

export async function loginUser(
  req: FastifyRequest<{ Body: LoginBody }>,
  reply: FastifyReply
) {
  let credentials
  try {
    credentials = parseInput(loginSchema, req.body)
  } catch (error) {
    if (error instanceof InputValidationError) {
      return reply.status(400).send(validationErrorBody(error))
    }
    throw error
  }
  const { email, password } = credentials

  const user = await getPrisma().user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, suggestedName: true, passwordHash: true },
  })

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return reply.status(401).send({ error: 'E-mail ou senha inválidos' })
  }

  try {
    await migrateOwnedRecordsToDynamic(user.id)
  } catch (migrationError) {
    console.error('[formularios] Nao foi possivel concluir a migracao automatica:', migrationError)
  }

  const token = signJwt(user)
  setAuthCookie(reply, req, token)

  return reply.send({ user: sanitizeUser(user) })
}

export async function getCurrentUser(req: FastifyRequest, reply: FastifyReply) {
  if (!req.authUser) {
    return reply.status(401).send({ error: 'Sessão não autenticada' })
  }

  return reply.send({ user: req.authUser })
}

export async function logoutUser(req: FastifyRequest, reply: FastifyReply) {
  clearAuthCookie(reply, req)
  return reply.send({ success: true })
}
