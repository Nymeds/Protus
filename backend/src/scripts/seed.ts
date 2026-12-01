/**
 * Seed de desenvolvimento: recria um usuário de demonstração com agenda, formulário
 * publicado, pacientes fictícios e duas consultas aguardando atendimento hoje.
 *
 * Idempotente: rodar de novo não duplica nada. Todos os dados são fictícios.
 * Uso: `npm run db:seed` (da raiz ou de backend/).
 */
import path from 'path'
import dotenv from 'dotenv'

dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true })
dotenv.config({ path: path.resolve(__dirname, '../../.env'), override: true, quiet: true })

import { getPrisma, disconnectPrisma } from '../lib/prisma'
import { hashPassword } from '../lib/auth'
import { getDefaultSettingsPayload, CONSULTATION_STATUS } from '../lib/schedule'
import {
  GENERAL_CLINIC_SPECIALTY_CODE,
  ensureBaseFormTemplatesForUser,
  ensureBaseSpecialties,
  resolvePublishedVersionForSchedule,
} from '../services/form-templates.service'

export const SEED_DEMO_EMAIL = 'demo@protus.local'

const PATIENTS = [
  { name: 'Ana Beatriz Moreira', birthDate: '1988-04-12', sex: 'Feminino', phone: '11987650001' },
  { name: 'Carlos Eduardo Lima', birthDate: '1975-09-30', sex: 'Masculino', phone: '11987650002' },
  { name: 'Joana Ferreira Souza', birthDate: '2001-01-22', sex: 'Feminino', phone: '11987650003' },
]

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('O seed de demonstracao nao roda em producao')
  }
  const email = (process.env.SEED_DEMO_EMAIL || SEED_DEMO_EMAIL).trim().toLowerCase()
  const password = process.env.SEED_DEMO_PASSWORD?.trim()
  if (!password || password.length < 8) {
    throw new Error('Defina SEED_DEMO_PASSWORD (8+ caracteres) no .env para criar o usuario de demonstracao')
  }

  const prisma = getPrisma()
  await ensureBaseSpecialties()

  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      passwordHash: await hashPassword(password),
      name: 'Profissional de Demonstração',
      suggestedName: 'Dra. Demo',
    },
    update: {},
  })

  const templates = await ensureBaseFormTemplatesForUser(user.id)
  const generalTemplate = templates.find(
    (template) => template.specialtyCode === GENERAL_CLINIC_SPECIALTY_CODE
  )

  let agenda = await prisma.schedule.findFirst({
    where: { userId: user.id, specialtyCode: GENERAL_CLINIC_SPECIALTY_CODE },
  })
  if (!agenda) {
    agenda = await prisma.schedule.create({
      data: {
        userId: user.id,
        title: 'Agenda principal',
        specialty: 'Clínica Geral',
        specialtyCode: GENERAL_CLINIC_SPECIALTY_CODE,
        status: 'ativa',
        formTemplateId: generalTemplate?.id || null,
        ...getDefaultSettingsPayload(),
      },
    })
  }

  const patients = []
  for (const data of PATIENTS) {
    const existing = await prisma.patient.findFirst({ where: { userId: user.id, name: data.name } })
    patients.push(existing || await prisma.patient.create({ data: { ...data, userId: user.id } }))
  }

  const pinned = await resolvePublishedVersionForSchedule({
    userId: user.id,
    specialtyCode: agenda.specialtyCode,
    formTemplateId: agenda.formTemplateId,
  })
  const existingConsultations = await prisma.consultation.count({ where: { userId: user.id } })
  if (pinned && existingConsultations === 0) {
    const today = new Date()
    for (const [index, patient] of patients.slice(0, 2).entries()) {
      const scheduledAt = new Date(today)
      scheduledAt.setHours(9 + index, 0, 0, 0)
      await prisma.consultation.create({
        data: {
          userId: user.id,
          patientId: patient.id,
          scheduleId: agenda.id,
          specialtyCode: agenda.specialtyCode,
          formMode: 'dynamic',
          formTemplateVersionId: pinned.version.id,
          formDefinitionSnapshot: pinned.version.definitionJson,
          formPinnedAt: new Date(),
          status: CONSULTATION_STATUS.WAITING,
          scheduledAt,
          appointmentEvents: {
            create: { operation: 'book', scheduledAt, status: CONSULTATION_STATUS.WAITING },
          },
        },
      })
    }
  }

  console.log(`Seed concluido: ${email} (${patients.length} pacientes ficticios).`)
}

main()
  .catch((error) => {
    console.error('[seed] Falha:', error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => disconnectPrisma())
