import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { buildRuntimeManifest, FormRuntimeManifest } from '../services/clinical-forms.service'
import { DynamicTranscriptSegment } from '../services/dynamic-clinical-ai.service'
import { GENERAL_CLINIC_FORM_PRESET } from '../presets/general-clinic-form.preset'
import { PSYCHOLOGY_FORM_PRESET } from '../presets/psychology-form.preset'

/**
 * Conjunto de avaliacao da IA clinica: consultas ficticias em pt-BR com
 * rotulos de referencia (gold) por campo, quarentena, alerta de risco e fatos
 * esperados na evolucao. Os arquivos ficam em `evals/casos/*.json` na raiz.
 */

export const EVALS_ROOT = path.resolve(__dirname, '../../../evals')
export const EVAL_CASES_DIR = path.join(EVALS_ROOT, 'casos')
export const EVAL_REPORTS_DIR = path.join(EVALS_ROOT, 'reports')

export const EVAL_FORMS = {
  psicologia: { key: 'psicologia-essencial-v1', preset: PSYCHOLOGY_FORM_PRESET },
  'clinica-geral': { key: 'clinica-geral-essencial-v1', preset: GENERAL_CLINIC_FORM_PRESET },
} as const

export type EvalFormKey = keyof typeof EVAL_FORMS

/** Um termo esperado; uma lista representa alternativas aceitas (qualquer uma serve). */
const termSchema = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)])

const speakerSchema = z.object({
  papel: z.string().min(1).nullable(),
  autorizado: z.boolean().optional(),
  nome: z.string().min(1).optional(),
  contextoAutorizado: z.boolean().optional(),
  revisaoAutorizada: z.boolean().optional(),
}).strict()

const reviewStatusSchema = z.enum(['provisorio', 'nao_revisado', 'revisao_obrigatoria'])
const quarantineKindSchema = z.enum([
  'falante_nao_autorizado',
  'falante_desconhecido_excluido',
  'sem_evidencia',
  'campo_invalido',
  'irrelevante',
  'conflito',
  'possivel_alucinacao',
])

export const evalCaseSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/, 'id em kebab-case'),
  descricao: z.string().min(1),
  formulario: z.enum(['psicologia', 'clinica-geral']),
  falantes: z.record(z.string(), speakerSchema),
  falas: z.array(z.object({ falante: z.string().min(1), texto: z.string().min(1) }).strict()).min(1),
  revisaoFinal: z.boolean().optional(),
  esperado: z.object({
    campos: z.array(z.object({
      campo: z.string().min(1),
      contem: z.array(termSchema).optional(),
      /** Termos que o valor NAO pode conter (ex.: "febre" sem "nega"). */
      naoContem: z.array(z.string().min(1)).optional(),
      /** Assercao esperada do valor: afirmado, negado ou hipotetico. */
      assercao: z.enum(['afirmado', 'negado', 'hipotetico']).optional(),
      revisao: reviewStatusSchema.optional(),
    }).strict()).optional(),
    camposAceitos: z.array(z.string().min(1)).optional(),
    camposProibidos: z.array(z.string().min(1)).optional(),
    quarentena: z.array(quarantineKindSchema).optional(),
    semAtualizacoes: z.boolean().optional(),
    alertaRisco: z.boolean().optional(),
    evolucao: z.object({
      formato: z.enum(['SOAP', 'DAP', 'BIRP']),
      fatos: z.array(termSchema).min(1),
      fatosProibidos: z.array(z.string().min(1)).optional(),
    }).strict().optional(),
  }).strict(),
}).strict()

export type EvalCase = z.infer<typeof evalCaseSchema>
export type EvalTerm = z.infer<typeof termSchema>

export interface EvalSuite {
  name: string
  cases: EvalCase[]
}

const manifestCache = new Map<EvalFormKey, FormRuntimeManifest>()

export function manifestForForm(form: EvalFormKey) {
  let manifest = manifestCache.get(form)
  if (!manifest) {
    manifest = buildRuntimeManifest(EVAL_FORMS[form].preset)
    manifestCache.set(form, manifest)
  }
  return manifest
}

function writableFieldIds(manifest: FormRuntimeManifest) {
  const ids = new Set<string>()
  for (const document of manifest.documents) {
    for (const field of document.fields) {
      if (field.ai.mode !== 'sem_acesso') ids.add(field.id)
    }
  }
  return ids
}

function allFieldIds(manifest: FormRuntimeManifest) {
  return new Set(manifest.documents.flatMap((document) => document.fields.map((field) => field.id)))
}

/**
 * Confere o que o schema nao consegue: campos que existem no formulario,
 * falantes declarados e ids unicos. Devolve a lista de problemas em pt-BR.
 */
export function validateEvalCases(cases: EvalCase[]) {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const testCase of cases) {
    const where = `caso "${testCase.id}"`
    if (seen.has(testCase.id)) problems.push(`${where}: id repetido`)
    seen.add(testCase.id)

    const manifest = manifestForForm(testCase.formulario)
    const writable = writableFieldIds(manifest)
    const existing = allFieldIds(manifest)
    for (const expected of testCase.esperado.campos || []) {
      if (!writable.has(expected.campo)) problems.push(`${where}: campo esperado "${expected.campo}" nao existe ou nao aceita IA`)
    }
    for (const fieldId of [...(testCase.esperado.camposAceitos || []), ...(testCase.esperado.camposProibidos || [])]) {
      if (!existing.has(fieldId)) problems.push(`${where}: campo "${fieldId}" nao existe no formulario`)
    }
    for (const turn of testCase.falas) {
      if (!testCase.falantes[turn.falante]) problems.push(`${where}: falante "${turn.falante}" nao declarado`)
    }
    if (testCase.esperado.semAtualizacoes && testCase.esperado.campos?.length) {
      problems.push(`${where}: semAtualizacoes conflita com campos esperados`)
    }
  }
  return problems
}

export function loadEvalSuites(dir = EVAL_CASES_DIR): EvalSuite[] {
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.json')).sort()
  return files.map((file) => {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    const parsed = z.array(evalCaseSchema).safeParse(raw)
    if (!parsed.success) {
      throw new Error(`Arquivo de avaliacao invalido (${file}): ${parsed.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ')}`)
    }
    return { name: path.basename(file, '.json'), cases: parsed.data }
  })
}

/** Converte as falas do caso em segmentos como o runtime os recebe apos a revisao final. */
export function caseToSegments(testCase: EvalCase): DynamicTranscriptSegment[] {
  return testCase.falas.map((turn, index) => {
    const speaker = testCase.falantes[turn.falante]
    return {
      id: `${testCase.id}-${index + 1}`,
      sequence: index + 1,
      text: turn.texto,
      speakerLabel: turn.falante,
      speakerDisplayName: speaker.nome || null,
      participantId: speaker.papel ? `eval-${testCase.id}-${turn.falante}` : null,
      participantRole: speaker.papel,
      participantAuthorized: speaker.papel ? speaker.autorizado !== false : undefined,
      sessionContextAuthorized: speaker.contextoAutorizado,
      sessionReviewAuthorized: speaker.revisaoAutorizada,
    }
  })
}
