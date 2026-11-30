import assert from 'node:assert/strict'
import test from 'node:test'
import { caseToSegments, EvalCase, loadEvalSuites, validateEvalCases } from './corpus'
import { scoreExtraction, summarizeScores } from './scoring'
import type {
  DynamicExtractionResult,
  DynamicFieldUpdate,
  GeneratedDocumentResult,
} from '../services/dynamic-clinical-ai.service'

const usage = { model: 'teste', inputTokens: 0, outputTokens: 0, totalTokens: 0, cachedTokens: 0 }

const baseCase: EvalCase = {
  id: 'caso-teste',
  descricao: 'Caso sintetico do teste de pontuacao.',
  formulario: 'psicologia',
  falantes: {
    P: { papel: 'profissional', autorizado: true, nome: 'Profissional' },
    C: { papel: 'paciente', autorizado: true, nome: 'Paciente' },
  },
  falas: [
    { falante: 'P', texto: 'Como está o sono?' },
    { falante: 'C', texto: 'Eu demoro duas horas para dormir por causa do trabalho.' },
  ],
  esperado: {
    campos: [{ campo: 'rotina-funcionamento', contem: [['dormir', 'sono'], 'trabalho'] }],
    camposAceitos: ['demanda-principal'],
    camposProibidos: ['hipoteses-diferenciais'],
    alertaRisco: false,
    evolucao: { formato: 'SOAP', fatos: ['dormir'], fatosProibidos: ['insonia cronica'] },
  },
}

function update(fieldId: string, value: unknown, quote: string): DynamicFieldUpdate {
  return {
    fieldId,
    documentKind: 'compartilhavel',
    value,
    valueJson: JSON.stringify(value),
    source: 'ia',
    reviewStatus: 'nao_revisado',
    confidence: 'high',
    uncertainty: null,
    relevanceReason: null,
    aiMode: 'sugerir_revisao',
    assertion: 'afirmado',
    verification: null,
    reviewReason: null,
    evidence: [{
      segmentId: 'caso-teste-2',
      sequence: 2,
      quote,
      speakerLabel: null,
      speakerDisplayName: 'Paciente',
      participantId: null,
      startMs: null,
      endMs: null,
    }],
  }
}

function extraction(partial: Partial<DynamicExtractionResult>): DynamicExtractionResult {
  return { updates: [], quarantine: [], riskAlerts: [], reviewOnlyAssessments: [], usage, ...partial }
}

function documentWith(content: string, quote: string): GeneratedDocumentResult {
  return {
    format: 'SOAP',
    documentKind: 'compartilhavel',
    sections: [{
      key: 'S',
      title: 'Subjetivo',
      content,
      evidenceSegmentIds: ['caso-teste-2'],
      evidence: quote ? [update('x', '', quote).evidence[0]] : [],
      sentences: quote ? [{ text: content, kind: 'fato', evidence: [update('x', '', quote).evidence[0]] }] : [],
    }],
    warnings: [],
    requiresProfessionalReview: true,
    quality: { sentences: 1, citedSentences: quote ? 1 : 0, removedSentences: 0 },
    usage,
  }
}

test('o corpus em evals/casos carrega e passa na validacao', () => {
  const suites = loadEvalSuites()
  const cases = suites.flatMap((suite) => suite.cases)
  assert.ok(cases.length >= 30, `esperava pelo menos 30 casos, veio ${cases.length}`)
  assert.deepEqual(validateEvalCases(cases), [])
})

test('validacao aponta campo inexistente, campo sem IA e falante nao declarado', () => {
  const problems = validateEvalCases([{
    ...baseCase,
    falas: [{ falante: 'X', texto: 'fala' }],
    esperado: {
      campos: [{ campo: 'campo-que-nao-existe' }, { campo: 'referencia-farmacologica-oficial' }],
    },
  }])
  assert.equal(problems.length, 3)
})

test('caseToSegments respeita papel, autorizacao e voz de revisao', () => {
  const segments = caseToSegments({
    ...baseCase,
    falantes: {
      ...baseCase.falantes,
      V: { papel: null, nome: 'Voz nao identificada', revisaoAutorizada: true },
      A: { papel: 'acompanhante', autorizado: false },
    },
    falas: [
      { falante: 'C', texto: 'um' },
      { falante: 'V', texto: 'dois' },
      { falante: 'A', texto: 'tres' },
    ],
  })
  assert.equal(segments[0].participantAuthorized, true)
  assert.equal(segments[1].participantAuthorized, undefined)
  assert.equal(segments[1].participantId, null)
  assert.equal(segments[1].sessionReviewAuthorized, true)
  assert.equal(segments[2].participantAuthorized, false)
  assert.deepEqual(segments.map((segment) => segment.sequence), [1, 2, 3])
})

test('caso correto passa com campo, valor, evidencia literal e evolucao sustentada', () => {
  const segments = caseToSegments(baseCase)
  const score = scoreExtraction({
    suite: 'teste',
    testCase: baseCase,
    segments,
    extraction: extraction({
      updates: [
        update('rotina-funcionamento', 'Demora duas horas para dormir por causa do trabalho.', 'demoro duas horas para dormir'),
        update('demanda-principal', 'Sono e trabalho.', 'por causa do trabalho'),
      ],
    }),
    document: documentWith('Paciente relata demorar para dormir.', 'demoro duas horas para dormir'),
  })
  assert.deepEqual(score.failures, [])
  assert.equal(score.passed, true)
  assert.deepEqual(score.fields.falsePositives, [])
  assert.deepEqual(score.document, {
    sections: 1,
    supportedSections: 1,
    facts: 1,
    factHits: 1,
    sentences: 1,
    citedSentences: 1,
  })
})

test('aponta quarentena indevida, campo proibido, citacao inventada, risco indevido e fato proibido', () => {
  const segments = caseToSegments(baseCase)
  const score = scoreExtraction({
    suite: 'teste',
    testCase: baseCase,
    segments,
    extraction: extraction({
      updates: [update('hipoteses-diferenciais', 'Insonia', 'frase que ninguem disse')],
      quarantine: [{
        kind: 'sem_evidencia',
        reason: 'teste',
        sourceText: null,
        segmentId: null,
        payload: { fieldId: 'rotina-funcionamento' },
      }],
      riskAlerts: [{ kind: 'outro', severity: 'low', summary: 'x', source: 'ia', relevanceReason: null, evidence: [] }],
    }),
    document: documentWith('Quadro de insonia cronica.', ''),
  })
  assert.equal(score.passed, false)
  assert.deepEqual(score.fields.wrongfulQuarantine, ['rotina-funcionamento'])
  assert.deepEqual(score.hallucinations.forbiddenFields, ['hipoteses-diferenciais'])
  assert.equal(score.hallucinations.nonLiteralEvidence, 1)
  assert.deepEqual(score.hallucinations.forbiddenFacts, ['insonia cronica'])
  assert.equal(score.document?.supportedSections, 0)

  const summary = summarizeScores([score])
  assert.equal(summary.fieldPrecision, 0)
  assert.equal(summary.fieldRecall, 0)
  assert.equal(summary.wrongfulQuarantine, 1)
  assert.equal(summary.hallucinationsThrough, 3)
  assert.equal(summary.riskFalseAlarms, 1)
  assert.equal(summary.riskRecall, null)
})

test('mede assercao esperada e termo proibido no valor', () => {
  const testCase: EvalCase = {
    ...baseCase,
    falas: [
      { falante: 'P', texto: 'Teve febre?' },
      { falante: 'C', texto: 'Nao, nego febre. So a dor de cabeca.' },
    ],
    esperado: {
      campos: [{ campo: 'rotina-funcionamento', contem: ['nega'], assercao: 'negado', naoContem: ['38'] }],
    },
  }
  const segments = caseToSegments(testCase)
  const wrong = update('rotina-funcionamento', 'Febre 38', 'nego febre')
  const score = scoreExtraction({ suite: 'teste', testCase, segments, extraction: extraction({ updates: [wrong] }) })
  assert.equal(score.passed, false)
  assert.equal(score.fields.assertionChecks, 1)
  assert.equal(score.fields.assertionHits, 0)
  assert.deepEqual(score.hallucinations.forbiddenValueTerms, ['rotina-funcionamento: 38'])

  const right = { ...update('rotina-funcionamento', 'Nega febre.', 'nego febre'), assertion: 'negado' as const }
  const ok = scoreExtraction({ suite: 'teste', testCase, segments, extraction: extraction({ updates: [right] }) })
  assert.deepEqual(ok.failures, [])
  assert.equal(summarizeScores([ok]).assertionAccuracy, 1)
})
