/**
 * Interpretacao incremental da consulta: segmentos de transcricao viram propostas de
 * campo validadas (falante autorizado, citacao literal, assercao) e gravadas com posse
 * (lease) e cursor. Chamada pela rota de reinterpretacao e pelo worker.
 */
import { getPrisma } from '../../lib/prisma'
import { consentWasGrantedAt, estimateDialogueTurnOccurredAt } from '../../lib/dynamic-consent-timeline'
import {
  DynamicFieldUpdate,
  DynamicTranscriptSegment,
  extractDynamicFormDelta,
  DYNAMIC_EXTRACTION_PROMPT_VERSION,
} from '../../services/dynamic-clinical-ai.service'
import { AUTOMATIC_SPEAKER_ROLE_MIN_CONFIDENCE, DialogueTurn } from '../../services/review.service'
import { participantForContextualRelation } from './turn-roles'
import { staleAiValuesAfterFullReconciliation } from '../../services/dynamic-ai-reconciliation.service'
import { protectSensitiveText } from '../../services/sensitive-data.service'
import {
  assertDocumentAvailable,
  currentValues,
  definitionForConsultation,
  findOwnedConsultation,
  manifestForConsultation,
  parseJson,
  protectJson,
  quarantineBlocksFinalization,
} from './consultation-context'

export const DYNAMIC_AI_PROCESSING_LEASE_MS = 60_000
export const DYNAMIC_INCREMENTAL_CONTEXT_SEGMENTS = 12

export function transcriptSegmentsFromStored(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  stored: Array<{
    id: string
    sequence: number
    text: string
    payload: string | null
    source?: string
    kind?: string
    createdAt?: Date
  }>
): DynamicTranscriptSegment[] {
  const participantsByLabel = new Map(
    consultation.participants.filter((item) => item.speakerLabel).map((item) => [item.speakerLabel!, item])
  )
  return stored.map((segment) => {
    const payload = parseJson<{
      speakerLabel?: string
      speakerDisplayName?: string
      startMs?: number
      endMs?: number
      spokenAt?: string
    }>(segment.payload, {})
    const participant = payload.speakerLabel ? participantsByLabel.get(payload.speakerLabel) : undefined
    const isLiveUnassignedSegment = !payload.speakerLabel && (
      ((segment.source === 'openai_realtime' || segment.source === 'whisper_chunk' ||
        segment.source === 'bloco_audio') &&
        (segment.kind === 'completed' || segment.kind === 'transcribed_chunk')) ||
      (segment.source === 'edicao_profissional' && segment.kind === 'transcricao_corrigida')
    )
    // Blocos de audio chegam ao banco depois de transcritos: vale o instante da fala,
    // ja limitado no servidor ao intervalo entre o inicio da consulta e o recebimento.
    const spokenAt = payload.spokenAt ? new Date(payload.spokenAt) : null
    const segmentOccurredAt = (spokenAt && Number.isFinite(spokenAt.getTime()) ? spokenAt : null) ||
      segment.createdAt || consultation.startedAt
    const sessionProvisionallyAuthorized = !participant &&
      isLiveUnassignedSegment &&
      consultationAllowsSessionAiAt(consultation, segmentOccurredAt)
    return {
      id: segment.id,
      sequence: segment.sequence,
      text: segment.text,
      speakerLabel: payload.speakerLabel || null,
      speakerDisplayName: payload.speakerDisplayName || (participant
        ? safeParticipantRoleDisplayName(participant.role)
        : sessionProvisionallyAuthorized ? 'Voz em identificação' : null),
      participantId: participant?.id || null,
      participantRole: participant?.role || null,
      participantAuthorized: participant
        ? participantWasAuthorizedAt(consultation, participant, segmentOccurredAt)
        : undefined,
      sessionProvisionallyAuthorized,
      startMs: payload.startMs ?? null,
      endMs: payload.endMs ?? null,
    }
  })
}

export function safeParticipantRoleDisplayName(role: string) {
  const labels: Record<string, string> = {
    profissional: 'Profissional',
    paciente: 'Paciente',
    responsavel: 'Responsável pelo paciente',
    familiar: 'Familiar do paciente',
    acompanhante: 'Acompanhante',
    interprete: 'Intérprete',
    outro: 'Outro participante',
  }
  return labels[role] || 'Participante'
}

/**
 * Durante a gravacao, o Realtime entrega texto antes de existir diarizacao
 * acustica. Permitimos que esses segmentos alimentem apenas o rascunho
 * incremental quando toda a sessao conhecida esta consentida. A revisao final
 * nao usa esta permissao: ela volta a exigir a voz identificada e autorizada.
 */
export function consultationAllowsSessionAiAt(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  referenceAt?: Date | null
) {
  if (
    !consentWasGrantedAt(
      consultation.consents,
      { type: 'gravacao_audio', participantId: null },
      referenceAt
    ) ||
    !consentWasGrantedAt(
      consultation.consents,
      { type: 'transcricao_ia', participantId: null },
      referenceAt
    )
  ) {
    return false
  }

  return consultation.participants.every((participant) => {
    if (referenceAt && participant.createdAt.getTime() > referenceAt.getTime()) return true
    if (participant.role === 'profissional') return true
    return participantWasAuthorizedAt(consultation, participant, referenceAt)
  })
}

export function participantWasAuthorizedAt(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  participant: (typeof consultation.participants)[number],
  referenceAt?: Date | null
) {
  if (referenceAt && participant.createdAt.getTime() > referenceAt.getTime()) return false
  if (participant.role === 'profissional') return true
  return consentWasGrantedAt(
    consultation.consents,
    { type: 'participacao', participantId: participant.id },
    referenceAt
  )
}

export function transcriptSegmentsFromTurns(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  turns: DialogueTurn[]
): DynamicTranscriptSegment[] {
  const participantsByLabel = new Map(
    consultation.participants.filter((item) => item.speakerLabel).map((item) => [item.speakerLabel!, item])
  )
  const participantsById = new Map(consultation.participants.map((item) => [item.id, item]))
  const coreProfessional = consultation.participants.find((item) =>
    item.active && (item.coreKey === 'profissional' || item.role === 'profissional')
  )
  const corePatient = consultation.participants.find((item) =>
    item.active && (item.coreKey === 'paciente' || item.role === 'paciente')
  )
  return turns.map((turn, index) => {
    const turnOccurredAt = estimateDialogueTurnOccurredAt({
      startedAt: consultation.startedAt,
      turnStartSeconds: turn.start,
      audioSavedAt: consultation.audioSavedAt,
      finishedAt: consultation.finishedAt,
    })
    const sessionAllowsReviewVoices = consultationAllowsSessionAiAt(
      consultation,
      turnOccurredAt
    )
    const manuallyMappedParticipant = turn.diarizationLabel
      ? participantsByLabel.get(turn.diarizationLabel)
      : undefined
    // Correcao turno a turno feita pelo profissional na revisao.
    const correctedTurn = !manuallyMappedParticipant && turn.roleSource === 'manual'
    const correctedParticipant = correctedTurn && turn.participantId
      ? participantsById.get(turn.participantId)
      : undefined
    const turnCorrectedToUnknown = correctedTurn && !correctedParticipant?.active
    // Mae, interprete ou outro acompanhante reconhecidos pelo contexto so contam
    // quando correspondem a um unico participante cadastrado; o consentimento
    // desse participante e conferido abaixo, como o de qualquer outro.
    const contextualParticipant = !manuallyMappedParticipant && !correctedTurn &&
      turn.speaker === 'Terceiro' &&
      turn.roleSource === 'automatico' &&
      (turn.roleConfidence ?? 0) >= AUTOMATIC_SPEAKER_ROLE_MIN_CONFIDENCE
      ? participantForContextualRelation(consultation.participants, turn.contextualRelation)
      : undefined
    const participant = manuallyMappedParticipant || (
      correctedTurn
        ? correctedParticipant?.active ? correctedParticipant : undefined
        : contextualParticipant || (
          turn.roleSource === 'automatico'
            ? turn.speaker === 'Medico'
              ? coreProfessional
              : turn.speaker === 'Paciente' ? corePatient : undefined
            : undefined
        )
    )
    const speakerDisplayName = participant
      ? participant === contextualParticipant && turn.contextualRelation
        ? turn.contextualRelation
        : safeParticipantRoleDisplayName(participant.role)
      : turnCorrectedToUnknown ? 'Desconhecido' : turn.speakerDisplayName || null
    // Fala marcada como Desconhecido pelo profissional nao e usada nem como
    // material de revisao.
    const hasSessionReviewVoice = !participant &&
      !turnCorrectedToUnknown &&
      (turn.speaker === 'Terceiro' || turn.speaker === 'Indefinido') &&
      sessionAllowsReviewVoices
    return {
      id: `diarized-${index + 1}`,
      sequence: index + 1,
      text: turn.text,
      speakerLabel: turn.diarizationLabel || null,
      speakerDisplayName,
      participantId: participant?.id || null,
      participantRole: participant?.role || null,
      participantAuthorized: participant
        ? participantWasAuthorizedAt(consultation, participant, turnOccurredAt)
        : undefined,
      // Relacao contextual sem participante cadastrado nao e mais autorizada
      // pelo consentimento geral da sessao.
      sessionContextAuthorized: false,
      sessionReviewAuthorized: hasSessionReviewVoice,
      startMs: turn.start == null ? null : Math.round(turn.start * 1000),
      endMs: turn.end == null ? null : Math.round(turn.end * 1000),
    }
  })
}

export function enrichDialogueTurns(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  turns: DialogueTurn[]
) {
  const segments = transcriptSegmentsFromTurns(consultation, turns)
  const manuallyMappedLabels = new Set(
    consultation.participants
      .map((participant) => participant.speakerLabel)
      .filter((label): label is string => Boolean(label))
  )
  return turns.map((turn, index): DialogueTurn => {
    const segment = segments[index]
    const manuallyMapped = Boolean(
      turn.diarizationLabel && manuallyMappedLabels.has(turn.diarizationLabel)
    )
    const speaker = segment?.participantRole === 'profissional'
      ? 'Medico'
      : segment?.participantRole === 'paciente'
        ? 'Paciente'
        : segment?.participantRole ? 'Terceiro' : turn.speaker
    return {
      ...turn,
      speaker,
      speakerDisplayName: segment?.speakerDisplayName || turn.speakerDisplayName,
      roleSource: manuallyMapped ? 'manual' : turn.roleSource,
      roleConfidence: manuallyMapped ? null : turn.roleConfidence,
      sessionContextAuthorized: segment?.sessionContextAuthorized === true,
      sessionReviewAuthorized: segment?.sessionReviewAuthorized === true,
      participantId: segment?.participantId || null,
      ...(segment?.participantAuthorized === undefined
        ? {}
        : { participantAuthorized: segment.participantAuthorized }),
    }
  })
}

export async function applyAiOutput(
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>,
  updates: DynamicFieldUpdate[],
  quarantine: Array<{ kind: string; reason: string; sourceText: string | null; segmentId: string | null; payload?: unknown }>,
  riskAlerts: Array<{ kind: string; severity: string; summary: string; evidence: unknown[] }>,
  fullReconciliation = false
) {
  const prisma = getPrisma()
  const documents = new Map(consultation.documents.map((document) => [document.kind, document]))

  await prisma.$transaction(async (tx) => {
    if (fullReconciliation) {
      const reconciliationCandidates = await tx.consultationFieldValue.findMany({
        where: {
          consultationId: consultation.id,
          source: 'ia',
          reviewStatus: { not: 'confirmado' },
        },
        include: { document: { select: { kind: true } } },
      })
      const staleAiValues = staleAiValuesAfterFullReconciliation(
        reconciliationCandidates,
        updates
      )
      for (const stale of staleAiValues) {
        await tx.consultationFieldEvent.create({
          data: {
            consultationId: consultation.id,
            fieldValueId: stale.id,
            documentKind: stale.document.kind,
            fieldId: stale.fieldId,
            operation: 'remover_ia_na_reconciliacao',
            previousValueJson: stale.valueJson,
            nextValueJson: null,
            actorType: 'ia',
            metadataJson: protectJson({
              reason: 'O valor não encontrou suporte na reinterpretação integral mais recente.',
            }, stale.document.kind),
          },
        })
      }
      const staleIds = staleAiValues.map((stale) => stale.id)
      if (staleIds.length) {
        await tx.consultationFieldValue.deleteMany({ where: { id: { in: staleIds } } })
      }
    }

    for (const update of updates) {
      const document = documents.get(update.documentKind)
      if (!document || document.deletedAt) continue
      const existing = await tx.consultationFieldValue.findUnique({
        where: { documentId_fieldId: { documentId: document.id, fieldId: update.fieldId } },
      })
      if (update.aiMode === 'sugerir_revisao' || update.reviewStatus === 'revisao_obrigatoria') {
        await tx.consultationQuarantineItem.create({
          data: {
            consultationId: consultation.id,
            kind: 'sugestao_ia',
            reason: update.reviewReason ||
              (update.aiMode === 'sugerir_revisao'
                ? 'Campo configurado para revisao profissional antes do preenchimento.'
                : 'Sugestao baseada em fonte contextual ou ambigua; nao foi aplicada ao formulario e exige decisao profissional.'),
            sourceText: update.documentKind === 'restrito'
              ? protectSensitiveText(update.evidence.map((item) => item.quote).join(' | '))
              : update.evidence.map((item) => item.quote).join(' | '),
            payloadJson: update.documentKind === 'restrito'
              ? protectSensitiveText(JSON.stringify(update))
              : JSON.stringify(update),
          },
        })
        continue
      }
      if (existing?.source === 'manual' || existing?.reviewStatus === 'confirmado') {
        await tx.consultationQuarantineItem.create({
          data: {
            consultationId: consultation.id,
            kind: 'conflito',
            reason: 'A IA não pode sobrescrever um valor confirmado ou manual.',
            sourceText: update.documentKind === 'restrito'
              ? protectSensitiveText(update.evidence.map((item) => item.quote).join(' | '))
              : update.evidence.map((item) => item.quote).join(' | '),
            payloadJson: update.documentKind === 'restrito'
              ? protectSensitiveText(JSON.stringify(update))
              : JSON.stringify(update),
          },
        })
        continue
      }

      const valueJson = protectJson(update.value, update.documentKind)
      const saved = await tx.consultationFieldValue.upsert({
        where: { documentId_fieldId: { documentId: document.id, fieldId: update.fieldId } },
        create: {
          consultationId: consultation.id,
          documentId: document.id,
          fieldId: update.fieldId,
          valueJson,
          source: 'ia',
          reviewStatus: update.reviewStatus,
          evidenceJson: protectJson(update.evidence, update.documentKind),
        },
        update: {
          valueJson,
          source: 'ia',
          reviewStatus: update.reviewStatus,
          evidenceJson: protectJson(update.evidence, update.documentKind),
          revision: { increment: 1 },
        },
      })
      await tx.consultationFieldEvent.create({
        data: {
          consultationId: consultation.id,
          fieldValueId: saved.id,
          documentKind: update.documentKind,
          fieldId: update.fieldId,
          operation: existing ? 'atualizar_ia' : 'preencher_ia',
          previousValueJson: existing?.valueJson || null,
          nextValueJson: valueJson,
          actorType: 'ia',
          metadataJson: protectJson({
            reviewStatus: update.reviewStatus,
            confidence: update.confidence,
            uncertainty: update.uncertainty,
            assertion: update.assertion,
            verification: update.verification,
            reviewReason: update.reviewReason || null,
            evidence: update.evidence,
          }, update.documentKind),
        },
      })
    }

    for (const item of quarantine) {
      const serializedPayload = item.payload == null ? null : JSON.stringify(item.payload)
      await tx.consultationQuarantineItem.create({
        data: {
          consultationId: consultation.id,
          kind: item.kind,
          reason: item.reason,
          sourceText: item.sourceText ? protectSensitiveText(item.sourceText) : null,
          payloadJson: serializedPayload ? protectSensitiveText(serializedPayload) : null,
        },
      })
    }
    for (const alert of riskAlerts) {
      await tx.consultationQuarantineItem.create({
        data: {
          consultationId: consultation.id,
          kind: 'alerta_risco',
          reason: `Alerta de risco ${alert.severity}: exige confirmação profissional`,
          sourceText: null,
          payloadJson: protectSensitiveText(JSON.stringify(alert)),
        },
      })
    }
  })
}

export async function runDynamicInterpretation(input: {
  consultation: NonNullable<Awaited<ReturnType<typeof findOwnedConsultation>>>
  ownerId: string
  force?: boolean
  finalReview?: boolean
  segments?: DynamicTranscriptSegment[]
}) {
  assertDocumentAvailable(input.consultation)
  const definition = definitionForConsultation(input.consultation)
  const manifest = manifestForConsultation(input.consultation, definition)
  const prisma = getPrisma()
  let aiState = await prisma.consultationAiState.upsert({
    where: { consultationId: input.consultation.id },
    create: {
      consultationId: input.consultation.id,
      templateId: `dynamic:${input.consultation.formTemplateVersionId}`,
      promptVersion: DYNAMIC_EXTRACTION_PROMPT_VERSION,
      schemaVersion: manifest.schemaVersion,
    },
    update: {},
  })

  if (
    aiState.processingThroughSequence != null &&
    aiState.processingStartedAt &&
    Date.now() - aiState.processingStartedAt.getTime() > DYNAMIC_AI_PROCESSING_LEASE_MS
  ) {
    await prisma.consultationAiState.updateMany({
      where: {
        id: aiState.id,
        processingStartedAt: aiState.processingStartedAt,
      },
      data: { processingThroughSequence: null, processingStartedAt: null },
    })
    aiState = await prisma.consultationAiState.findUniqueOrThrow({ where: { id: aiState.id } })
  }

  if (aiState.processingThroughSequence != null) {
    return {
      updates: [],
      quarantine: [],
      riskAlerts: [],
      processedThroughSequence: aiState.lastProcessedSequence,
      processing: true,
    }
  }

  const storedSegments = input.segments ? [] : await prisma.consultationTranscriptSegment.findMany({
    where: {
      consultationId: input.consultation.id,
      ...(input.force || input.finalReview ? {} : { sequence: { gt: aiState.lastProcessedSequence } }),
    },
    orderBy: { sequence: 'asc' },
  })
  let segments = input.segments || transcriptSegmentsFromStored(input.consultation, storedSegments)
  if (
    !input.segments &&
    !input.force &&
    !input.finalReview &&
    storedSegments.length
  ) {
    const firstNewSequence = Math.min(...storedSegments.map((segment) => segment.sequence))
    const contextStored = await prisma.consultationTranscriptSegment.findMany({
      where: {
        consultationId: input.consultation.id,
        sequence: { lt: firstNewSequence },
      },
      orderBy: { sequence: 'desc' },
      take: DYNAMIC_INCREMENTAL_CONTEXT_SEGMENTS,
    })
    const contextSegments = transcriptSegmentsFromStored(
      input.consultation,
      contextStored.reverse()
    ).map((segment) => ({ ...segment, contextOnly: true }))
    segments = [...contextSegments, ...segments]
  }
  if (!segments.length) {
    return {
      updates: [],
      quarantine: [],
      riskAlerts: [],
      processedThroughSequence: aiState.lastProcessedSequence,
      processing: false,
    }
  }

  const lastSequence = Math.max(...segments.map((segment) => segment.sequence))
  const processingThroughSequence = Math.max(aiState.lastProcessedSequence, lastSequence)
  let leaseTimestamp = new Date()
  const claim = await prisma.consultationAiState.updateMany({
    where: { id: aiState.id, processingThroughSequence: null },
    data: { processingThroughSequence, processingStartedAt: leaseTimestamp },
  })
  if (!claim.count) {
    return {
      updates: [],
      quarantine: [],
      riskAlerts: [],
      processedThroughSequence: aiState.lastProcessedSequence,
      processing: true,
    }
  }

  try {
    const output = await extractDynamicFormDelta({
      ownerId: input.ownerId,
      consultationId: input.consultation.id,
      templateVersionKey: input.consultation.formTemplateVersion?.checksum || input.consultation.formTemplateVersionId!,
      manifest,
      currentValues: await currentValues(input.consultation, manifest),
      segments,
      finalReview: input.finalReview,
      // Enquanto grava, a transcricao chega antes da diarizacao. Somente a
      // passada incremental comum pode usar essa evidencia como provisoria.
      // Force/revisao final exigem voz identificada e autorizada.
      allowSessionProvisional: !input.force && !input.finalReview,
    })

    // Renova a posse antes de persistir. Se outra requisicao recuperou uma
    // concessao expirada, este resultado antigo e descartado sem tocar no PEP.
    const renewedAt = new Date()
    const renewed = await prisma.consultationAiState.updateMany({
      where: {
        id: aiState.id,
        processingThroughSequence,
        processingStartedAt: leaseTimestamp,
      },
      data: { processingStartedAt: renewedAt },
    })
    if (!renewed.count) {
      return {
        updates: [],
        quarantine: [],
        riskAlerts: [],
        processedThroughSequence: aiState.lastProcessedSequence,
        processing: true,
      }
    }
    leaseTimestamp = renewedAt

    await applyAiOutput(
      input.consultation,
      output.updates,
      output.quarantine,
      output.riskAlerts,
      Boolean(input.force || input.finalReview)
    )
    await prisma.consultationAiState.updateMany({
      where: {
        id: aiState.id,
        processingThroughSequence,
        processingStartedAt: leaseTimestamp,
      },
      data: {
        templateId: `dynamic:${input.consultation.formTemplateVersionId}`,
        lastProcessedSequence: input.finalReview
          ? aiState.lastProcessedSequence
          : processingThroughSequence,
        processingThroughSequence: null,
        processingStartedAt: null,
        promptVersion: DYNAMIC_EXTRACTION_PROMPT_VERSION,
        schemaVersion: manifest.schemaVersion,
        finalReviewAt: input.finalReview ? new Date() : aiState.finalReviewAt,
      },
    })
    return {
      ...output,
      quarantine: output.quarantine.map((item) => ({
        ...item,
        blocksFinalization: quarantineBlocksFinalization(item.kind),
      })),
      processedThroughSequence: processingThroughSequence,
      processing: false,
    }
  } catch (error) {
    await prisma.consultationAiState.updateMany({
      where: {
        id: aiState.id,
        processingThroughSequence,
        processingStartedAt: leaseTimestamp,
      },
      data: { processingThroughSequence: null, processingStartedAt: null },
    })
    throw error
  }
}
