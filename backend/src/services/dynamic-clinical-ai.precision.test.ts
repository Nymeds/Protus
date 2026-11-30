import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { structuredResponses } from './openai-responses.service'
import { aiRunRecorder } from './ai-run.service'
import { FormRuntimeManifest } from './clinical-forms.service'
import {
  DynamicTranscriptSegment,
  extractDynamicFormDelta,
  generateDynamicClinicalDocument,
} from './dynamic-clinical-ai.service'

/**
 * Etapa 2 (precisao): citacao tolerante, assercao (negado/hipotetico),
 * verificador semantico com reparo, contexto enxuto e evolucao com citacao
 * por frase. A IA e simulada; nada sai para a rede.
 */

process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'teste-sem-chamada-real'
mock.method(aiRunRecorder, 'record', async () => 'run-teste')
mock.method(aiRunRecorder, 'annotate', async () => undefined)

const usage = { model: 'teste', inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedTokens: 0 }

const policy = {
  description: 'Relato do paciente',
  allowedEvidence: ['Fala literal autorizada'],
  prohibitedInferences: ['Nao inferir diagnostico'],
  expectedFormat: 'Texto curto',
  examples: ['Relato literal'],
  counterexamples: ['Informacao inventada'],
}

const manifest: FormRuntimeManifest = {
  schemaVersion: 'clinical-form-v1',
  specialtyCode: 'clinica-geral',
  templateName: 'Teste precisao',
  defaultDocumentFormat: 'SOAP',
  documents: [{
    id: 'compartilhavel',
    kind: 'compartilhavel',
    label: 'Prontuario',
    fields: [{
      id: 'queixa',
      tabId: 'anamnese',
      label: 'Queixa e historia clinica',
      type: 'texto_longo',
      semanticRole: 'queixa_historia_clinica',
      required: false,
      ai: { mode: 'preencher', ...policy },
    }, {
      id: 'hipoteses',
      tabId: 'avaliacao',
      label: 'Hipoteses',
      type: 'texto_longo',
      semanticRole: 'diagnostico_hipoteses',
      required: false,
      ai: { mode: 'preencher', ...policy },
    }],
  }, {
    id: 'restrito',
    kind: 'restrito',
    label: 'Registro restrito',
    fields: [],
  }],
}

const patient = (id: string, sequence: number, text: string): DynamicTranscriptSegment => ({
  id,
  sequence,
  text,
  speakerDisplayName: 'Paciente',
  participantId: 'paciente-1',
  participantRole: 'paciente',
  participantAuthorized: true,
})
const professional = (id: string, sequence: number, text: string): DynamicTranscriptSegment => ({
  id,
  sequence,
  text,
  speakerDisplayName: 'Profissional',
  participantId: 'profissional-1',
  participantRole: 'profissional',
  participantAuthorized: true,
})

const segments = [
  professional('cuid-p1', 1, 'O que trouxe a senhora hoje?'),
  patient('cuid-c1', 2, 'Estou com dor de cabeça há três dias, mas nego febre. Também não tenho tosse.'),
  professional('cuid-p2', 3, 'Fico com suspeita de sinusite, vamos pedir raio x dos seios da face.'),
]

type ModelUpdate = {
  fieldId: string
  valueJson: string
  assertion: 'afirmado' | 'negado' | 'hipotetico'
  evidence: Array<{ segmentRef: string; quote: string }>
}

function modelUpdate(partial: ModelUpdate) {
  return {
    documentKind: 'compartilhavel',
    operation: 'preencher',
    confidence: 'high',
    uncertainty: null,
    relevanceReason: null,
    ...partial,
  }
}

function mockAi(
  extraction: unknown,
  verifier?: (items: Array<{ itemRef: string; valueJson: string; assertion: string }>) => unknown
) {
  const calls: Array<{ schemaName: string; input: unknown }> = []
  const handle = mock.method(structuredResponses, 'create', async (options: { schemaName: string; input: unknown }) => {
    calls.push({ schemaName: options.schemaName, input: options.input })
    if (options.schemaName === 'semantic_verification') {
      const items = (options.input as { items: Array<{ itemRef: string; valueJson: string; assertion: string }> }).items
      if (!verifier) throw new Error('verificador fora do ar')
      return { data: verifier(items), responseId: 'v', usage }
    }
    return { data: extraction, responseId: 'r', usage }
  })
  return { handle, calls }
}

const sustained = (items: Array<{ itemRef: string; assertion: string }>) => ({
  verdicts: items.map((item) => ({
    itemRef: item.itemRef,
    verdict: 'sustentado',
    assertion: item.assertion,
    problem: null,
    repairedValueJson: null,
  })),
})

function extract(finalReview = true) {
  return extractDynamicFormDelta({
    ownerId: 'profissional-1',
    templateVersionKey: 'v1',
    manifest,
    currentValues: { queixa: '', hipoteses: null },
    segments,
    finalReview,
  })
}

const emptyResult = { quarantine: [], riskAlerts: [], reviewOnlyAssessments: [] }

test('o modelo recebe contexto enxuto: referencias curtas, sem ids internos nem valores vazios', async (t) => {
  const { handle, calls } = mockAi({ updates: [], ...emptyResult })
  t.after(() => handle.mock.restore())
  await extract(false)
  const sent = JSON.stringify(calls[0]!.input)
  assert.ok(sent.includes('"segmentRef":"S2"'))
  assert.ok(!sent.includes('cuid-c1'), 'ids internos nao devem ir ao modelo')
  assert.ok(!sent.includes('"currentValues":{"queixa"'), 'valores vazios nao devem ir ao modelo')
  assert.ok(sent.includes('regrasComuns'))
})

test('citacao com pequena diferenca e aceita e gravada com o texto real do segmento', async (t) => {
  const { handle } = mockAi({
    updates: [modelUpdate({
      fieldId: 'queixa',
      valueJson: JSON.stringify('Dor de cabeça há três dias.'),
      assertion: 'afirmado',
      // sem acento, "dores" no plural e referencia errada (S1): o servidor acha no S2
      evidence: [{ segmentRef: 'S1', quote: 'estou com dores de cabeca ha tres dias' }],
    })],
    ...emptyResult,
  }, sustained)
  t.after(() => handle.mock.restore())
  const result = await extract()
  assert.equal(result.updates.length, 1)
  const [evidence] = result.updates[0]!.evidence
  assert.equal(evidence!.segmentId, 'cuid-c1')
  assert.equal(evidence!.quote, 'Estou com dor de cabeça há três dias')
  assert.equal(evidence!.match, 'aproximada')
  assert.equal(result.updates[0]!.reviewStatus, 'nao_revisado')
})

test('"nega febre" registrado como febre vai para quarentena', async (t) => {
  const { handle } = mockAi({
    updates: [modelUpdate({
      fieldId: 'queixa',
      valueJson: JSON.stringify('Febre e dor de cabeça.'),
      assertion: 'afirmado',
      evidence: [{ segmentRef: 'S2', quote: 'mas nego febre' }],
    })],
    ...emptyResult,
  }, sustained)
  t.after(() => handle.mock.restore())
  const result = await extract()
  assert.deepEqual(result.updates, [])
  const item = result.quarantine.find((entry) => entry.kind === 'possivel_alucinacao')
  assert.match(item?.reason || '', /negacao perdida/)
})

test('negacao preservada passa com assercao negado', async (t) => {
  const { handle } = mockAi({
    updates: [modelUpdate({
      fieldId: 'queixa',
      valueJson: JSON.stringify('Nega febre e tosse.'),
      assertion: 'negado',
      evidence: [{ segmentRef: 'S2', quote: 'mas nego febre' }, { segmentRef: 'S2', quote: 'Também não tenho tosse' }],
    })],
    ...emptyResult,
  }, sustained)
  t.after(() => handle.mock.restore())
  const result = await extract()
  assert.equal(result.updates.length, 1)
  assert.equal(result.updates[0]!.assertion, 'negado')
})

test('suspeita registrada como diagnostico exige revisao com motivo', async (t) => {
  const { handle } = mockAi({
    updates: [modelUpdate({
      fieldId: 'hipoteses',
      valueJson: JSON.stringify('Sinusite.'),
      assertion: 'afirmado',
      evidence: [{ segmentRef: 'S3', quote: 'Fico com suspeita de sinusite' }],
    })],
    ...emptyResult,
  }, sustained)
  t.after(() => handle.mock.restore())
  const result = await extract()
  assert.equal(result.updates.length, 1)
  assert.equal(result.updates[0]!.reviewStatus, 'revisao_obrigatoria')
  assert.equal(result.updates[0]!.assertion, 'hipotetico')
  assert.match(result.updates[0]!.reviewReason || '', /hipotese/)
})

test('verificador repara valor parcialmente sustentado e exige revisao', async (t) => {
  const { handle } = mockAi({
    updates: [modelUpdate({
      fieldId: 'queixa',
      valueJson: JSON.stringify('Dor de cabeça há três dias, com náuseas.'),
      assertion: 'afirmado',
      evidence: [{ segmentRef: 'S2', quote: 'Estou com dor de cabeça há três dias' }],
    })],
    ...emptyResult,
  }, (items) => ({
    verdicts: items.map((item) => ({
      itemRef: item.itemRef,
      verdict: 'parcial',
      assertion: 'afirmado',
      problem: 'Nauseas nao aparecem nas falas.',
      repairedValueJson: JSON.stringify('Dor de cabeça há três dias.'),
    })),
  }))
  t.after(() => handle.mock.restore())
  const result = await extract()
  assert.equal(result.updates.length, 1)
  assert.equal(result.updates[0]!.value, 'Dor de cabeça há três dias.')
  assert.equal(result.updates[0]!.verification?.status, 'reparado')
  assert.equal(result.updates[0]!.reviewStatus, 'revisao_obrigatoria')
})

test('verificador barra valor nao sustentado', async (t) => {
  const { handle } = mockAi({
    updates: [modelUpdate({
      fieldId: 'queixa',
      valueJson: JSON.stringify('Dor de cabeça intensa há três dias.'),
      assertion: 'afirmado',
      evidence: [{ segmentRef: 'S2', quote: 'Estou com dor de cabeça há três dias' }],
    })],
    ...emptyResult,
  }, (items) => ({
    verdicts: items.map((item) => ({
      itemRef: item.itemRef,
      verdict: 'nao_sustentado',
      assertion: 'afirmado',
      problem: 'Intensidade nao foi relatada.',
      repairedValueJson: null,
    })),
  }))
  t.after(() => handle.mock.restore())
  const result = await extract()
  assert.deepEqual(result.updates, [])
  assert.ok(result.quarantine.some((item) => item.kind === 'possivel_alucinacao' && /Intensidade/.test(item.reason)))
})

test('se o verificador falhar, nada entra direto: tudo vira revisao obrigatoria', async (t) => {
  const { handle } = mockAi({
    updates: [modelUpdate({
      fieldId: 'queixa',
      valueJson: JSON.stringify('Dor de cabeça há três dias.'),
      assertion: 'afirmado',
      evidence: [{ segmentRef: 'S2', quote: 'Estou com dor de cabeça há três dias' }],
    })],
    ...emptyResult,
  })
  t.after(() => handle.mock.restore())
  const result = await extract()
  assert.equal(result.updates.length, 1)
  assert.equal(result.updates[0]!.reviewStatus, 'revisao_obrigatoria')
  assert.equal(result.updates[0]!.verification?.status, 'nao_verificado')
})

test('extracao incremental nao chama o verificador por padrao', async (t) => {
  const { handle, calls } = mockAi({
    updates: [modelUpdate({
      fieldId: 'queixa',
      valueJson: JSON.stringify('Dor de cabeça há três dias.'),
      assertion: 'afirmado',
      evidence: [{ segmentRef: 'S2', quote: 'Estou com dor de cabeça há três dias' }],
    })],
    ...emptyResult,
  })
  t.after(() => handle.mock.restore())
  const result = await extract(false)
  assert.equal(calls.length, 1)
  assert.equal(result.updates[0]!.reviewStatus, 'provisorio')
})

function mockDocument(sections: unknown) {
  return mock.method(structuredResponses, 'create', async () => ({
    data: { sections, warnings: [], requiresProfessionalReview: true },
    responseId: 'doc',
    usage,
  }))
}

function generate() {
  return generateDynamicClinicalDocument({
    ownerId: 'profissional-1',
    templateVersionKey: 'v1',
    manifest,
    documentKind: 'compartilhavel',
    format: 'SOAP',
    values: {},
    transcript: segments,
  })
}

const cited = (text: string, segmentRef: string, quote: string) => ({ text, kind: 'fato', evidence: [{ segmentRef, quote }] })

test('evolucao guarda a citacao de cada frase e remove frase sem sustentacao', async (t) => {
  const handle = mockDocument([
    {
      key: 'subjetivo',
      title: 'Subjetivo',
      sentences: [
        cited('Refere cefaleia há três dias.', 'S2', 'Estou com dor de cabeça há três dias'),
        cited('Nega febre.', 'S2', 'mas nego febre'),
        { text: 'Relata náuseas intensas.', kind: 'fato', evidence: [] },
        cited('Apresenta febre.', 'S2', 'mas nego febre'),
      ],
    },
    {
      key: 'objetivo',
      title: 'Objetivo',
      sentences: [
        { text: 'Não há exame físico registrado nesta consulta.', kind: 'insuficiencia', evidence: [] },
        cited('Profissional conduz a anamnese.', 'S1', 'O que trouxe a senhora hoje?'),
      ],
    },
    { key: 'avaliacao', title: 'Avaliação', sentences: [cited('Suspeita de sinusite, a esclarecer.', 'S3', 'suspeita de sinusite')] },
    { key: 'plano', title: 'Plano', sentences: [cited('Solicitado raio x dos seios da face.', 'S3', 'vamos pedir raio x dos seios da face')] },
  ])
  t.after(() => handle.mock.restore())
  const document = await generate()
  const subjective = document.sections.find((section) => section.key === 'subjetivo')!
  assert.deepEqual(subjective.sentences.map((sentence) => sentence.text), ['Refere cefaleia há três dias.', 'Nega febre.'])
  assert.equal(subjective.content, 'Refere cefaleia há três dias. Nega febre.')
  assert.ok(subjective.sentences.every((sentence) => sentence.evidence.length === 1))
  assert.equal(document.quality.removedSentences, 2)
  assert.ok(document.warnings.some((warning) => /2 frase\(s\) foram retiradas/.test(warning)))
  const objective = document.sections.find((section) => section.key === 'objetivo')!
  assert.equal(objective.sentences[0]!.kind, 'insuficiencia')
})

test('secao sem nenhuma frase citada continua falhando de forma fechada', async (t) => {
  const handle = mockDocument([
    { key: 'subjetivo', title: 'Subjetivo', sentences: [{ text: 'Relata náuseas.', kind: 'fato', evidence: [] }] },
    { key: 'objetivo', title: 'Objetivo', sentences: [cited('Conduz a anamnese.', 'S1', 'O que trouxe a senhora hoje?')] },
    { key: 'avaliacao', title: 'Avaliação', sentences: [cited('Suspeita de sinusite.', 'S3', 'suspeita de sinusite')] },
    { key: 'plano', title: 'Plano', sentences: [cited('Raio x.', 'S3', 'vamos pedir raio x dos seios da face')] },
  ])
  t.after(() => handle.mock.restore())
  await assert.rejects(generate(), /subjetivo nao possui evidencia/)
})
