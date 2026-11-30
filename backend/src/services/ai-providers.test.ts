import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { aiProviders } from './ai/providers'
import { modelSupportsReasoning } from './ai/providers/openai.provider'
import { structuredResponses } from './openai-responses.service'
import { aiRunRecorder } from './ai-run.service'
import { diarizeTranscript } from './review.service'
import { isHallucination } from './speech.service'

test('fornecedor padrao e openai e nome desconhecido falha com mensagem clara', (t) => {
  const previous = process.env.AI_LLM_PROVIDER
  t.after(() => {
    if (previous === undefined) delete process.env.AI_LLM_PROVIDER
    else process.env.AI_LLM_PROVIDER = previous
  })

  delete process.env.AI_LLM_PROVIDER
  assert.equal(aiProviders.llm().name, 'openai')
  assert.equal(aiProviders.speech().name, 'openai')
  assert.equal(aiProviders.diarization().name, 'openai')

  process.env.AI_LLM_PROVIDER = 'inexistente'
  assert.throws(() => aiProviders.llm(), /Fornecedor de linguagem desconhecido: "inexistente"/)
})

test('esforco de raciocinio so e enviado a modelos que o aceitam', () => {
  assert.equal(modelSupportsReasoning('gpt-4o'), false)
  assert.equal(modelSupportsReasoning('gpt-4o-mini'), false)
  assert.equal(modelSupportsReasoning('gpt-5.6-terra'), true)
})

test('diarizacao por texto usa a chamada estruturada comum e registra a execucao', async (t) => {
  const runs: Array<Record<string, unknown>> = []
  const recorder = mock.method(aiRunRecorder, 'record', async (entry: Record<string, unknown>) => {
    runs.push(entry)
    return 'run-1'
  })
  let receivedModel = ''
  const ai = mock.method(structuredResponses, 'create', async (options: { model: string }) => {
    receivedModel = options.model
    return {
      data: {
        turns: [
          { speaker: 'Medico', text: 'Como voce esta?', contextualRelation: null, roleConfidence: 0.9 },
          { speaker: 'Paciente', text: 'Com dor de cabeca.', contextualRelation: null, roleConfidence: 0.95 },
        ],
      },
      responseId: 'resp-1',
      usage: { model: options.model, inputTokens: 1, outputTokens: 1, totalTokens: 2, cachedTokens: 0 },
    }
  })
  const previous = process.env.OPENAI_SPEAKER_ROLE_MODEL
  process.env.OPENAI_SPEAKER_ROLE_MODEL = 'modelo-de-teste'
  t.after(() => {
    ai.mock.restore()
    recorder.mock.restore()
    if (previous === undefined) delete process.env.OPENAI_SPEAKER_ROLE_MODEL
    else process.env.OPENAI_SPEAKER_ROLE_MODEL = previous
  })

  const turns = await diarizeTranscript('Como voce esta? Com dor de cabeca.', {
    ownerId: 'profissional-1',
    consultationId: 'consulta-1',
  })

  assert.equal(receivedModel, 'modelo-de-teste')
  assert.deepEqual(turns.map((turn) => turn.speakerDisplayName), ['Profissional', 'Paciente'])
  assert.equal(runs.length, 1)
  assert.equal(runs[0]!.operation, 'diarizacao_texto')
  assert.equal(runs[0]!.consultationId, 'consulta-1')
})

test('filtro de alucinacao usa metricas neutras de fornecedor', () => {
  assert.equal(isHallucination('Obrigado por assistir!'), true)
  assert.equal(isHallucination('Estou com dor ha dois dias.'), false)
  assert.equal(
    isHallucination('texto qualquer', { text: 'texto qualquer', metrics: { avgLogprob: -1.2 } }),
    true
  )
  assert.equal(
    isHallucination('texto qualquer', { text: 'texto qualquer', metrics: { noSpeechProb: 0.8, avgLogprob: -0.5 } }),
    true
  )
  assert.equal(
    isHallucination('Tomo losartana de manha.', { text: 'Tomo losartana de manha.', metrics: { avgLogprob: -0.2, noSpeechProb: 0.1, compressionRatio: 1.3 } }),
    false
  )
})
