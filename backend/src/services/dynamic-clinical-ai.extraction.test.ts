import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { structuredResponses } from './openai-responses.service'
import { aiRunRecorder } from './ai-run.service'
import { FormRuntimeManifest } from './clinical-forms.service'
import { extractDynamicFormDelta } from './dynamic-clinical-ai.service'

/**
 * Testa o caminho completo de extractDynamicFormDelta com a resposta da IA
 * simulada: a classificacao review-only precisa liberar (ou bloquear) a
 * sugestao vinda de fala nao nuclear, e alertas de risco passam pelo validador.
 */

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'teste-sem-chamada-real'

const recordedRuns: unknown[] = []
const recordedOutcomes: unknown[] = []
mock.method(aiRunRecorder, 'record', async (entry: unknown) => {
  recordedRuns.push(entry)
  return `run-${recordedRuns.length}`
})
mock.method(aiRunRecorder, 'annotate', async (runId: string, outcome: unknown) => {
  recordedOutcomes.push({ runId, outcome })
})

const manifest: FormRuntimeManifest = {
  schemaVersion: 'clinical-form-v1',
  specialtyCode: 'psicologia',
  templateName: 'Teste review-only',
  defaultDocumentFormat: 'SOAP',
  documents: [{
    id: 'compartilhavel',
    kind: 'compartilhavel',
    label: 'Prontuario',
    fields: [{
      id: 'contexto',
      tabId: 'contexto',
      label: 'Contexto psicossocial',
      type: 'texto_longo',
      semanticRole: 'contexto_funcionamento',
      required: false,
      ai: {
        mode: 'preencher',
        description: 'Contexto social relatado',
        allowedEvidence: ['Fala literal autorizada'],
        prohibitedInferences: ['Nao inferir diagnostico'],
        expectedFormat: 'Texto curto',
        examples: ['Relato literal'],
        counterexamples: ['Informacao inventada'],
      },
    }],
  }, {
    id: 'restrito',
    kind: 'restrito',
    label: 'Registro restrito',
    fields: [],
  }],
}

const motherSegment = {
  id: 'seg-mae',
  sequence: 7,
  text: 'Mae: percebi que ele deixou de sair com os amigos nas ultimas duas semanas.',
  speakerLabel: 'B',
  speakerDisplayName: 'Mae do paciente',
  participantId: 'participante-mae',
  participantRole: 'responsavel',
  participantAuthorized: true,
  sessionContextAuthorized: true,
  startMs: 1000,
  endMs: 5000,
}

const quote = 'deixou de sair com os amigos nas ultimas duas semanas'
// O modelo recebe referencias curtas (S1, S2...) em vez dos ids internos.
const evidence = [{ segmentRef: 'S1', quote }]

const usage = { model: 'teste', inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedTokens: 0 }

/**
 * Simula a IA. `verifier` responde a segunda leitura (verificador semantico);
 * sem ele, todo item e considerado sustentado.
 */
function mockAiResponse(
  data: unknown,
  verifier?: (input: { items: Array<{ itemRef: string; valueJson: string }> }) => unknown
) {
  return mock.method(structuredResponses, 'create', async (options: { schemaName: string; input: unknown }) => {
    if (options.schemaName === 'semantic_verification') {
      const input = options.input as { items: Array<{ itemRef: string; valueJson: string; assertion: string }> }
      return {
        data: verifier ? verifier(input) : {
          verdicts: input.items.map((item) => ({
            itemRef: item.itemRef,
            verdict: 'sustentado',
            assertion: item.assertion,
            problem: null,
            repairedValueJson: null,
          })),
        },
        responseId: 'resp-verificador',
        usage,
      }
    }
    return { data, responseId: 'resp-teste', usage }
  })
}

const motherUpdate = {
  fieldId: 'contexto',
  documentKind: 'compartilhavel',
  valueJson: JSON.stringify('Segundo a mae do paciente, ele deixou de sair com os amigos nas ultimas duas semanas.'),
  operation: 'sugerir_revisao',
  assertion: 'afirmado',
  confidence: 'medium',
  uncertainty: null,
  relevanceReason: 'Mudanca de funcionamento social do paciente relatada pela mae.',
  evidence,
}

async function runFinalReview() {
  return extractDynamicFormDelta({
    ownerId: 'profissional-1',
    templateVersionKey: 'versao-1',
    manifest,
    currentValues: {},
    segments: [motherSegment],
    finalReview: true,
  })
}

test('fala de responsavel classificada sobre o paciente vira somente sugestao revisada', async (t) => {
  const ai = mockAiResponse({
    updates: [motherUpdate],
    quarantine: [],
    riskAlerts: [],
    reviewOnlyAssessments: [{
      segmentRef: 'S1',
      clinicalRelevance: 'sobre_paciente',
      riskRelevance: 'sem_risco_identificado',
      relevanceReason: 'Relato sobre o comportamento do paciente.',
      evidence,
    }],
  })
  t.after(() => ai.mock.restore())

  const result = await runFinalReview()
  assert.equal(result.updates.length, 1)
  assert.equal(result.updates[0]!.reviewStatus, 'revisao_obrigatoria')
  assert.equal(result.updates[0]!.relevanceReason, motherUpdate.relevanceReason)
  assert.equal(result.reviewOnlyAssessments.length, 1)
})

test('sem classificacao review-only valida a fala nao nuclear vai para quarentena', async (t) => {
  const ai = mockAiResponse({
    updates: [motherUpdate],
    quarantine: [],
    riskAlerts: [],
    reviewOnlyAssessments: [],
  })
  t.after(() => ai.mock.restore())

  const result = await runFinalReview()
  assert.deepEqual(result.updates, [])
  assert.ok(result.quarantine.some((item) => item.kind === 'irrelevante'))
})

test('classificacao de fala propria do responsavel bloqueia a sugestao', async (t) => {
  const ai = mockAiResponse({
    updates: [motherUpdate],
    quarantine: [],
    riskAlerts: [],
    reviewOnlyAssessments: [{
      segmentRef: 'S1',
      clinicalRelevance: 'fala_propria_ou_sobre_terceiro',
      riskRelevance: 'sem_risco_identificado',
      relevanceReason: 'A mae fala de si mesma.',
      evidence,
    }],
  })
  t.after(() => ai.mock.restore())

  const result = await runFinalReview()
  assert.deepEqual(result.updates, [])
})

test('alerta de risco de fala nao nuclear exige classificacao de risco e atribuicao', async (t) => {
  const riskAlert = {
    kind: 'vulnerabilidade',
    severity: 'medium',
    summary: 'Segundo a mae do paciente, ele deixou de sair com os amigos.',
    relevanceReason: 'Isolamento social recente relatado pela mae.',
    evidence,
  }
  const blocked = mockAiResponse({
    updates: [],
    quarantine: [],
    riskAlerts: [riskAlert],
    reviewOnlyAssessments: [{
      segmentRef: 'S1',
      clinicalRelevance: 'sobre_paciente',
      riskRelevance: 'sem_risco_identificado',
      relevanceReason: 'Relato sobre o comportamento do paciente.',
      evidence,
    }],
  })
  const withoutRisk = await runFinalReview()
  blocked.mock.restore()
  assert.deepEqual(withoutRisk.riskAlerts, [])

  const allowed = mockAiResponse({
    updates: [],
    quarantine: [],
    riskAlerts: [riskAlert],
    reviewOnlyAssessments: [{
      segmentRef: 'S1',
      clinicalRelevance: 'sobre_paciente',
      riskRelevance: 'risco_do_paciente',
      relevanceReason: 'Isolamento do paciente relatado pela mae.',
      evidence,
    }],
  })
  t.after(() => allowed.mock.restore())
  const withRisk = await runFinalReview()
  assert.equal(withRisk.riskAlerts.length, 1)
  assert.equal(withRisk.riskAlerts[0]!.source, 'ia')
})

test('cada extracao registra a execucao e o resultado sem texto clinico', async (t) => {
  recordedRuns.length = 0
  recordedOutcomes.length = 0
  const ai = mockAiResponse({
    updates: [motherUpdate],
    quarantine: [],
    riskAlerts: [],
    reviewOnlyAssessments: [],
  })
  t.after(() => ai.mock.restore())

  await runFinalReview()
  assert.equal(recordedRuns.length, 1)
  const run = recordedRuns[0] as Record<string, unknown>
  assert.equal(run.operation, 'extracao_revisao_final')
  assert.equal(run.promptVersion, 'extracao-dinamica-v3')
  assert.equal(run.status, 'ok')
  assert.equal(run.ownerId, 'profissional-1')
  assert.ok(!JSON.stringify(run).includes('amigos'), 'o registro nao pode conter a fala')

  assert.deepEqual(recordedOutcomes, [{
    runId: 'run-1',
    outcome: { acceptedCount: 0, riskAlertCount: 0, rejectedByKind: { irrelevante: 1 } },
  }])
})

test('falha da IA tambem fica registrada e o erro continua subindo', async (t) => {
  recordedRuns.length = 0
  const ai = mock.method(structuredResponses, 'create', async () => {
    throw new Error('timeout do fornecedor')
  })
  t.after(() => ai.mock.restore())

  await assert.rejects(runFinalReview(), /timeout do fornecedor/)
  assert.equal(recordedRuns.length, 1)
  const run = recordedRuns[0] as Record<string, unknown>
  assert.equal(run.status, 'erro')
  assert.equal(run.errorMessage, 'timeout do fornecedor')
})
