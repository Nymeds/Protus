import type { DiarizationProvider } from './types'

/**
 * Diarizacao contextual: separa os turnos pelo conteudo da conversa ja transcrita,
 * com o modelo de linguagem, sem enviar o audio a mais ninguem. E o caminho padrao
 * depois de 26/02/2027 e o unico possivel quando a transcricao foi corrigida a mao.
 *
 * Os papeis (profissional, paciente, desconhecido) continuam passando pelas mesmas
 * regras de confianca e confirmacao do restante da revisao final.
 */
export const contextualDiarizationProvider: DiarizationProvider = {
  name: 'contextual',
  usesAudio: false,
  async diarize(input) {
    if (!input.transcript?.trim()) return []
    // Import tardio: review.service tambem depende do registro de fornecedores.
    const { diarizeTranscript } = await import('../../review.service')
    const turns = await diarizeTranscript(input.transcript)
    return turns.map((turn) => ({
      speaker: turn.diarizationLabel || turn.speaker,
      text: turn.text,
    }))
  },
}
