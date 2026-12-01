/**
 * Regras puras de papel por turno, sem banco: qual participante cadastrado
 * sustenta uma relacao reconhecida pelo contexto e como gravar a correcao feita
 * pelo profissional em turnos especificos.
 */

export interface TurnRoleParticipant {
  id: string
  role: string
  active: boolean
}

export interface CorrectableTurn {
  speaker: 'Medico' | 'Paciente' | 'Terceiro' | 'Indefinido'
  text: string
  speakerDisplayName?: string
  roleSource?: 'automatico' | 'manual' | 'desconhecido'
  roleConfidence?: number | null
  contextualRelation?: string | null
  participantId?: string | null
}

/**
 * Papeis de participante que podem corresponder a cada relacao reconhecida pela
 * conversa. "Mae do paciente" pode ter sido cadastrada como responsavel,
 * familiar ou acompanhante; interprete so corresponde a interprete.
 */
const ROLES_BY_RELATION: Record<string, string[]> = {
  'Mãe do paciente': ['responsavel', 'familiar', 'acompanhante'],
  'Pai do paciente': ['responsavel', 'familiar', 'acompanhante'],
  'Responsável pelo paciente': ['responsavel', 'familiar', 'acompanhante'],
  'Familiar do paciente': ['familiar', 'responsavel', 'acompanhante'],
  Acompanhante: ['acompanhante', 'familiar', 'responsavel'],
  'Intérprete': ['interprete'],
  'Outro participante': ['outro'],
}

/**
 * Participante cadastrado que corresponde a relacao reconhecida pelo contexto.
 * So ha correspondencia com exatamente um participante ativo compativel: sem
 * cadastro, ou com dois candidatos (mae e pai cadastrados, por exemplo), a fala
 * fica sem participante e nao e tratada como relacao confiavel.
 */
export function participantForContextualRelation<T extends TurnRoleParticipant>(
  participants: T[],
  relation: string | null | undefined
): T | undefined {
  const roles = relation ? ROLES_BY_RELATION[relation] : undefined
  if (!roles) return undefined
  const candidates = participants.filter((participant) =>
    participant.active && roles.includes(participant.role)
  )
  return candidates.length === 1 ? candidates[0] : undefined
}

function speakerForParticipantRole(role: string): CorrectableTurn['speaker'] {
  if (role === 'profissional') return 'Medico'
  if (role === 'paciente') return 'Paciente'
  return 'Terceiro'
}

/**
 * Aplica a correcao do profissional aos turnos indicados. Com participante, o
 * turno passa a ser dele; com null, o turno vira Desconhecido e deixa de ser
 * usado pela IA. A correcao e sempre manual e substitui a confianca do modelo.
 */
export function applyTurnRoleCorrection<T extends CorrectableTurn>(
  turns: T[],
  turnIndexes: number[],
  participant: (TurnRoleParticipant & { displayName: string }) | null
): T[] {
  const selected = new Set(turnIndexes)
  return turns.map((turn, index) => {
    if (!selected.has(index)) return turn
    if (!participant) {
      return {
        ...turn,
        speaker: 'Indefinido',
        speakerDisplayName: 'Desconhecido',
        roleSource: 'manual',
        roleConfidence: null,
        contextualRelation: null,
        participantId: null,
      } as T
    }
    return {
      ...turn,
      speaker: speakerForParticipantRole(participant.role),
      speakerDisplayName: participant.displayName,
      roleSource: 'manual',
      roleConfidence: null,
      contextualRelation: null,
      participantId: participant.id,
    } as T
  })
}

/** Indices validos, sem repeticao e dentro da faixa; null se algum for invalido. */
export function validTurnIndexes(value: unknown, turnCount: number): number[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 500) return null
  const indexes = new Set<number>()
  for (const item of value) {
    if (!Number.isInteger(item) || item < 0 || item >= turnCount) return null
    indexes.add(item)
  }
  return Array.from(indexes).sort((a, b) => a - b)
}
