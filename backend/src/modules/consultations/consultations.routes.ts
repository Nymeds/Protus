import { FastifyInstance } from 'fastify'
import {
  getConsultation,
  createRealtimeToken,
  saveAudio,
  startConsultation,
  streamAudio,
} from './consultations.controller'
import {
  changeDynamicFormVersion,
  correctDynamicTurnRoles,
  confirmDynamicDocument,
  exportDynamicDocument,
  generateDynamicDocument,
  getDynamicConversationTopics,
  createDynamicTranscriptVersion,
  listDynamicTranscriptVersions,
  getDynamicRuntime,
  getMedicationReference,
  recordDynamicConsent,
  reinterpretDynamicConsultation,
  reviewMedicationReference,
  resolveDynamicQuarantine,
  updateDynamicFields,
  upsertDynamicParticipant,
} from './dynamic-consultations.controller'
export async function consultationsRoutes(fastify: FastifyInstance) {
  fastify.get('/:id', getConsultation)
  fastify.get('/:id/runtime', getDynamicRuntime)
  fastify.patch('/:id/dynamic-fields', updateDynamicFields)
  fastify.post('/:id/form-version', changeDynamicFormVersion)
  fastify.post('/:id/participants', upsertDynamicParticipant)
  fastify.patch('/:id/participants/:participantId', upsertDynamicParticipant)
  fastify.patch('/:id/turns/roles', correctDynamicTurnRoles)
  fastify.post('/:id/consents', recordDynamicConsent)
  fastify.post('/:id/dynamic-reinterpret', reinterpretDynamicConsultation)
  fastify.get('/:id/topics', getDynamicConversationTopics)
  fastify.post('/:id/versions', createDynamicTranscriptVersion)
  fastify.get('/:id/versions', listDynamicTranscriptVersions)
  fastify.post('/:id/generated-documents', generateDynamicDocument)
  fastify.patch('/:id/generated-documents/:documentId/confirm', confirmDynamicDocument)
  fastify.patch('/:id/quarantine/:itemId', resolveDynamicQuarantine)
  fastify.post('/:id/medication-reference', getMedicationReference)
  fastify.patch('/:id/medication-reference/:referenceId', reviewMedicationReference)
  fastify.get('/:id/export/:kind', exportDynamicDocument)
  fastify.post('/:id/start', startConsultation)
  fastify.post('/:id/realtime-token', createRealtimeToken)
  fastify.post('/:id/audio', saveAudio)
  fastify.get('/:id/audio-file', streamAudio)
}
