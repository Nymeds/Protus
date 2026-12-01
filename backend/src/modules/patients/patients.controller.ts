import { FastifyReply, FastifyRequest } from 'fastify'
import { Prisma } from '@prisma/client'
import { getPrisma } from '../../lib/prisma'
import { summarizeDynamicLongitudinalRecord } from '../../services/dynamic-longitudinal-summary.service'
import { parseFormDefinition } from '../../services/clinical-forms.service'
import { enqueueConsultationAudioFiles, processPendingAudioDeletions } from '../../services/retention.service'
import {
  InputValidationError,
  LIMITS,
  onlyDigits,
  parseInput,
  patientCreateSchema,
  patientUpdateSchema,
  validationErrorBody,
} from '../../lib/validation'

interface PatientsListQuery {
  search?: string
  query?: string
  cursor?: string
  limit?: string
  sort?: 'name_asc' | 'name_desc' | 'recent'
  filter?: 'all' | 'risk' | 'incomplete'
}

interface DuplicateQuery {
  cpf?: string
  name?: string
  birthDate?: string
}

interface PatientBody {
  name?: string
  socialName?: string | null
  cpf?: string | null
  rg?: string | null
  birthDate?: string | null
  sex?: string | null
  maritalStatus?: string | null
  phone?: string | null
  whatsapp?: string | null
  email?: string | null
  cep?: string | null
  address?: string | null
  addressNumber?: string | null
  neighborhood?: string | null
  city?: string | null
  state?: string | null
  emergencyContact?: string | null
  emergencyPhone?: string | null
  bloodType?: string | null
  allergies?: string | null
  chronicDiseases?: string | null
  notes?: string | null
  quickCreated?: boolean
}

function sendValidationError(reply: FastifyReply, error: unknown) {
  if (error instanceof InputValidationError) {
    reply.status(400).send(validationErrorBody(error))
    return true
  }
  return false
}

/** Busca por CPF/telefone ignora pontuacao, pois esses campos sao gravados so com digitos. */
function searchTerms(search: string) {
  const digits = onlyDigits(search)
  const looksNumeric = /^[\d.\-()\s/+]+$/.test(search) && digits.length >= 3
  return looksNumeric ? digits : search
}

async function findPatientByOwner(id: string, userId: string) {
  return getPrisma().patient.findFirst({
    where: { id, userId },
    include: {
      consultations: {
        orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
        include: { schedule: true },
      },
    },
  })
}

export async function listPatients(
  req: FastifyRequest<{ Querystring: PatientsListQuery }>,
  reply: FastifyReply
) {
  const rawSearch = (req.query?.query || req.query?.search)?.trim().slice(0, LIMITS.search.max)
  const search = rawSearch ? searchTerms(rawSearch) : ''
  const limit = Math.min(100, Math.max(10, Number(req.query?.limit) || 25))
  const offset = Math.max(0, Number(req.query?.cursor) || 0)
  const sort = req.query?.sort || 'name_asc'
  const filter = req.query?.filter || 'all'
  const conditions: Prisma.PatientWhereInput[] = []
  if (search) {
    conditions.push({
      OR: [
        { name: { contains: search } },
        { socialName: { contains: search } },
        { cpf: { contains: search } },
        { phone: { contains: search } },
      ],
    })
  }
  if (filter === 'risk') {
    conditions.push({ OR: [{ allergies: { not: null } }, { chronicDiseases: { not: null } }] })
  } else if (filter === 'incomplete') {
    conditions.push({ quickCreated: true })
  }

  const where: Prisma.PatientWhereInput = {
    userId: req.authUser!.id,
    ...(conditions.length ? { AND: conditions } : {}),
  }
  const orderBy: Prisma.PatientOrderByWithRelationInput[] = sort === 'recent'
    ? [{ updatedAt: 'desc' as const }]
    : [{ quickCreated: 'asc' as const }, { name: sort === 'name_desc' ? 'desc' as const : 'asc' as const }]

  const [patients, total] = await Promise.all([
    getPrisma().patient.findMany({
      where,
      skip: offset,
      take: limit,
      include: {
        consultations: {
          orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
          take: 1,
          select: {
            id: true,
            patientId: true,
            createdAt: true,
            scheduledAt: true,
            status: true,
            chiefComplaint: true,
            schedule: {
              select: { id: true, title: true, specialty: true },
            },
          },
        },
      },
      orderBy,
    }),
    getPrisma().patient.count({ where }),
  ])

  return reply.send({
    items: patients,
    total,
    nextCursor: offset + patients.length < total ? String(offset + patients.length) : null,
  })
}

export async function findPatientDuplicates(
  req: FastifyRequest<{ Querystring: DuplicateQuery }>,
  reply: FastifyReply
) {
  const cpf = onlyDigits(String(req.query?.cpf || '')).slice(0, 11)
  const name = String(req.query?.name || '').trim().slice(0, LIMITS.personName.max)
  const birthDate = String(req.query?.birthDate || '').trim().slice(0, 10)
  if (!cpf && name.length < 2) return reply.send({ matches: [] })

  const patients = await getPrisma().patient.findMany({
    where: {
      userId: req.authUser!.id,
      OR: [
        ...(cpf ? [{ cpf: { contains: cpf } }] : []),
        ...(name ? [{ name: { contains: name } }, { socialName: { contains: name } }] : []),
      ],
      ...(birthDate ? { birthDate } : {}),
    },
    take: 5,
    orderBy: { name: 'asc' },
  })
  return reply.send({ matches: patients })
}

async function buildDynamicLongitudinalRecords(patientId: string, userId: string) {
  const dynamicConsultations = await getPrisma().consultation.findMany({
    where: {
      patientId,
      userId,
      formMode: 'dynamic',
      status: 'finalizado',
    },
    orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
    include: {
      formTemplateVersion: true,
      consents: {
        where: { type: 'transcricao_ia' },
        orderBy: { recordedAt: 'desc' },
      },
      documents: {
        where: { kind: 'compartilhavel', deletedAt: null },
        include: { fieldValues: true },
      },
    },
  })

  const dynamicRecords = dynamicConsultations.flatMap((consultation) => {
    if (!consultation.consents[0]?.granted) return []
    let labels = new Map<string, string>()
    let allowedFieldIds = new Set<string>()
    try {
      const definition = parseFormDefinition(
        consultation.formDefinitionSnapshot || consultation.formTemplateVersion?.definitionJson || ''
      )
      const sharedFields = definition.documents
        .filter((document) => document.kind === 'compartilhavel')
        .flatMap((document) => document.tabs.flatMap((tab) =>
          tab.elements
            .filter((field) => field.type !== 'titulo' && field.type !== 'divisor')
            .map((field) => [field.id, field.label] as const)
        ))
      labels = new Map(sharedFields)
      allowedFieldIds = new Set(sharedFields.map(([fieldId]) => fieldId))
    } catch {
      // Uma versao antiga invalida nao deve derrubar o resumo das demais sessoes.
    }
    const sharedFields = consultation.documents.flatMap((document) =>
      document.fieldValues.flatMap((field) => {
        if (!allowedFieldIds.has(field.fieldId)) return []
        if (field.source === 'ia' && field.reviewStatus !== 'confirmado') return []
        let value: unknown
        try {
          value = JSON.parse(field.valueJson) as unknown
        } catch {
          return []
        }
        return [{
          id: field.fieldId,
          label: labels.get(field.fieldId) || field.fieldId,
          value,
          source: field.source,
          reviewStatus: field.reviewStatus,
        }]
      })
    )
    if (!sharedFields.length) return []
    return [{
      date: new Date(consultation.scheduledAt || consultation.createdAt).toLocaleDateString('pt-BR'),
      source: 'dynamic' as const,
      templateVersionId: consultation.formTemplateVersionId,
      sharedFields,
    }]
  })
  return dynamicRecords
}

export async function getPatient(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const patient = await findPatientByOwner(req.params.id, req.authUser!.id)
  if (!patient) return reply.status(404).send({ error: 'Paciente não encontrado' })
  return reply.send(patient)
}

export async function createPatient(
  req: FastifyRequest<{ Body: PatientBody }>,
  reply: FastifyReply
) {
  let body
  try {
    body = parseInput(patientCreateSchema, req.body)
  } catch (error) {
    if (sendValidationError(reply, error)) return reply
    throw error
  }

  if (body.cpf) {
    const duplicate = await getPrisma().patient.findFirst({
      where: { userId: req.authUser!.id, cpf: body.cpf },
      select: { id: true, name: true },
    })
    if (duplicate) {
      return reply.status(409).send({
        error: `Já existe um paciente com este CPF: ${duplicate.name}`,
        code: 'PATIENT_DUPLICATE_CPF',
      })
    }
  }

  const patient = await getPrisma().patient.create({
    data: {
      ...body,
      userId: req.authUser!.id,
      quickCreated: Boolean(body.quickCreated),
    },
  })

  return reply.status(201).send(patient)
}

export async function updatePatient(
  req: FastifyRequest<{ Params: { id: string }; Body: Partial<PatientBody> }>,
  reply: FastifyReply
) {
  const existing = await getPrisma().patient.findFirst({
    where: { id: req.params.id, userId: req.authUser!.id },
    select: { id: true },
  })

  if (!existing) return reply.status(404).send({ error: 'Paciente não encontrado' })

  let body
  try {
    body = parseInput(patientUpdateSchema, req.body)
  } catch (error) {
    if (sendValidationError(reply, error)) return reply
    throw error
  }

  if (body.cpf) {
    const duplicate = await getPrisma().patient.findFirst({
      where: { userId: req.authUser!.id, cpf: body.cpf, id: { not: existing.id } },
      select: { id: true, name: true },
    })
    if (duplicate) {
      return reply.status(409).send({
        error: `Já existe um paciente com este CPF: ${duplicate.name}`,
        code: 'PATIENT_DUPLICATE_CPF',
      })
    }
  }

  const patient = await getPrisma().patient.update({
    where: { id: existing.id },
    data: body,
  })

  return reply.send(patient)
}

export async function deletePatient(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const existing = await getPrisma().patient.findFirst({
    where: { id: req.params.id, userId: req.authUser!.id },
    select: { id: true },
  })

  if (!existing) return reply.status(404).send({ error: 'Paciente não encontrado' })

  const retainedDynamicDocuments = await getPrisma().consultationDocument.count({
    where: {
      consultation: {
        patientId: existing.id,
        userId: req.authUser!.id,
        formMode: 'dynamic',
      },
      deletedAt: null,
      OR: [
        { legalHold: true },
        { deleteAt: null },
        { deleteAt: { gt: new Date() } },
      ],
    },
  })
  if (retainedDynamicDocuments > 0) {
    return reply.status(409).send({
      error: 'O paciente possui documentos dinâmicos dentro do prazo de retenção e não pode ser excluído',
    })
  }

  await getPrisma().$transaction(async (tx) => {
    // Os arquivos de audio nao somem com o cascade do banco: entram na fila duravel
    // de exclusao na mesma transacao.
    await enqueueConsultationAudioFiles(
      tx,
      { patientId: existing.id, userId: req.authUser!.id },
      'Paciente excluido'
    )
    await tx.patient.delete({ where: { id: existing.id } })
  })
  await processPendingAudioDeletions().catch(() => undefined)
  return reply.status(204).send()
}

// Gera um resumo clinico do paciente (IA) com base em todos os atendimentos
export async function getPatientSummary(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply
) {
  const patient = await findPatientByOwner(req.params.id, req.authUser!.id)
  if (!patient) return reply.status(404).send({ error: 'Paciente não encontrado' })
  const dynamicRecords = await buildDynamicLongitudinalRecords(patient.id, req.authUser!.id)

  if (!dynamicRecords.length) {
    return reply.send({ summary: null, message: 'Sem atendimentos com conteúdo para resumir' })
  }

  const summary = await summarizeDynamicLongitudinalRecord({
    ownerId: req.authUser!.id,
    records: dynamicRecords,
  })
  return reply.send({
    summary,
    consultationCount: dynamicRecords.length,
    formMode: 'dynamic',
    sharedDocumentOnly: true,
  })
}
