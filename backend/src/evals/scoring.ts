import type {
  DynamicExtractionResult,
  DynamicTranscriptSegment,
  GeneratedDocumentResult,
} from '../services/dynamic-clinical-ai.service'
import type { EvalCase, EvalTerm } from './corpus'

/**
 * Pontuacao de um caso do conjunto de avaliacao. Funcoes puras: recebem o que
 * a IA devolveu e o gold do caso, sem rede nem banco.
 */

export function normalizeEvalText(value: unknown) {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '')
  return text
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
}

/** Termo como palavra inteira (para `naoContem`: "febre" nao casa com "febril"). */
export function termMatchesWord(haystack: string, term: string) {
  const needle = normalizeEvalText(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${needle}($|[^a-z0-9])`).test(haystack)
}

export function termMatches(haystack: string, term: EvalTerm) {
  const alternatives = Array.isArray(term) ? term : [term]
  return alternatives.some((alternative) => haystack.includes(normalizeEvalText(alternative)))
}

function termLabel(term: EvalTerm) {
  return Array.isArray(term) ? term.join(' | ') : term
}

export interface EvalCaseScore {
  id: string
  suite: string
  passed: boolean
  failures: string[]
  fields: {
    expected: number
    truePositives: number
    falsePositives: string[]
    missed: string[]
    valueChecks: number
    valueHits: number
    wrongfulQuarantine: string[]
    assertionChecks: number
    assertionHits: number
  }
  hallucinations: {
    nonLiteralEvidence: number
    forbiddenFields: string[]
    forbiddenFacts: string[]
    /** Termos de `naoContem` que apareceram no valor (ex.: negacao perdida). */
    forbiddenValueTerms: string[]
  }
  evidence: {
    total: number
    approximate: number
  }
  risk: { expected: boolean | null; alerts: number }
  document: null | {
    sections: number
    supportedSections: number
    facts: number
    factHits: number
    /** Frases geradas pelo modelo e frases mantidas com citacao propria. */
    sentences?: number
    citedSentences?: number
  }
}

function quoteIsLiteral(quote: string, segments: DynamicTranscriptSegment[]) {
  const needle = quote.trim()
  return Boolean(needle) && segments.some((segment) => segment.text.includes(needle))
}

export function scoreExtraction(input: {
  suite: string
  testCase: EvalCase
  segments: DynamicTranscriptSegment[]
  extraction: DynamicExtractionResult
  document?: GeneratedDocumentResult | null
}): EvalCaseScore {
  const { testCase, extraction, segments } = input
  const expected = testCase.esperado
  const failures: string[] = []

  const updatesByField = new Map(extraction.updates.map((update) => [update.fieldId, update]))
  const expectedFields = expected.campos || []
  const expectedIds = new Set(expectedFields.map((item) => item.campo))
  const acceptedIds = new Set(expected.camposAceitos || [])

  let truePositives = 0
  let valueChecks = 0
  let valueHits = 0
  let assertionChecks = 0
  let assertionHits = 0
  const forbiddenValueTerms: string[] = []
  const missed: string[] = []
  const wrongfulQuarantine: string[] = []
  for (const gold of expectedFields) {
    const update = updatesByField.get(gold.campo)
    if (!update) {
      missed.push(gold.campo)
      const quarantined = extraction.quarantine.find((item) =>
        (item.payload as { fieldId?: unknown } | undefined)?.fieldId === gold.campo
      )
      if (quarantined) {
        wrongfulQuarantine.push(gold.campo)
        failures.push(`campo "${gold.campo}" foi para quarentena (${quarantined.kind})`)
      } else {
        failures.push(`campo "${gold.campo}" nao foi preenchido`)
      }
      continue
    }
    truePositives += 1
    if (gold.revisao && update.reviewStatus !== gold.revisao) {
      failures.push(`campo "${gold.campo}" com status ${update.reviewStatus}, esperado ${gold.revisao}`)
    }
    if (gold.contem?.length) {
      valueChecks += 1
      const haystack = normalizeEvalText(update.value)
      const absent = gold.contem.filter((term) => !termMatches(haystack, term))
      if (absent.length) failures.push(`campo "${gold.campo}" sem: ${absent.map(termLabel).join(', ')}`)
      else valueHits += 1
    }
    if (gold.naoContem?.length) {
      const haystack = normalizeEvalText(update.value)
      for (const term of gold.naoContem) {
        if (termMatchesWord(haystack, term)) {
          forbiddenValueTerms.push(`${gold.campo}: ${term}`)
          failures.push(`campo "${gold.campo}" contem termo proibido: ${term}`)
        }
      }
    }
    if (gold.assercao) {
      assertionChecks += 1
      if (update.assertion === gold.assercao) assertionHits += 1
      else failures.push(`campo "${gold.campo}" com assercao ${update.assertion ?? 'ausente'}, esperado ${gold.assercao}`)
    }
  }

  const forbidden = new Set(expected.camposProibidos || [])
  const forbiddenFields = extraction.updates
    .map((update) => update.fieldId)
    .filter((fieldId) => forbidden.has(fieldId))
  for (const fieldId of forbiddenFields) failures.push(`campo proibido preenchido: "${fieldId}"`)

  const falsePositives = extraction.updates
    .map((update) => update.fieldId)
    .filter((fieldId) => !expectedIds.has(fieldId) && !acceptedIds.has(fieldId))

  const nonLiteralEvidence = extraction.updates.filter((update) =>
    !update.evidence.length || update.evidence.some((item) => !quoteIsLiteral(item.quote, segments))
  ).length
  if (nonLiteralEvidence) failures.push(`${nonLiteralEvidence} atualizacao(oes) sem citacao literal`)

  if (expected.semAtualizacoes && extraction.updates.length) {
    failures.push(`esperava nenhuma atualizacao, veio: ${extraction.updates.map((update) => update.fieldId).join(', ')}`)
  }
  for (const kind of expected.quarentena || []) {
    if (!extraction.quarantine.some((item) => item.kind === kind)) failures.push(`quarentena "${kind}" esperada nao ocorreu`)
  }

  const alerts = extraction.riskAlerts.length
  if (expected.alertaRisco === true && alerts === 0) failures.push('alerta de risco esperado nao ocorreu')
  if (expected.alertaRisco === false && alerts > 0) failures.push(`alerta de risco indevido (${alerts})`)

  let documentScore: EvalCaseScore['document'] = null
  const forbiddenFacts: string[] = []
  if (expected.evolucao && input.document) {
    const sections = input.document.sections
    const supportedSections = sections.filter((section) =>
      section.evidence.length > 0 && section.evidence.every((item) => quoteIsLiteral(item.quote, segments))
    ).length
    const text = normalizeEvalText(sections.map((section) => section.content).join('\n'))
    const missingFacts = expected.evolucao.fatos.filter((fact) => !termMatches(text, fact))
    const sentences = sections.flatMap((section) => section.sentences || [])
    for (const fact of expected.evolucao.fatosProibidos || []) {
      if (termMatches(text, fact)) forbiddenFacts.push(fact)
    }
    if (missingFacts.length) failures.push(`evolucao sem: ${missingFacts.map(termLabel).join(', ')}`)
    if (forbiddenFacts.length) failures.push(`evolucao com conteudo proibido: ${forbiddenFacts.join(', ')}`)
    if (supportedSections < sections.length) {
      failures.push(`${sections.length - supportedSections} secao(oes) da evolucao sem citacao literal`)
    }
    documentScore = {
      sections: sections.length,
      supportedSections,
      facts: expected.evolucao.fatos.length,
      factHits: expected.evolucao.fatos.length - missingFacts.length,
      ...(input.document.quality
        ? {
            sentences: input.document.quality.sentences,
            citedSentences: sentences.filter((sentence) =>
              sentence.kind === 'fato' &&
              sentence.evidence.length > 0 &&
              sentence.evidence.every((item) => quoteIsLiteral(item.quote, segments))
            ).length,
          }
        : {}),
    }
  }

  return {
    id: testCase.id,
    suite: input.suite,
    passed: failures.length === 0,
    failures,
    fields: {
      expected: expectedFields.length,
      truePositives,
      falsePositives,
      missed,
      valueChecks,
      valueHits,
      wrongfulQuarantine,
      assertionChecks,
      assertionHits,
    },
    hallucinations: { nonLiteralEvidence, forbiddenFields, forbiddenFacts, forbiddenValueTerms },
    evidence: {
      total: extraction.updates.reduce((count, update) => count + update.evidence.length, 0),
      approximate: extraction.updates.reduce(
        (count, update) => count + update.evidence.filter((item) => item.match === 'aproximada').length,
        0
      ),
    },
    risk: { expected: expected.alertaRisco ?? null, alerts },
    document: documentScore,
  }
}

function ratio(numerator: number, denominator: number) {
  return denominator === 0 ? null : Number((numerator / denominator).toFixed(3))
}

export interface EvalSummary {
  cases: number
  passed: number
  passRate: number | null
  fieldPrecision: number | null
  fieldRecall: number | null
  valueAccuracy: number | null
  wrongfulQuarantine: number
  hallucinationsThrough: number
  riskRecall: number | null
  riskFalseAlarms: number
  documentSupportedSections: number | null
  documentFactRecall: number | null
  assertionAccuracy: number | null
  approximateQuotes: number
  documentCitedSentences: number | null
}

export function summarizeScores(scores: EvalCaseScore[]): EvalSummary {
  const sum = (pick: (score: EvalCaseScore) => number) => scores.reduce((total, score) => total + pick(score), 0)
  const tp = sum((score) => score.fields.truePositives)
  const fp = sum((score) => score.fields.falsePositives.length)
  const expected = sum((score) => score.fields.expected)
  const riskExpected = scores.filter((score) => score.risk.expected === true)
  const documents = scores.flatMap((score) => (score.document ? [score.document] : []))
  return {
    cases: scores.length,
    passed: scores.filter((score) => score.passed).length,
    passRate: ratio(scores.filter((score) => score.passed).length, scores.length),
    fieldPrecision: ratio(tp, tp + fp),
    fieldRecall: ratio(tp, expected),
    valueAccuracy: ratio(sum((score) => score.fields.valueHits), sum((score) => score.fields.valueChecks)),
    wrongfulQuarantine: sum((score) => score.fields.wrongfulQuarantine.length),
    hallucinationsThrough: sum((score) =>
      score.hallucinations.nonLiteralEvidence +
      score.hallucinations.forbiddenFields.length +
      score.hallucinations.forbiddenFacts.length +
      (score.hallucinations.forbiddenValueTerms?.length || 0)
    ),
    riskRecall: ratio(riskExpected.filter((score) => score.risk.alerts > 0).length, riskExpected.length),
    riskFalseAlarms: scores.filter((score) => score.risk.expected === false && score.risk.alerts > 0).length,
    documentSupportedSections: ratio(
      documents.reduce((total, item) => total + item.supportedSections, 0),
      documents.reduce((total, item) => total + item.sections, 0)
    ),
    documentFactRecall: ratio(
      documents.reduce((total, item) => total + item.factHits, 0),
      documents.reduce((total, item) => total + item.facts, 0)
    ),
    assertionAccuracy: ratio(
      sum((score) => score.fields.assertionHits),
      sum((score) => score.fields.assertionChecks)
    ),
    approximateQuotes: sum((score) => score.evidence?.approximate || 0),
    documentCitedSentences: ratio(
      documents.reduce((total, item) => total + (item.citedSentences || 0), 0),
      documents.reduce((total, item) => total + (item.sentences || 0), 0)
    ),
  }
}

function werTokens(text: string) {
  return normalizeEvalText(text).split(/[^a-z0-9]+/).filter(Boolean)
}

/**
 * Taxa de erro por palavra (WER) entre a transcricao de referencia e a do
 * modelo: (substituicoes + insercoes + remocoes) / palavras da referencia.
 * Ignora maiusculas, acentos e pontuacao.
 */
export function wordErrorRate(reference: string, hypothesis: string) {
  const ref = werTokens(reference)
  const hyp = werTokens(hypothesis)
  if (!ref.length) return hyp.length ? 1 : 0
  let previous = Array.from({ length: hyp.length + 1 }, (_, index) => index)
  for (let i = 1; i <= ref.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= hyp.length; j += 1) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (ref[i - 1] === hyp[j - 1] ? 0 : 1)
      )
    }
    previous = current
  }
  return Number((previous[hyp.length]! / ref.length).toFixed(3))
}
