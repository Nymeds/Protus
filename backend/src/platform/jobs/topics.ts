/**
 * Tarefas persistentes do backend. Cada tarefa nasce como OutboxEvent (na mesma
 * transacao da alteracao que a motivou) e e executada pelo worker via pg-boss.
 *
 * Payloads levam apenas referencias: nada de texto clinico, audio ou nomes.
 */
export const JOB_TOPICS = {
  /** Transcreve um bloco de audio confirmado e anexa os segmentos na ordem da gravacao. */
  transcribeAudioBlock: 'captura-transcrever-bloco',
  /** Interpretacao incremental do formulario a partir dos segmentos novos. */
  interpretConsultation: 'consulta-interpretar',
} as const

export type JobTopic = (typeof JOB_TOPICS)[keyof typeof JOB_TOPICS]

export interface JobPayloads {
  [JOB_TOPICS.transcribeAudioBlock]: { blockId: string; consultationId: string; userId: string }
  [JOB_TOPICS.interpretConsultation]: { consultationId: string; userId: string }
}

/**
 * Politica de cada fila:
 * - transcricao: uma tarefa por bloco (singletonKey = bloco), com novas tentativas;
 * - interpretacao: "stately" por consulta, no maximo uma em execucao e uma na fila.
 *   Rajadas de segmentos viram uma unica rodada que le tudo o que chegou.
 */
export const JOB_QUEUE_OPTIONS: Record<JobTopic, {
  policy: 'standard' | 'stately'
  retryLimit: number
  retryDelay: number
  retryBackoff: boolean
  expireInSeconds: number
}> = {
  [JOB_TOPICS.transcribeAudioBlock]: {
    policy: 'standard',
    retryLimit: 4,
    retryDelay: 3,
    retryBackoff: true,
    expireInSeconds: 180,
  },
  [JOB_TOPICS.interpretConsultation]: {
    policy: 'stately',
    retryLimit: 5,
    retryDelay: 2,
    retryBackoff: true,
    expireInSeconds: 300,
  },
}

export function isJobTopic(value: string): value is JobTopic {
  return Object.values(JOB_TOPICS).includes(value as JobTopic)
}
