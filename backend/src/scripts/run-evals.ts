import fs from 'node:fs'
import path from 'node:path'
import {
  caseToSegments,
  EVAL_FORMS,
  EVAL_REPORTS_DIR,
  EvalCase,
  loadEvalSuites,
  manifestForForm,
  validateEvalCases,
} from '../evals/corpus'
import { EvalCaseScore, scoreExtraction, summarizeScores } from '../evals/scoring'
import { aiRunRecorder } from '../services/ai-run.service'
import {
  DYNAMIC_DOCUMENT_PROMPT_VERSION,
  DYNAMIC_EXTRACTION_PROMPT_VERSION,
  extractDynamicFormDelta,
  generateDynamicClinicalDocument,
} from '../services/dynamic-clinical-ai.service'
import { SEMANTIC_VERIFIER_PROMPT_VERSION, semanticVerifierMode } from '../services/ai/semantic-verifier'

/**
 * Executa o conjunto de avaliacao (`evals/casos`).
 *
 *   npm run eval                          valida o corpus, sem rede
 *   npm run eval -- --execute             roda tudo contra o modelo configurado
 *   npm run eval -- --execute --suite psicologia --caso ansiedade-insonia
 *   npm run eval -- --execute --sem-evolucao
 *
 * O relatorio (JSON + Markdown) vai para `evals/reports/`.
 */

// A avaliacao usa um profissional ficticio que nao existe no banco: nada vai para AiRun.
aiRunRecorder.record = async () => null

function argValues(name: string) {
  const values: string[] = []
  process.argv.forEach((arg, index) => {
    if (arg === name && process.argv[index + 1]) values.push(...process.argv[index + 1].split(','))
  })
  return values
}

function valuesFromUpdates(updates: Array<{ fieldId: string; value: unknown }>) {
  return Object.fromEntries(updates.map((update) => [update.fieldId, update.value]))
}

function pct(value: number | null) {
  return value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`
}

function markdownReport(report: {
  startedAt: string
  models: Record<string, string>
  promptVersions: Record<string, string>
  summary: ReturnType<typeof summarizeScores>
  scores: EvalCaseScore[]
  usage: { inputTokens: number; outputTokens: number; latencyMs: number }
}) {
  const s = report.summary
  const lines = [
    `# Avaliacao da IA clinica — ${report.startedAt}`,
    '',
    `Modelos: ${Object.entries(report.models).map(([key, value]) => `${key}=${value}`).join(', ')}`,
    `Prompts: ${Object.entries(report.promptVersions).map(([key, value]) => `${key}=${value}`).join(', ')}`,
    `Tokens: ${report.usage.inputTokens} entrada, ${report.usage.outputTokens} saida. Tempo total: ${(report.usage.latencyMs / 1000).toFixed(1)} s.`,
    '',
    '| Metrica | Valor |',
    '|---|---|',
    `| Casos aprovados | ${s.passed}/${s.cases} (${pct(s.passRate)}) |`,
    `| Precisao por campo | ${pct(s.fieldPrecision)} |`,
    `| Recall por campo | ${pct(s.fieldRecall)} |`,
    `| Valor correto no campo | ${pct(s.valueAccuracy)} |`,
    `| Quarentena indevida | ${s.wrongfulQuarantine} |`,
    `| Alucinacoes que passaram | ${s.hallucinationsThrough} |`,
    `| Recall de alerta de risco | ${pct(s.riskRecall)} |`,
    `| Alertas de risco indevidos | ${s.riskFalseAlarms} |`,
    `| Secoes da evolucao com citacao | ${pct(s.documentSupportedSections)} |`,
    `| Fatos esperados na evolucao | ${pct(s.documentFactRecall)} |`,
    `| Frases da evolucao com citacao propria | ${pct(s.documentCitedSentences)} |`,
    `| Assercao correta (afirmado/negado/hipotetico) | ${pct(s.assertionAccuracy)} |`,
    `| Citacoes recuperadas por casamento aproximado | ${s.approximateQuotes} |`,
    '',
    '## Casos que falharam',
    '',
  ]
  const failed = report.scores.filter((score) => !score.passed)
  if (!failed.length) lines.push('Nenhum.')
  for (const score of failed) {
    lines.push(`- **${score.suite}/${score.id}**: ${score.failures.join('; ')}`)
  }
  return `${lines.join('\n')}\n`
}

async function main() {
  const suites = loadEvalSuites()
  const suiteFilter = argValues('--suite')
  const caseFilter = argValues('--caso')
  const selected = suites
    .filter((suite) => !suiteFilter.length || suiteFilter.includes(suite.name))
    .map((suite) => ({
      ...suite,
      cases: suite.cases.filter((testCase) => !caseFilter.length || caseFilter.includes(testCase.id)),
    }))
    .filter((suite) => suite.cases.length)

  const problems = validateEvalCases(suites.flatMap((suite) => suite.cases))
  if (problems.length) {
    console.error(`Corpus invalido:\n- ${problems.join('\n- ')}`)
    process.exitCode = 1
    return
  }
  const total = selected.reduce((count, suite) => count + suite.cases.length, 0)
  if (!total) throw new Error('Nenhum caso corresponde aos filtros informados')

  if (!process.argv.includes('--execute')) {
    console.log(`Corpus valido: ${total} caso(s) em ${selected.map((suite) => `${suite.name} (${suite.cases.length})`).join(', ')}.`)
    console.log('Use npm run eval -- --execute para avaliar o modelo configurado (chama a OpenAI).')
    return
  }
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY e obrigatoria para executar a avaliacao')

  const withDocument = !process.argv.includes('--sem-evolucao')
  const startedAt = new Date()
  const scores: EvalCaseScore[] = []
  const usage = { inputTokens: 0, outputTokens: 0, latencyMs: 0 }
  let index = 0

  for (const suite of selected) {
    for (const testCase of suite.cases as EvalCase[]) {
      index += 1
      const manifest = manifestForForm(testCase.formulario)
      const segments = caseToSegments(testCase)
      const caseStarted = Date.now()
      try {
        const extraction = await extractDynamicFormDelta({
          ownerId: 'eval-owner',
          templateVersionKey: `${EVAL_FORMS[testCase.formulario].key}-eval`,
          manifest,
          currentValues: {},
          segments,
          finalReview: testCase.revisaoFinal !== false,
        })
        usage.inputTokens += (extraction.usage?.inputTokens || 0) + (extraction.verifierUsage?.inputTokens || 0)
        usage.outputTokens += (extraction.usage?.outputTokens || 0) + (extraction.verifierUsage?.outputTokens || 0)

        const document = withDocument && testCase.esperado.evolucao
          ? await generateDynamicClinicalDocument({
            ownerId: 'eval-owner',
            templateVersionKey: `${EVAL_FORMS[testCase.formulario].key}-eval`,
            manifest,
            documentKind: 'compartilhavel',
            format: testCase.esperado.evolucao.formato,
            values: valuesFromUpdates(extraction.updates),
            transcript: segments,
          })
          : null
        usage.inputTokens += document?.usage.inputTokens || 0
        usage.outputTokens += document?.usage.outputTokens || 0

        const score = scoreExtraction({ suite: suite.name, testCase, segments, extraction, document })
        scores.push(score)
        console.log(`[${index}/${total}] ${score.passed ? 'ok   ' : 'FALHA'} ${suite.name}/${testCase.id}${score.passed ? '' : `: ${score.failures.join('; ')}`}`)
      } catch (error) {
        scores.push({
          id: testCase.id,
          suite: suite.name,
          passed: false,
          failures: [`erro na execucao: ${error instanceof Error ? error.message : String(error)}`],
          fields: { expected: testCase.esperado.campos?.length || 0, truePositives: 0, falsePositives: [], missed: [], valueChecks: 0, valueHits: 0, wrongfulQuarantine: [], assertionChecks: testCase.esperado.campos?.filter((item) => item.assercao).length || 0, assertionHits: 0 },
          hallucinations: { nonLiteralEvidence: 0, forbiddenFields: [], forbiddenFacts: [], forbiddenValueTerms: [] },
          evidence: { total: 0, approximate: 0 },
          risk: { expected: testCase.esperado.alertaRisco ?? null, alerts: 0 },
          document: null,
        })
        console.log(`[${index}/${total}] ERRO  ${suite.name}/${testCase.id}`)
      }
      usage.latencyMs += Date.now() - caseStarted
    }
  }

  const summary = summarizeScores(scores)
  const report = {
    startedAt: startedAt.toISOString(),
    models: {
      incremental: process.env.OPENAI_DYNAMIC_INCREMENTAL_MODEL || 'gpt-5.6-terra',
      final: process.env.OPENAI_DYNAMIC_FINAL_MODEL || 'gpt-5.6-sol',
    },
    promptVersions: {
      extracao: DYNAMIC_EXTRACTION_PROMPT_VERSION,
      evolucao: DYNAMIC_DOCUMENT_PROMPT_VERSION,
      verificador: semanticVerifierMode() === 'desligado' ? 'desligado' : SEMANTIC_VERIFIER_PROMPT_VERSION,
    },
    summary,
    usage,
    scores,
  }

  fs.mkdirSync(EVAL_REPORTS_DIR, { recursive: true })
  const stamp = startedAt.toISOString().slice(0, 16).replace(/[:T]/g, '-')
  const base = path.join(EVAL_REPORTS_DIR, `${stamp}-${DYNAMIC_EXTRACTION_PROMPT_VERSION}`)
  fs.writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`)
  fs.writeFileSync(`${base}.md`, markdownReport(report))

  console.table(Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, value ?? 'n/a'])))
  console.log(`Relatorio: ${base}.md`)
  if (summary.passed < summary.cases || summary.hallucinationsThrough > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
