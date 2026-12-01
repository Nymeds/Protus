/**
 * Leitura de uma consulta do dono e utilitarios compartilhados pelas rotas da consulta
 * dinamica, pela interpretacao e pelo worker.
 */
import { getPrisma } from '../../lib/prisma'
import {
  ClinicalFormDefinition,
  FormRuntimeManifest,
  buildRuntimeManifest,
  parseFormDefinition,
} from '../../services/clinical-forms.service'
import { protectSensitiveText, revealSensitiveText } from '../../services/sensitive-data.service'

export class ConsentRequiredError extends Error {
  statusCode = 409
  code = 'DYNAMIC_CONSENT_REQUIRED'
}

export class RetentionExpiredError extends Error {
  statusCode = 410
  code = 'DOCUMENT_RETENTION_EXPIRED'
}

export const BLOCKING_QUARANTINE_KINDS = new Set([
  'alerta_risco',
  'sugestao_ia',
  'conflito',
  'falante_nao_autorizado',
  'possivel_alucinacao',
  'sem_evidencia',
  'remapeamento_vozes',
  'consentimento_revogado',
])

export function quarantineBlocksFinalization(kind: string) {
  return BLOCKING_QUARANTINE_KINDS.has(kind)
}

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export function unprotectJson(value: string, documentKind: string) {
  const revealed = documentKind === 'restrito' ? revealSensitiveText(value) : value
  return parseJson<unknown>(revealed, null)
}

export function protectJson(value: unknown, documentKind: string) {
  const serialized = JSON.stringify(value)
  return documentKind === 'restrito' ? protectSensitiveText(serialized) : serialized
}

export function documentWasDeleted(
  consultation: { documents: Array<{ kind: string; deletedAt: Date | null }> },
  kind?: 'compartilhavel' | 'restrito'
) {
  return consultation.documents.some((document) =>
    Boolean(document.deletedAt) && (!kind || document.kind === kind)
  )
}

export function assertDocumentAvailable(
  consultation: { documents: Array<{ kind: string; deletedAt: Date | null }> },
  kind?: 'compartilhavel' | 'restrito'
) {
  if (documentWasDeleted(consultation, kind)) {
    throw new RetentionExpiredError(
      kind
        ? `O documento ${kind} foi excluido pela politica de retencao e nao pode ser recriado`
        : 'A consulta possui documento excluido pela politica de retencao e nao aceita regravacao'
    )
  }
}

export async function findOwnedConsultation(id: string, userId: string) {
  return getPrisma().consultation.findFirst({
    where: { id, userId },
    include: {
      patient: true,
      user: true,
      schedule: true,
      aiState: true,
      formTemplateVersion: {
        include: {
          template: {
            include: {
              versions: { orderBy: { version: 'desc' }, take: 1 },
            },
          },
        },
      },
      documents: { include: { fieldValues: true } },
      fieldEvents: { orderBy: { createdAt: 'desc' }, take: 1000 },
      participants: { orderBy: { createdAt: 'asc' } },
      consents: { orderBy: { recordedAt: 'desc' } },
      quarantineItems: { orderBy: { createdAt: 'desc' } },
      generatedDocuments: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
      medicationReferences: { orderBy: { consultedAt: 'desc' } },
      transcriptSegments: { orderBy: { sequence: 'asc' } },
    },
  })
}

export function definitionForConsultation(consultation: Awaited<ReturnType<typeof findOwnedConsultation>>) {
  if (!consultation?.formTemplateVersionId || !consultation.formTemplateVersion) {
    throw new Error('Consulta não possui formulário dinâmico pinado')
  }
  return parseFormDefinition(
    consultation.formDefinitionSnapshot || consultation.formTemplateVersion.definitionJson
  )
}

export function manifestForConsultation(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  definition: ClinicalFormDefinition
) {
  return parseJson<FormRuntimeManifest>(
    consultation.formTemplateVersion?.runtimeManifestJson,
    buildRuntimeManifest(definition)
  )
}

export function manifestFieldMap(manifest: FormRuntimeManifest) {
  return new Map(manifest.documents.flatMap((document) =>
    document.fields.map((field) => [field.id, { field, documentKind: document.kind }] as const)
  ))
}

export async function currentValues(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  manifest?: FormRuntimeManifest
) {
  const values: Record<string, unknown> = {}
  const allowedByDocument = new Map<string, Set<string>>(
    (manifest?.documents || []).map((document) => [
      document.kind,
      new Set(document.fields.map((field) => field.id)),
    ])
  )
  for (const document of consultation.documents) {
    if (document.deletedAt) continue
    for (const field of document.fieldValues) {
      const allowed = allowedByDocument.get(document.kind)
      if (manifest && !allowed?.has(field.fieldId)) continue
      values[field.fieldId] = unprotectJson(field.valueJson, document.kind)
    }
  }
  return values
}

export async function assertDynamicRecordingConsent(consultationId: string, userId: string) {
  let consultation = await findOwnedConsultation(consultationId, userId)
  if (!consultation || !consultation.formTemplateVersionId) return
  assertDocumentAvailable(consultation)

  await ensureCoreParticipants(consultation)
  consultation = await findOwnedConsultation(consultationId, userId)
  if (!consultation) throw new ConsentRequiredError('Consulta não encontrada durante a validação')

  const latestByType = new Map<string, (typeof consultation.consents)[number]>()
  for (const consent of consultation.consents) {
    if (!latestByType.has(consent.type)) latestByType.set(consent.type, consent)
  }
  if (!latestByType.get('gravacao_audio')?.granted || !latestByType.get('transcricao_ia')?.granted) {
    throw new ConsentRequiredError('Registre os consentimentos de gravação e transcrição/IA antes de iniciar')
  }
  const unauthorizedParticipant = consultation.participants.find((participant) => {
    if (!participant.active || participant.role === 'profissional') return false
    const latestConsent = consultation.consents.find((consent) =>
      consent.type === 'participacao' && consent.participantId === participant.id
    )
    return !participant.authorized || latestConsent?.granted !== true || Boolean(latestConsent.revokedAt)
  })
  if (unauthorizedParticipant) {
    throw new ConsentRequiredError(`Confirme a participação de ${unauthorizedParticipant.name} antes de gravar`)
  }
}

export async function ensureCoreParticipants(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>
) {
  // Nunca repoe nomes/vozes depois que o prontuario compartilhavel foi
  // anonimizado pelo ciclo de retencao.
  if (documentWasDeleted(consultation, 'compartilhavel')) return
  const prisma = getPrisma()
  const cores = [
    {
      coreKey: 'profissional',
      role: 'profissional',
      name: consultation.user?.suggestedName || consultation.user?.name || 'Profissional',
      authorized: true,
    },
    {
      coreKey: 'paciente',
      role: 'paciente',
      name: consultation.patient.name,
      authorized: false,
    },
  ] as const

  for (const core of cores) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await prisma.$transaction(async (tx) => {
          const existing = await tx.consultationParticipant.findFirst({
            where: { consultationId: consultation.id, role: core.role },
            orderBy: { createdAt: 'asc' },
          })
          if (existing) {
            if (!existing.coreKey) {
              await tx.consultationParticipant.update({
                where: { id: existing.id },
                data: { coreKey: core.coreKey },
              })
            }
            return
          }
          await tx.consultationParticipant.upsert({
            where: {
              consultationId_coreKey: {
                consultationId: consultation.id,
                coreKey: core.coreKey,
              },
            },
            create: {
              consultationId: consultation.id,
              coreKey: core.coreKey,
              name: core.name,
              role: core.role,
              authorized: core.authorized,
              authorizedAt: core.authorized ? new Date() : null,
            },
            update: {},
          })
        })
        break
      } catch (error) {
        const code = (error as { code?: string })?.code
        if ((code === 'P2002' || code === 'P2034') && attempt < 2) continue
        throw error
      }
    }
  }
}
