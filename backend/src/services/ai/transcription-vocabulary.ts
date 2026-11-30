/**
 * Vocabulario e limpeza da transcricao.
 *
 * O modelo de fala erra mais em nomes de medicamentos e termos clinicos
 * ("losartana" vira "lo sartana", "escitalopram" vira "esse citalopram").
 * Um prompt com o vocabulario esperado reduz esses erros. O prompt e so
 * contexto: nunca contem dado do paciente.
 */

/** Termos frequentes em consultas de clinica geral e psicologia em pt-BR. */
export const BASE_CLINICAL_VOCABULARY = [
  // medicamentos comuns
  'dipirona', 'paracetamol', 'ibuprofeno', 'nimesulida', 'amoxicilina', 'azitromicina', 'cefalexina',
  'omeprazol', 'pantoprazol', 'losartana', 'enalapril', 'captopril', 'anlodipino', 'hidroclorotiazida',
  'atenolol', 'propranolol', 'metformina', 'glibenclamida', 'insulina', 'sinvastatina', 'atorvastatina',
  'levotiroxina', 'AAS', 'clopidogrel', 'varfarina', 'prednisona', 'dexametasona', 'loratadina',
  'desloratadina', 'salbutamol', 'budesonida', 'sertralina', 'fluoxetina', 'escitalopram', 'citalopram',
  'paroxetina', 'venlafaxina', 'desvenlafaxina', 'duloxetina', 'bupropiona', 'mirtazapina', 'trazodona',
  'amitriptilina', 'nortriptilina', 'clonazepam', 'alprazolam', 'diazepam', 'lorazepam', 'zolpidem',
  'quetiapina', 'risperidona', 'olanzapina', 'aripiprazol', 'haloperidol', 'lítio', 'carbonato de lítio',
  'ácido valproico', 'lamotrigina', 'carbamazepina', 'topiramato', 'gabapentina', 'pregabalina',
  'metilfenidato', 'lisdexanfetamina', 'anticoncepcional',
  // termos clinicos
  'cefaleia', 'enxaqueca', 'dispneia', 'disúria', 'polaciúria', 'náusea', 'vômito', 'diarreia',
  'constipação', 'epigastralgia', 'dor torácica', 'palpitação', 'taquicardia', 'síncope', 'tontura',
  'vertigem', 'parestesia', 'edema', 'febre', 'calafrio', 'tosse', 'coriza', 'odinofagia', 'sinusite',
  'hipertensão', 'diabetes', 'dislipidemia', 'hipotireoidismo', 'asma', 'DPOC', 'pressão arterial',
  'saturação', 'frequência cardíaca', 'glicemia', 'hemograma', 'raio x', 'eletrocardiograma',
  'ultrassom', 'tomografia', 'atestado', 'encaminhamento', 'retorno',
  // psicologia
  'ansiedade', 'crise de pânico', 'insônia', 'ideação suicida', 'autolesão', 'luto', 'anedonia',
  'ruminação', 'TDAH', 'TOC', 'TEPT', 'burnout', 'psiquiatra', 'CAPS', 'CVV', 'rede de apoio',
]

/**
 * O prompt da transcricao aceita poucas centenas de tokens; o que passa disso
 * e ignorado pelo modelo. Mantemos margem.
 */
const MAX_PROMPT_CHARACTERS = 900

const CONTEXT =
  'Transcrição de uma consulta clínica ou psicológica em português do Brasil. ' +
  'Preserve literalmente a conversa entre profissional, paciente e eventuais participantes, ' +
  'inclusive negações, hesitações relevantes, números, doses e tempos.'

function extraVocabulary(value = process.env.AI_TRANSCRIPTION_VOCABULARY) {
  return (value || '')
    .split(/[,;\n]/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2 && term.length <= 60)
}

/** Termos unicos, primeiro os especificos da consulta, depois a base. */
export function transcriptionVocabulary(keywords: string[] = []) {
  const seen = new Set<string>()
  const result: string[] = []
  for (const term of [...keywords, ...extraVocabulary(), ...BASE_CLINICAL_VOCABULARY]) {
    const clean = term.replace(/\s+/g, ' ').trim()
    const key = clean.toLocaleLowerCase('pt-BR')
    if (!clean || clean.length > 60 || seen.has(key)) continue
    seen.add(key)
    result.push(clean)
  }
  return result
}

export function buildTranscriptionPrompt(keywords: string[] = []) {
  let prompt = `${CONTEXT} Vocabulário possível:`
  for (const term of transcriptionVocabulary(keywords)) {
    const next = `${prompt} ${term},`
    if (next.length > MAX_PROMPT_CHARACTERS) break
    prompt = next
  }
  return prompt.replace(/,$/, '.')
}

/**
 * Remove lacos de repeticao tipicos de alucinacao do modelo de fala
 * ("obrigado obrigado obrigado...", a mesma frase varias vezes seguidas) sem
 * mexer em repeticoes naturais curtas ("nao, nao").
 */
export function collapseTranscriptRepetitions(text: string) {
  let result = text.replace(/\s+/g, ' ').trim()
  // A mesma sequencia de 3 a 8 palavras repetida 3+ vezes seguidas vira uma so;
  // para 1 ou 2 palavras ("muito, muito, muito") so a partir de 4 repeticoes.
  for (let size = 8; size >= 1; size -= 1) {
    const words = `(?:[\\p{L}\\p{N}'-]+[\\s,.;!?]*){${size}}`
    const extraRepeats = size <= 2 ? 3 : 2
    const pattern = new RegExp(`(${words})(?:\\1){${extraRepeats},}`, 'giu')
    result = result.replace(pattern, '$1')
  }
  return result.replace(/\s+/g, ' ').trim()
}
