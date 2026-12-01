import { FastifyInstance } from 'fastify'
import { getCaptureStatus, streamConsultationEvents, uploadAudioBlock } from './capture.controller'

/** Registrado com o prefixo /api/consultations. */
export async function captureRoutes(fastify: FastifyInstance) {
  fastify.post('/:id/audio-blocks', uploadAudioBlock)
  fastify.get('/:id/capture', getCaptureStatus)
  fastify.get('/:id/events', streamConsultationEvents)
}
