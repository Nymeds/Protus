/**
 * Casamento de citacoes com a transcricao.
 *
 * O modelo costuma citar com pequenas diferencas (acento, pontuacao, uma
 * palavra trocada, reticencias no meio). Em vez de descartar a evidencia, este
 * modulo procura no segmento o trecho mais parecido e devolve o TEXTO REAL do
 * segmento. A evidencia gravada continua literal; so a busca e tolerante.
 *
 * Travas que nunca afrouxam:
 * - negacao: o trecho achado e a citacao precisam ter as mesmas palavras de
 *   negacao ("nao", "nega", "sem", "nunca"...);
 * - numeros: todo numero citado precisa existir no trecho achado;
 * - tamanho minimo: citacao curta exige casamento exato.
 */

export type QuoteMatchKind = 'literal' | 'aproximada'

export interface QuoteMatch {
  /** Trecho copiado do texto original do segmento. */
  quote: string
  start: number
  end: number
  kind: QuoteMatchKind
  /** 1 = identico apos normalizacao. */
  similarity: number
}

interface Token {
  value: string
  start: number
  end: number
}

/** Similaridade minima entre citacao e trecho para aceitar o casamento aproximado. */
export const MIN_QUOTE_SIMILARITY = 0.82
/** Citacoes com menos palavras do que isso precisam casar exatamente. */
const MIN_TOKENS_FOR_FUZZY = 4
/** Segmentos muito longos sao comparados so de forma exata (custo). */
const MAX_SEGMENT_TOKENS_FOR_FUZZY = 1500

const NEGATION_TOKENS = new Set([
  'nao', 'nunca', 'jamais', 'nem', 'sem', 'nenhum', 'nenhuma', 'nada', 'ninguem',
  'nega', 'negou', 'nego', 'negam', 'negando', 'negativo', 'negativa', 'ausente', 'ausencia',
])

/** Numeros por extenso contam como numeros: "tres dias" nunca casa com "quatro dias". */
const NUMBER_WORDS = new Set([
  'zero', 'um', 'uma', 'dois', 'duas', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez',
  'onze', 'doze', 'treze', 'quatorze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
  'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa', 'cem', 'cento',
  'duzentos', 'trezentos', 'quinhentos', 'mil', 'meia', 'meio', 'primeiro', 'primeira', 'segundo', 'segunda',
])

function isNumeric(token: string) {
  return /\d/.test(token) || NUMBER_WORDS.has(token)
}

export function foldText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('pt-BR')
}

/** Palavras do texto (letras e numeros), sem acento, com a posicao no texto original. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  // A decomposicao NFD muda posicoes; por isso cada palavra e dobrada isoladamente.
  // Numero decimal ("36,8", "97.5") e uma palavra so: nunca casa com parte dele.
  for (const match of text.matchAll(/\d+(?:[.,]\d+)*(?![\p{L}\p{N}])|[\p{L}\p{N}]+/gu)) {
    tokens.push({
      value: foldText(match[0]),
      start: match.index!,
      end: match.index! + match[0].length,
    })
  }
  return tokens
}

function charDistance(a: string, b: string) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    previous = current
  }
  return previous[b.length]!
}

/** Custo de trocar uma palavra por outra: 0 igual, ~0,3 variacao (plural, erro de digitacao), 1 diferente. */
function substitutionCost(a: string, b: string) {
  if (a === b) return 0
  if (isNumeric(a) || isNumeric(b)) return 1
  const longest = Math.max(a.length, b.length)
  if (longest <= 3) return 1
  const ratio = charDistance(a, b) / longest
  return ratio <= 0.25 ? 0.3 : 1
}

function tokenEditDistance(quote: string[], window: string[]) {
  let previous = Array.from({ length: window.length + 1 }, (_, index) => index)
  for (let i = 1; i <= quote.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= window.length; j += 1) {
      current[j] = Math.min(
        previous[j]! + 1,
        current[j - 1]! + 1,
        previous[j - 1]! + substitutionCost(quote[i - 1]!, window[j - 1]!)
      )
    }
    previous = current
  }
  return previous[window.length]!
}

function negationSignature(tokens: string[]) {
  return tokens.filter((token) => NEGATION_TOKENS.has(token)).sort().join(' ')
}

function numbersPreserved(quote: string[], window: string[]) {
  const available = new Set(window.filter(isNumeric))
  return quote.filter(isNumeric).every((token) => available.has(token))
}

function exactTokenMatch(quote: Token[], segment: Token[]) {
  const needle = quote.map((token) => token.value)
  for (let start = 0; start + needle.length <= segment.length; start += 1) {
    let same = true
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (segment[start + offset]!.value !== needle[offset]) {
        same = false
        break
      }
    }
    if (same) return { start, end: start + needle.length - 1 }
  }
  return null
}

function bestFuzzyWindow(quote: Token[], segment: Token[]) {
  const needle = quote.map((token) => token.value)
  const haystack = segment.map((token) => token.value)
  const slack = Math.max(1, Math.ceil(needle.length * 0.25))
  let best: { start: number; end: number; similarity: number } | null = null
  for (let start = 0; start < haystack.length; start += 1) {
    for (
      let length = Math.max(1, needle.length - slack);
      length <= needle.length + slack && start + length <= haystack.length;
      length += 1
    ) {
      const window = haystack.slice(start, start + length)
      const similarity = 1 - tokenEditDistance(needle, window) / Math.max(needle.length, length)
      if (
        similarity >= MIN_QUOTE_SIMILARITY &&
        negationSignature(needle) === negationSignature(window) &&
        numbersPreserved(needle, window) &&
        (!best || similarity > best.similarity)
      ) {
        best = { start, end: start + length - 1, similarity }
      }
    }
  }
  return best
}

function matchPart(part: string, text: string, segmentTokens: Token[]) {
  const quoteTokens = tokenize(part)
  if (!quoteTokens.length) return null
  const exact = exactTokenMatch(quoteTokens, segmentTokens)
  if (exact) {
    return {
      start: segmentTokens[exact.start]!.start,
      end: segmentTokens[exact.end]!.end,
      exactText: foldText(text).includes(foldText(part.trim())),
      similarity: 1,
    }
  }
  if (
    quoteTokens.length < MIN_TOKENS_FOR_FUZZY ||
    segmentTokens.length > MAX_SEGMENT_TOKENS_FOR_FUZZY
  ) return null
  const fuzzy = bestFuzzyWindow(quoteTokens, segmentTokens)
  if (!fuzzy) return null
  return {
    start: segmentTokens[fuzzy.start]!.start,
    end: segmentTokens[fuzzy.end]!.end,
    exactText: false,
    similarity: fuzzy.similarity,
  }
}

const WORD_CHAR = /[\p{L}\p{N}]/u

/**
 * Posicao da citacao exata no texto, desde que ela nao comece nem termine no
 * meio de uma palavra ou numero: "pressao sistolica 12" nao e citacao de
 * "pressao sistolica 120", nem "febr" de "febre". Devolve -1 se nao houver.
 */
const DIGIT = /\d/

/** A posicao `at` (entre dois caracteres) fica no meio de uma palavra ou de um numero como "36,8"? */
function splitsToken(text: string, at: number) {
  const before = text[at - 1] || ''
  const after = text[at] || ''
  if (WORD_CHAR.test(before) && WORD_CHAR.test(after)) return true
  // Separador decimal: "36|,8" e "36,|8" cortam o numero.
  if (DIGIT.test(before) && /[.,]/.test(after) && DIGIT.test(text[at + 1] || '')) return true
  if (/[.,]/.test(before) && DIGIT.test(text[at - 2] || '') && DIGIT.test(after)) return true
  return false
}

export function literalIndexAtWordBoundary(quote: string, text: string) {
  let index = text.indexOf(quote)
  while (index >= 0) {
    if (!splitsToken(text, index) && !splitsToken(text, index + quote.length)) return index
    index = text.indexOf(quote, index + 1)
  }
  return -1
}

/**
 * Numeros que aparecem no texto como numeros inteiros (com virgula ou ponto
 * decimal), para comparar valor numerico com a citacao sem casar "12" em "120".
 */
export function numbersInText(text: string) {
  return Array.from(text.matchAll(/(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?(?![\p{L}\p{N}])/gu))
    .map((match) => Number(match[0].replace(',', '.')))
    .filter((value) => Number.isFinite(value))
}

/**
 * Procura a citacao no texto do segmento. Reticencias ("..." ou "…") separam
 * partes que precisam aparecer na mesma ordem; o trecho devolvido vai do inicio
 * da primeira ao fim da ultima. Devolve null quando nao ha trecho confiavel.
 */
export function matchQuoteInText(rawQuote: string, text: string): QuoteMatch | null {
  const quote = rawQuote.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim()
  if (!quote || !text) return null

  const literalIndex = literalIndexAtWordBoundary(quote, text)
  if (literalIndex >= 0) {
    return { quote, start: literalIndex, end: literalIndex + quote.length, kind: 'literal', similarity: 1 }
  }

  const parts = quote.split(/\s*(?:\.{3,}|…|\[\.\.\.\])\s*/).filter((part) => tokenize(part).length > 0)
  if (!parts.length) return null
  const segmentTokens = tokenize(text)
  let cursor = 0
  let first: number | null = null
  let last = 0
  let similaritySum = 0
  let allExact = parts.length === 1
  for (const part of parts) {
    const offsetTokens = segmentTokens.filter((token) => token.start >= cursor)
    const found = matchPart(part, text.slice(cursor), offsetTokens)
    if (!found) return null
    if (first === null) first = found.start
    last = found.end
    cursor = found.end
    similaritySum += found.similarity
    allExact = allExact && found.exactText
  }
  if (first === null) return null
  const similarity = Number((similaritySum / parts.length).toFixed(3))
  return {
    quote: text.slice(first, last),
    start: first,
    end: last,
    // Diferenca apenas de caixa/acento/espacos ainda e uma citacao literal.
    kind: allExact && similarity === 1 ? 'literal' : 'aproximada',
    similarity,
  }
}

/** Quantidade de palavras significativas da citacao (para os limites de tamanho). */
export function quoteWordCount(quote: string) {
  return tokenize(quote).length
}
