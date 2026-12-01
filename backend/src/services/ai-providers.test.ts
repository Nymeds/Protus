import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { aiProviders, defaultDiarizationProviderName } from './ai/providers'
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
  // A diarizacao padrao muda sozinha no desligamento do modelo da OpenAI.
  assert.equal(aiProviders.diarization().name, defaultDiarizationProviderName())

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
          {
            startUnit: 0,
            speaker: 'Medico',
            contextualRelation: null,
            roleConfidence: 0.9,
            alternativeSpeaker: null,
            alternativeConfidence: null,
          },
          {
            startUnit: 1,
            speaker: 'Paciente',
            contextualRelation: null,
            roleConfidence: 0.95,
            alternativeSpeaker: 'Terceiro',
            alternativeConfidence: 0.3,
          },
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
  // O texto vem da transcricao original, nunca da resposta do modelo.
  assert.deepEqual(turns.map((turn) => turn.text), ['Como voce esta?', 'Com dor de cabeca.'])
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

test('transcricao: parametros por familia de modelo (desligamento de 26/02/2027)', async () => {
  const { buildTranscriptionRequest, isLegacyTranscriptionModel, DEFAULT_TRANSCRIPTION_MODEL } =
    await import('./ai/providers/openai.provider')
  assert.equal(DEFAULT_TRANSCRIPTION_MODEL, 'gpt-transcribe')
  assert.equal(isLegacyTranscriptionModel('whisper-1'), true)
  assert.equal(isLegacyTranscriptionModel('gpt-4o-mini-transcribe-2025-12-15'), true)
  assert.equal(isLegacyTranscriptionModel('gpt-transcribe'), false)

  const input = { language: 'pt', prompt: 'vocabulario', keywords: ['Venvanse'] }
  assert.deepEqual(buildTranscriptionRequest('gpt-transcribe', input), {
    model: 'gpt-transcribe',
    temperature: 0,
    prompt: 'vocabulario',
    languages: ['pt'],
    response_format: 'json',
    keywords: ['Venvanse'],
  })
  const legacy = buildTranscriptionRequest('gpt-4o-transcribe', input) as Record<string, unknown>
  assert.equal(legacy.language, 'pt')
  assert.deepEqual(legacy.include, ['logprobs'])
  assert.equal(legacy.languages, undefined)
  assert.equal((buildTranscriptionRequest('whisper-1', input) as Record<string, unknown>).response_format, 'verbose_json')
})

test('diarizacao: acustica ate o desligamento, contextual depois e por configuracao', async (t) => {
  const { defaultDiarizationProviderName } = await import('./ai/providers')
  assert.equal(defaultDiarizationProviderName(new Date('2027-02-25T23:59:59.000Z')), 'openai')
  assert.equal(defaultDiarizationProviderName(new Date('2027-02-26T00:00:00.000Z')), 'contextual')

  const previous = process.env.AI_DIARIZATION_PROVIDER
  t.after(() => {
    if (previous === undefined) delete process.env.AI_DIARIZATION_PROVIDER
    else process.env.AI_DIARIZATION_PROVIDER = previous
  })
  process.env.AI_DIARIZATION_PROVIDER = 'contextual'
  const provider = aiProviders.diarization()
  assert.equal(provider.name, 'contextual')
  assert.equal(provider.usesAudio, false)
  assert.deepEqual(await provider.diarize({ transcript: '   ' }), [])
})

test('previa ao vivo: gpt-live-transcribe sem deteccao de turno do servidor', async () => {
  const { buildRealtimeTranscriptionSession, realtimePreviewEnabled } = await import('./realtime.service')
  const live = buildRealtimeTranscriptionSession('gpt-live-transcribe', {} as NodeJS.ProcessEnv)
  const input = live.audio.input as Record<string, unknown>
  const transcription = input.transcription as Record<string, unknown>
  assert.equal(input.turn_detection, null)
  assert.deepEqual(transcription.languages, ['pt'])
  assert.equal(transcription.language, undefined)
  assert.ok(Array.isArray(transcription.keywords))

  const legacy = buildRealtimeTranscriptionSession('gpt-realtime-whisper', {
    OPENAI_REALTIME_TRANSCRIPTION_PROMPT: 'desligado',
  } as unknown as NodeJS.ProcessEnv)
  const legacyInput = legacy.audio.input as Record<string, unknown>
  assert.equal('turn_detection' in legacyInput, false)
  assert.equal((legacyInput.transcription as Record<string, unknown>).prompt, undefined)

  assert.equal(realtimePreviewEnabled({} as NodeJS.ProcessEnv), true)
  assert.equal(realtimePreviewEnabled({ OPENAI_REALTIME_PREVIEW: 'desligado' } as unknown as NodeJS.ProcessEnv), false)
})
