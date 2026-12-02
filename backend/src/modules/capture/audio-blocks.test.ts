import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AudioBlockValidationError,
  clampSpokenAt,
  parseAudioBlockMetadata,
  selectAppendableBlocks,
  sha256Hex,
  type AppendCandidate,
} from './audio-blocks'

const NOW = new Date('2026-12-01T12:00:00.000Z')
const HASH = sha256Hex(Buffer.from('bloco'))

function fields(overrides: Record<string, unknown> = {}) {
  return {
    captureSessionId: 'sessao-12345678',
    sessionStartedAt: '2026-12-01T11:50:00.000Z',
    sequence: '3',
    startOffsetMs: '12000',
    durationMs: '6500',
    sha256: HASH,
    ...overrides,
  }
}

test('metadados do bloco: aceita o envio valido e recusa campos fora do limite', () => {
  const parsed = parseAudioBlockMetadata(fields(), 'audio/webm;codecs=opus', NOW)
  assert.equal(parsed.sequence, 3)
  assert.equal(parsed.durationMs, 6500)
  assert.equal(parsed.mimeType, 'audio/webm;codecs=opus')

  const invalid: Array<[Record<string, unknown>, string | undefined]> = [
    [fields({ captureSessionId: 'curto' }), 'audio/webm'],
    [fields({ sequence: '0' }), 'audio/webm'],
    [fields({ sequence: '1.5' }), 'audio/webm'],
    [fields({ durationMs: '600000' }), 'audio/webm'],
    [fields({ sha256: 'abc' }), 'audio/webm'],
    [fields({ sessionStartedAt: '2026-12-02T12:00:00.000Z' }), 'audio/webm'],
    [fields(), 'video/mp4'],
    [fields(), undefined],
  ]
  for (const [value, mime] of invalid) {
    assert.throws(() => parseAudioBlockMetadata(value, mime, NOW), AudioBlockValidationError)
  }
})

test('instante da fala fica entre o inicio da consulta e o recebimento do bloco', () => {
  const base = {
    sessionStartedAt: new Date('2026-12-01T11:50:00.000Z'),
    consultationStartedAt: new Date('2026-12-01T11:49:00.000Z'),
    receivedAt: new Date('2026-12-01T11:51:00.000Z'),
  }
  assert.equal(clampSpokenAt({ ...base, startOffsetMs: 10_000 }).toISOString(), '2026-12-01T11:50:10.000Z')
  // Relogio do navegador adiantado: nunca depois do recebimento.
  assert.equal(clampSpokenAt({ ...base, startOffsetMs: 600_000 }).toISOString(), '2026-12-01T11:51:00.000Z')
  // Relogio atrasado: nunca antes do inicio da consulta.
  assert.equal(
    clampSpokenAt({ ...base, sessionStartedAt: new Date('2026-12-01T10:00:00.000Z'), startOffsetMs: 0 }).toISOString(),
    '2026-12-01T11:49:00.000Z'
  )
})

function block(sequence: number, status: string, options: Partial<AppendCandidate> = {}): AppendCandidate {
  const captureSessionId = options.captureSessionId || 'a'
  return {
    id: `${captureSessionId}-${sequence}`,
    captureSessionId,
    sessionStartedAt: new Date('2026-12-01T11:00:00.000Z'),
    sequence,
    status,
    appendedAt: null,
    createdAt: new Date(NOW.getTime() - 5_000),
    ...options,
  }
}

const ids = (list: AppendCandidate[]) => list.map((item) => item.id)

test('blocos entram na transcricao em ordem e param no primeiro ainda sem transcricao', () => {
  assert.deepEqual(ids(selectAppendableBlocks([
    block(3, 'transcrito'),
    block(1, 'transcrito', { appendedAt: NOW }),
    block(2, 'sem_fala'),
    block(4, 'armazenado'),
    block(5, 'transcrito'),
  ], NOW)), ['a-2', 'a-3'])

  // Falha definitiva tambem libera a fila (o trecho fica marcado como falho).
  assert.deepEqual(ids(selectAppendableBlocks([block(1, 'falhou'), block(2, 'transcrito')], NOW)), ['a-1', 'a-2'])
})

test('buraco na sequencia segura os seguintes ate o tempo de espera', () => {
  const recent = [block(1, 'transcrito', { appendedAt: NOW }), block(3, 'transcrito')]
  assert.deepEqual(selectAppendableBlocks(recent, NOW, 45_000), [])
  const old = [
    block(1, 'transcrito', { appendedAt: NOW }),
    block(3, 'transcrito', { createdAt: new Date(NOW.getTime() - 60_000) }),
  ]
  assert.deepEqual(ids(selectAppendableBlocks(old, NOW, 45_000)), ['a-3'])
})

test('sessoes de gravacao seguem a ordem de inicio e recomecam a contagem', () => {
  const second = { captureSessionId: 'b', sessionStartedAt: new Date('2026-12-01T11:30:00.000Z') }
  assert.deepEqual(ids(selectAppendableBlocks([
    block(1, 'transcrito', second),
    block(1, 'transcrito'),
    block(2, 'transcrito'),
  ], NOW)), ['a-1', 'a-2', 'b-1'])

  // Blocos da mesma sessao com inicio informado diferente continuam juntos e em ordem.
  assert.deepEqual(ids(selectAppendableBlocks([
    block(2, 'transcrito', { sessionStartedAt: new Date('2026-12-01T10:59:59.000Z') }),
    block(1, 'transcrito'),
  ], NOW)), ['a-1', 'a-2'])

  // Sessao anterior com bloco pendente segura a seguinte.
  assert.deepEqual(selectAppendableBlocks([block(1, 'armazenado'), block(1, 'transcrito', second)], NOW), [])
})
