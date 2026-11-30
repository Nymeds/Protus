import { foldText, tokenize } from './evidence-matching'

/**
 * Asserção clínica: o fato citado foi afirmado, negado ou é só uma hipótese /
 * pergunta? Detector deterministico no estilo NegEx, adaptado ao pt-BR.
 *
 * Ele é deliberadamente conservador: serve para barrar o erro clássico
 * ("nega febre" virando "febre"; "suspeita de pneumonia" virando
 * "pneumonia"; pergunta do profissional virando sintoma), não para classificar
 * tudo. Na dúvida, não acusa divergência.
 */

export type ClinicalAssertion = 'afirmado' | 'negado' | 'hipotetico'

/** Gatilhos fortes de negação: o que vem depois (até um terminador) está ausente. */
const NEGATION_TRIGGERS = [
  'nega', 'negou', 'nego', 'negam', 'negando', 'negaram',
  'nao tem', 'nao tenho', 'nao teve', 'nao tive', 'nao ha', 'nao houve',
  'nao apresenta', 'nao apresentou', 'nao apresento', 'nao sente', 'nao sinto', 'nao sentiu', 'nao senti',
  'nao relata', 'nao refere', 'nao referiu', 'nao usa', 'nao uso', 'nao faz uso', 'nao toma', 'nao tomo', 'nao tomou',
  'nao fuma', 'nao fumo', 'nao bebe', 'nao bebo', 'nao possui', 'nao possuo',
  'nunca teve', 'nunca tive', 'nunca fez', 'nunca fiz', 'nunca usou', 'nunca usei',
  'sem queixa de', 'sem queixas de', 'sem sinais de', 'sem sinal de', 'sem historico de', 'sem historia de',
  'ausencia de', 'nenhum', 'nenhuma', 'afasta', 'afastado', 'afastada', 'descartado', 'descartada', 'descarta',
]

/** Expressões que parecem negação mas não negam o achado ("não só", "sem dúvida"). */
const PSEUDO_NEGATIONS = ['nao so', 'nao apenas', 'sem duvida', 'nao sei se', 'nega que nao']

/** Gatilhos de hipótese/incerteza: o que vem depois não é fato confirmado. */
const HYPOTHESIS_TRIGGERS = [
  'suspeita de', 'suspeito de', 'suspeitamos de', 'hipotese de', 'hipotese diagnostica de', 'hipotese',
  'possivel', 'possiveis', 'possibilidade de', 'provavel', 'provaveis', 'provavelmente',
  'a esclarecer', 'a descartar', 'descartar', 'investigar', 'investigacao de',
  'pode ser', 'podia ser', 'poderia ser', 'talvez', 'sera que', 'parece ser', 'compativel com',
  'sugestivo de', 'sugestiva de', 'em investigacao', 'rule out',
]

/** Palavras que encerram o alcance de um gatilho. */
const SCOPE_TERMINATORS = new Set([
  'mas', 'porem', 'entretanto', 'contudo', 'todavia', 'embora', 'exceto', 'apesar', 'so', 'apenas',
  'relata', 'refere', 'tem', 'apresenta', 'sente', 'confirma', 'queixa',
  'vou', 'vamos', 'pedir', 'pedimos', 'peco', 'solicitar', 'solicito', 'solicitado', 'iniciar', 'manter',
  'retorno', 'retornar', 'encaminhar', 'encaminho', 'prescrevo', 'prescrever', 'orientado', 'oriento',
])

/** Alcance máximo (em palavras) de um gatilho, como no NegEx. */
const MAX_NEGATION_SCOPE_TOKENS = 6
const MAX_HYPOTHESIS_SCOPE_TOKENS = 4

const NEGATIVE_ANSWER_HEADS = new Set(['nao', 'nunca', 'jamais', 'nenhum', 'nenhuma', 'nada', 'negativo'])
const AFFIRMATIVE_ANSWER_HEADS = new Set(['sim', 'tenho', 'tive', 'isso', 'estou', 'exato', 'claro', 'uhum', 'aham', 'positivo', 'tambem'])
/** Palavras que podem completar uma resposta curta sem mudar seu sentido. */
const ANSWER_FILLERS = new Set([
  'sim', 'nao', 'tenho', 'tive', 'senhor', 'senhora', 'doutor', 'doutora', 'mesmo', 'isso', 'nunca', 'nada',
  'nenhum', 'nenhuma', 'estou', 'exato', 'claro', 'tambem', 'acho', 'que', 'uhum', 'aham', 'mais',
])

/** "Não.", "Não tenho, doutora", "Tenho sim": resposta curta e pura a uma pergunta. */
function shortAnswerAssertion(quote: string): ClinicalAssertion | null {
  const words = tokenize(quote).map((token) => token.value)
  if (!words.length || words.length > 4 || !words.every((word) => ANSWER_FILLERS.has(word))) return null
  if (NEGATIVE_ANSWER_HEADS.has(words[0]!)) return 'negado'
  if (AFFIRMATIVE_ANSWER_HEADS.has(words[0]!)) return 'afirmado'
  return null
}

const VALUE_NEGATION_MARKERS = [
  'nao', 'nega', 'negou', 'negado', 'negada', 'negativo', 'negativa', 'nunca', 'sem', 'nenhum', 'nenhuma',
  'ausencia', 'ausente', 'ausentes', 'afastado', 'afastada', 'descartado', 'descartada', 'nada',
  'falta', 'perda', 'dificuldade', 'reducao', 'diminuicao', 'diminuido', 'diminuida', 'pouco', 'pouca',
]

const VALUE_HYPOTHESIS_MARKERS = [
  'suspeita', 'hipotese', 'hipoteses', 'possivel', 'possibilidade', 'provavel', 'a esclarecer',
  'descartar', 'investigar', 'investigacao', 'avaliar', 'avaliacao', 'considerar', 'pergunta', 'perguntou',
  'questionado', 'questionada', 'talvez', 'duvida', 'incerto', 'incerta', 'se ', 'caso ', 'sugestivo',
  'sugestiva', 'compativel', 'em investigacao', 'pode ser', '?',
]

interface Sentence {
  text: string
  start: number
  end: number
}

function sentencesOf(text: string): Sentence[] {
  const sentences: Sentence[] = []
  const pattern = /[^.!?;\n]+[.!?;]*/g
  for (const match of text.matchAll(pattern)) {
    if (match[0].trim()) sentences.push({ text: match[0], start: match.index!, end: match.index! + match[0].length })
  }
  return sentences
}

function hasPhrase(folded: string, phrase: string) {
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${phrase.replace(/ /g, '\\s+')}(?=$|[^\\p{L}\\p{N}])`, 'u').test(folded)
}

function triggerScopes(sentence: string, triggers: string[], maxScope: number) {
  const tokens = tokenize(sentence).map((token) => token.value)
  const scoped = new Set<number>()
  const pseudo = new Set<number>()
  for (const phrase of PSEUDO_NEGATIONS) {
    const words = phrase.split(' ')
    for (let index = 0; index + words.length <= tokens.length; index += 1) {
      if (words.every((word, offset) => tokens[index + offset] === word)) {
        for (let offset = 0; offset < words.length; offset += 1) pseudo.add(index + offset)
      }
    }
  }
  for (const phrase of triggers) {
    const words = phrase.split(' ')
    for (let index = 0; index + words.length <= tokens.length; index += 1) {
      if (!words.every((word, offset) => tokens[index + offset] === word)) continue
      if (pseudo.has(index)) continue
      for (
        let cursor = index + words.length;
        cursor < tokens.length && cursor < index + words.length + maxScope;
        cursor += 1
      ) {
        if (SCOPE_TERMINATORS.has(tokens[cursor]!)) break
        scoped.add(cursor)
      }
    }
  }
  return { tokens, scoped }
}

/** Sentença inteira é uma pergunta (termina em "?"). */
function isQuestion(sentence: string) {
  return /\?\s*["'”’]?\s*$/.test(sentence.trim())
}

/**
 * Asserção de cada termo de interesse dentro de um trecho de fala.
 * `focusTokens` são palavras (sem acento) do valor; sem foco, avalia o trecho
 * inteiro. Um termo afirmado em qualquer ocorrência conta como afirmado.
 */
export function detectTokenAssertions(text: string, focusTokens?: Set<string>) {
  const result = new Map<string, ClinicalAssertion>()
  const rank: Record<ClinicalAssertion, number> = { hipotetico: 0, negado: 1, afirmado: 2 }
  for (const sentence of sentencesOf(text)) {
    const negation = triggerScopes(sentence.text, NEGATION_TRIGGERS, MAX_NEGATION_SCOPE_TOKENS)
    const hypothesis = triggerScopes(sentence.text, HYPOTHESIS_TRIGGERS, MAX_HYPOTHESIS_SCOPE_TOKENS)
    const question = isQuestion(sentence.text)
    negation.tokens.forEach((token, index) => {
      if (focusTokens ? !focusTokens.has(token) : token.length < 4) return
      const assertion: ClinicalAssertion = negation.scoped.has(index)
        ? 'negado'
        : hypothesis.scoped.has(index) || question ? 'hipotetico' : 'afirmado'
      const current = result.get(token)
      if (!current || rank[assertion] > rank[current]) result.set(token, assertion)
    })
  }
  return result
}

/** Asserção resumida de um trecho: negado/hipotético só se nenhum termo for afirmado. */
export function detectAssertion(text: string, focusTokens?: Set<string>): ClinicalAssertion {
  const values = Array.from(detectTokenAssertions(text, focusTokens).values())
  if (!values.length || values.includes('afirmado')) return 'afirmado'
  return values.includes('negado') ? 'negado' : 'hipotetico'
}

export function valueCarriesNegation(value: string) {
  const folded = ` ${foldText(value)} `
  return VALUE_NEGATION_MARKERS.some((marker) => hasPhrase(folded, marker))
}

export function valueCarriesHypothesis(value: string) {
  const folded = ` ${foldText(value)} `
  return VALUE_HYPOTHESIS_MARKERS.some((marker) =>
    marker === '?' ? folded.includes('?') : marker.endsWith(' ') ? folded.includes(` ${marker}`) : hasPhrase(folded, marker)
  )
}

/** Trecho do segmento que contém a citação, ampliado até as sentenças inteiras. */
export function sentenceContext(segmentText: string, quote: string) {
  const index = segmentText.indexOf(quote)
  if (index < 0) return quote
  const sentences = sentencesOf(segmentText)
  const end = index + quote.length
  const covering = sentences.filter((sentence) => sentence.end > index && sentence.start < end)
  if (!covering.length) return quote
  return segmentText.slice(covering[0]!.start, covering[covering.length - 1]!.end)
}

export interface AssertionCheckInput {
  value: string
  /** Asserção declarada pelo modelo, quando houver. */
  declared?: ClinicalAssertion | null
  evidence: Array<{
    quote: string
    segmentText: string
    /** Pergunta do profissional nunca vira fato do paciente. */
    speakerRole?: string | null
  }>
}

export interface AssertionCheckResult {
  /** Asserção que o servidor considera para o valor. */
  assertion: ClinicalAssertion
  /** Divergência grave: o valor afirma o que a fonte nega ou só supõe. */
  conflict: null | 'negacao_perdida' | 'hipotese_como_fato' | 'negacao_invertida'
  /** O modelo declarou algo diferente do que o texto mostra: revisão obrigatória. */
  needsReview: boolean
}

const STOP_WORDS = new Set([
  'para', 'com', 'uma', 'umas', 'uns', 'das', 'dos', 'que', 'por', 'como', 'mais', 'menos', 'esse', 'essa',
  'isso', 'este', 'esta', 'ele', 'ela', 'seu', 'sua', 'foi', 'tem', 'paciente', 'relata', 'refere', 'nega',
  'negou', 'apresenta', 'sente', 'quando', 'muito', 'pouco', 'desde', 'dias', 'semana', 'semanas',
])

/** Palavras de marcação (negação/hipótese) não são o conteúdo clínico em foco. */
const MARKER_WORDS = new Set(
  [...VALUE_NEGATION_MARKERS, ...VALUE_HYPOTHESIS_MARKERS, ...NEGATION_TRIGGERS, ...HYPOTHESIS_TRIGGERS]
    .flatMap((marker) => marker.trim().split(' '))
)

function contentTokens(value: string) {
  return new Set(
    tokenize(value)
      .map((token) => token.value)
      .filter((token) => token.length >= 4 && !STOP_WORDS.has(token) && !MARKER_WORDS.has(token))
  )
}

/**
 * Confere se o valor preserva a asserção da fonte. Só acusa conflito quando os
 * termos do valor que aparecem na evidência estão sob negação/hipótese na fala
 * e o valor não carrega nenhuma marca equivalente.
 */
export function checkValueAssertion(input: AssertionCheckInput): AssertionCheckResult {
  const valueTokens = contentTokens(input.value)
  const rank: Record<ClinicalAssertion, number> = { hipotetico: 0, negado: 1, afirmado: 2 }
  const tokenAssertions = new Map<string, ClinicalAssertion>()
  const answers: ClinicalAssertion[] = []
  for (const item of input.evidence) {
    const context = sentenceContext(item.segmentText, item.quote)
    const contextTokens = new Set(tokenize(context).map((token) => token.value))
    const focus = new Set(Array.from(valueTokens).filter((token) => contextTokens.has(token)))
    if (!focus.size) {
      // Resposta curta a uma pergunta ("Não.", "Tenho sim"): a asserção vem da resposta.
      const answer = isQuestion(context) ? null : shortAnswerAssertion(item.quote)
      if (answer) answers.push(answer)
      continue
    }
    const professionalQuestion = item.speakerRole === 'profissional' && isQuestion(context)
    for (const [token, detected] of detectTokenAssertions(context, focus)) {
      const assertion = professionalQuestion && detected === 'afirmado' ? 'hipotetico' : detected
      const current = tokenAssertions.get(token)
      if (!current || rank[assertion] > rank[current]) tokenAssertions.set(token, assertion)
    }
  }
  // Pergunta respondida: o termo perguntado assume a asserção da resposta.
  if (answers.length) {
    const answered: ClinicalAssertion = answers.includes('negado') ? 'negado' : 'afirmado'
    for (const [token, assertion] of tokenAssertions) {
      if (assertion === 'hipotetico') tokenAssertions.set(token, answered)
    }
  }

  const sourceValues = Array.from(tokenAssertions.values())
  const anyNegated = sourceValues.includes('negado')
  const anyHypothetical = sourceValues.includes('hipotetico')
  const allAffirmed = sourceValues.length > 0 && sourceValues.every((value) => value === 'afirmado')
  const valueNegated = valueCarriesNegation(input.value)
  const valueHypothetical = valueCarriesHypothesis(input.value)

  let conflict: AssertionCheckResult['conflict'] = null
  if (anyNegated && !valueNegated) conflict = 'negacao_perdida'
  else if (anyHypothetical && !valueHypothetical && !valueNegated) conflict = 'hipotese_como_fato'
  else if (
    input.declared === 'negado' &&
    allAffirmed &&
    // "dificuldade para dormir" usa marca de falta mas descreve um achado presente.
    !valueCarriesNegation(input.evidence.map((item) => item.quote).join(' '))
  ) conflict = 'negacao_invertida'

  const assertion: ClinicalAssertion = sourceValues.length && sourceValues.every((value) => value === 'negado')
    ? 'negado'
    : anyHypothetical && !sourceValues.includes('afirmado')
      ? 'hipotetico'
      : input.declared === 'negado' && valueNegated && !allAffirmed
        ? 'negado'
        : input.declared === 'hipotetico'
          ? 'hipotetico'
          : anyNegated && valueNegated && !sourceValues.includes('afirmado')
            ? 'negado'
            : 'afirmado'
  const needsReview = Boolean(
    (input.declared && input.declared !== assertion) ||
    assertion === 'hipotetico'
  )
  return { assertion, conflict, needsReview }
}
