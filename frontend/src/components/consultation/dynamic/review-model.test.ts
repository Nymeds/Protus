import { describe, expect, it } from 'vitest'
import type {
  ClinicalFormDefinition,
  DynamicConsultationRuntime,
  DynamicEvidence,
  DynamicFieldValue,
  DynamicQuarantineItem,
} from '@/types/forms'
import {
  buildReviewQueue,
  formatFieldValue,
  getFieldProvenance,
  nextSelectionAfterResolve,
  parseQuarantinePayload,
  quarantineForField,
} from './review-model'

const NOW = '2026-11-30T12:00:00.000Z'

const evidence: DynamicEvidence = {
  segmentId: 'seg-2',
  sequence: 2,
  quote: 'dor de cabeça há três dias',
  speakerLabel: 'speaker_B',
  speakerDisplayName: 'Paciente',
  participantId: 'paciente',
  startMs: 6000,
  endMs: 9000,
}

const definition: ClinicalFormDefinition = {
  schemaVersion: 'clinical-form-v1',
  name: 'Teste',
  specialtyCode: 'clinica',
  defaultDocumentFormat: 'SOAP',
  documents: [{
    id: 'doc',
    kind: 'compartilhavel',
    label: 'Prontuário',
    icon: 'FileText',
    color: 'azul',
    tabs: [{
      id: 'anamnese',
      label: 'Anamnese',
      icon: 'ClipboardList',
      color: 'azul',
      elements: [
        {
          id: 'queixa', type: 'texto_curto', label: 'Queixa principal', color: 'azul', required: true,
          layout: { x: 0, y: 0, width: 600, height: 96, zIndex: 0, mobileOrder: 0 }, ai: { mode: 'preencher' },
        },
        {
          id: 'sintomas', type: 'selecao_multipla', label: 'Sintomas', color: 'azul', required: false,
          options: [{ id: 'febre', label: 'Febre' }, { id: 'nausea', label: 'Náusea' }],
          layout: { x: 0, y: 120, width: 600, height: 96, zIndex: 0, mobileOrder: 1 }, ai: { mode: 'preencher' },
        },
        {
          id: 'hipotese', type: 'texto_longo', label: 'Hipótese', color: 'azul', required: false,
          layout: { x: 0, y: 240, width: 600, height: 96, zIndex: 0, mobileOrder: 2 }, ai: { mode: 'preencher' },
        },
      ],
    }],
  }],
}

function aiValue(value: unknown, reviewStatus: string, extra: Partial<DynamicFieldValue> = {}): DynamicFieldValue {
  return {
    value,
    source: 'ia',
    reviewStatus,
    evidence: [evidence],
    revision: 1,
    updatedAt: NOW,
    confidence: 'high',
    uncertainty: null,
    history: [],
    ...extra,
  }
}

function quarantine(id: string, kind: string, payload: unknown): DynamicQuarantineItem {
  return {
    id,
    consultationId: 'c1',
    kind,
    reason: `motivo ${kind}`,
    status: 'pendente',
    sourceText: null,
    payloadJson: JSON.stringify(payload),
    resolvedBy: null,
    resolvedAt: null,
    createdAt: NOW,
  }
}

function runtime(values: Record<string, DynamicFieldValue>, items: DynamicQuarantineItem[] = []) {
  return {
    definition,
    documents: [
      { id: 'dc', kind: 'compartilhavel', title: 'Prontuário', status: 'rascunho', revision: 1, values },
      { id: 'dr', kind: 'restrito', title: 'Restrito', status: 'rascunho', revision: 0, values: {} },
    ],
    quarantine: items,
  } as unknown as DynamicConsultationRuntime
}

describe('getFieldProvenance', () => {
  it('marca sugestão não revisada com o trecho de origem', () => {
    const provenance = getFieldProvenance(aiValue('Cefaleia', 'nao_revisado'))
    expect(provenance).toMatchObject({ state: 'ia_nao_revisado', pending: true, tone: 'info' })
    expect(provenance?.evidence[0].quote).toBe('dor de cabeça há três dias')
  })

  it('expõe hipótese e revisão obrigatória vindas da etapa de precisão', () => {
    const provenance = getFieldProvenance(aiValue('Suspeita de enxaqueca', 'revisao_obrigatoria', {
      assertion: 'hipotetico',
      reviewReason: 'Registro hipotético: confirme antes de usar.',
    }))
    expect(provenance).toMatchObject({
      state: 'ia_revisao_obrigatoria',
      tone: 'warn',
      assertion: 'hipotetico',
      reviewReason: 'Registro hipotético: confirme antes de usar.',
    })
  })

  it('recupera a origem do histórico quando o profissional aceitou o valor sem alterar', () => {
    const provenance = getFieldProvenance({
      ...aiValue('Dipirona', 'confirmado'),
      source: 'manual',
      evidence: [],
      history: [
        { id: '2', operation: 'editar', actorType: 'profissional', actorUserId: 'u', previousValue: 'Dipirona', nextValue: 'Dipirona', metadata: null, createdAt: NOW },
        { id: '1', operation: 'preencher_ia', actorType: 'ia', actorUserId: null, previousValue: null, nextValue: 'Dipirona', metadata: { evidence: [evidence] }, createdAt: NOW },
      ],
    })
    expect(provenance).toMatchObject({ state: 'confirmado_de_ia', pending: false })
    expect(provenance?.evidence).toHaveLength(1)
  })

  it('não atribui origem na fala a um valor que o profissional alterou', () => {
    const provenance = getFieldProvenance({
      ...aiValue('Dipirona 1 g', 'confirmado'),
      source: 'manual',
      history: [
        { id: '2', operation: 'editar', actorType: 'profissional', actorUserId: 'u', previousValue: 'Dipirona', nextValue: 'Dipirona 1 g', metadata: null, createdAt: NOW },
        { id: '1', operation: 'preencher_ia', actorType: 'ia', actorUserId: null, previousValue: null, nextValue: 'Dipirona', metadata: { evidence: [evidence] }, createdAt: NOW },
      ],
    })
    expect(provenance).toBeNull()
  })
})

describe('buildReviewQueue', () => {
  it('ordena risco, depois quarentena e por fim sugestões (obrigatórias primeiro)', () => {
    const queue = buildReviewQueue(runtime(
      {
        queixa: aiValue('Cefaleia', 'nao_revisado'),
        hipotese: aiValue('Suspeita de enxaqueca', 'revisao_obrigatoria', { assertion: 'hipotetico' }),
      },
      [
        quarantine('q-negacao', 'possivel_alucinacao', { fieldId: 'sintomas', documentKind: 'compartilhavel', value: ['febre'] }),
        quarantine('q-risco', 'alerta_risco', { summary: 'Fala de risco' }),
      ]
    ))

    expect(queue.map((item) => item.key)).toEqual([
      'q:q-risco',
      'q:q-negacao',
      'f:compartilhavel:hipotese',
      'f:compartilhavel:queixa',
    ])
    expect(queue[0]).toMatchObject({ type: 'quarantine', risk: true, canAccept: false })
    expect(queue[1]).toMatchObject({ title: 'Sintomas', valueText: 'Febre', canAccept: true })
    expect(queue[2]).toMatchObject({ assertion: 'hipotetico', statusLabel: 'Revisão obrigatória' })
  })

  it('ignora valores confirmados e itens já resolvidos', () => {
    const resolved = { ...quarantine('q1', 'sugestao_ia', {}), status: 'descartado' }
    const queue = buildReviewQueue(runtime({ queixa: aiValue('Cefaleia', 'confirmado') }, [resolved]))
    expect(queue).toEqual([])
  })

  it('liga itens de quarentena ao campo de destino', () => {
    const queue = buildReviewQueue(runtime({}, [
      quarantine('q1', 'possivel_alucinacao', { fieldId: 'sintomas', documentKind: 'compartilhavel', value: ['febre'] }),
    ]))
    expect(quarantineForField(queue, 'compartilhavel', 'sintomas')).toHaveLength(1)
    expect(quarantineForField(queue, 'compartilhavel', 'queixa')).toHaveLength(0)
  })
})

describe('utilidades da revisão', () => {
  it('formata valores com rótulos das opções', () => {
    const field = definition.documents[0].tabs[0].elements[1]
    expect(formatFieldValue(field, ['febre', 'nausea'])).toBe('Febre, Náusea')
    expect(formatFieldValue(undefined, true)).toBe('Sim')
    expect(formatFieldValue(undefined, '')).toBe('—')
  })

  it('lê payload aninhado e asserção do item de quarentena', () => {
    const payload = parseQuarantinePayload(quarantine('q1', 'possivel_alucinacao', {
      payload: { fieldId: 'sintomas', documentKind: 'compartilhavel', valueJson: '["febre"]', assertion: 'afirmado' },
    }))
    expect(payload).toMatchObject({ fieldId: 'sintomas', documentKind: 'compartilhavel', assertion: 'afirmado' })
  })

  it('escolhe o próximo item após resolver, ou o anterior no fim da fila', () => {
    const queue = [{ key: 'a' }, { key: 'b' }, { key: 'c' }] as never[]
    expect(nextSelectionAfterResolve(queue, 'a')).toBe('b')
    expect(nextSelectionAfterResolve(queue, 'c')).toBe('b')
    expect(nextSelectionAfterResolve([{ key: 'a' }] as never[], 'a')).toBeNull()
  })
})
