import { describe, expect, it, vi } from 'vitest'
import { createAudioBlockQueue, isPermanentUploadError, type PendingAudioBlock } from './audio-block-queue'

function block(sequence: number): PendingAudioBlock {
  return {
    // Tamanho do blob = sequência: o hash falso abaixo identifica o bloco por ele.
    blob: new Blob(['x'.repeat(sequence)], { type: 'audio/webm' }),
    metadata: {
      captureSessionId: 'cap-teste-123',
      sessionStartedAt: '2026-12-01T12:00:00.000Z',
      sequence,
      startOffsetMs: (sequence - 1) * 5_000,
      durationMs: 5_000,
    },
  }
}

function httpError(status: number, message = 'erro') {
  return Object.assign(new Error(message), { status })
}

const instantSleep = () => Promise.resolve()

describe('fila de envio dos blocos', () => {
  it('envia em ordem, com hash, e só tira o bloco da fila depois da confirmação', async () => {
    const sent: number[] = []
    const upload = vi.fn(async (_blob: Blob, metadata: { sequence: number; sha256: string }) => {
      expect(metadata.sha256).toBe(`hash-${metadata.sequence}`)
      sent.push(metadata.sequence)
      return { block: { id: 'b', captureSessionId: 'c', sequence: metadata.sequence, status: 'armazenado' }, duplicate: false }
    })
    const queue = createAudioBlockQueue({
      upload,
      hash: async (blob) => `hash-${blob.size}`,
      sleep: instantSleep,
    })
    queue.enqueue(block(1))
    queue.enqueue(block(2))
    queue.enqueue(block(3))
    expect(await queue.drain(1_000)).toBe(0)
    expect(sent).toEqual([1, 2, 3])
    expect(queue.status()).toMatchObject({ pendentes: 0, enviados: 3, falhas: 0, aviso: null })
  })

  it('repete o mesmo bloco enquanto a rede falha e avisa sem perder o áudio', async () => {
    let attempts = 0
    const statuses: Array<string | null> = []
    const queue = createAudioBlockQueue({
      upload: async () => {
        attempts += 1
        if (attempts < 3) throw new TypeError('Failed to fetch')
        return { block: { id: 'b', captureSessionId: 'c', sequence: 1, status: 'armazenado' }, duplicate: false }
      },
      hash: async () => 'h',
      sleep: instantSleep,
      onStatus: (status) => statuses.push(status.aviso),
    })
    queue.enqueue(block(1))
    expect(await queue.drain(1_000)).toBe(0)
    expect(attempts).toBe(3)
    expect(statuses).toContain('Sem conexão com o servidor. O áudio continua guardado e será reenviado.')
    expect(queue.status()).toMatchObject({ enviados: 1, falhas: 0, aviso: null })
  })

  it('recusa definitiva do servidor não trava os blocos seguintes', async () => {
    const queue = createAudioBlockQueue({
      upload: async (_blob, metadata) => {
        if (metadata.sequence === 1) throw httpError(409, 'Já existe outro áudio com esta posição na gravação')
        return { block: { id: 'b', captureSessionId: 'c', sequence: metadata.sequence, status: 'armazenado' }, duplicate: false }
      },
      hash: async () => 'h',
      sleep: instantSleep,
    })
    queue.enqueue(block(1))
    queue.enqueue(block(2))
    expect(await queue.drain(1_000)).toBe(0)
    expect(queue.status()).toMatchObject({ enviados: 1, falhas: 1 })
  })

  it('classifica erros temporários e definitivos', () => {
    expect(isPermanentUploadError(httpError(409))).toBe(true)
    expect(isPermanentUploadError(httpError(400))).toBe(true)
    expect(isPermanentUploadError(httpError(422))).toBe(false)
    expect(isPermanentUploadError(httpError(503))).toBe(false)
    expect(isPermanentUploadError(new TypeError('Failed to fetch'))).toBe(false)
  })
})
