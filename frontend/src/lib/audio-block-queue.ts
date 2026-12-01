import type { AudioBlockMetadata, AudioBlockUploadResponse } from '@/types'

/**
 * Fila de envio dos blocos de áudio: um por vez, na ordem da gravação, com novas
 * tentativas e espera crescente quando a rede ou o servidor falham. Um bloco só sai
 * da fila quando o servidor confirma que o gravou.
 */
export interface PendingAudioBlock {
  blob: Blob
  metadata: Omit<AudioBlockMetadata, 'sha256'>
}

export interface AudioBlockQueueStatus {
  pendentes: number
  enviados: number
  falhas: number
  /** Último problema de envio, em linguagem simples (some quando a fila volta a andar). */
  aviso: string | null
}

export type AudioBlockUploader = (
  blob: Blob,
  metadata: AudioBlockMetadata,
  signal: AbortSignal
) => Promise<AudioBlockUploadResponse>

interface QueueOptions {
  upload: AudioBlockUploader
  hash?: (blob: Blob) => Promise<string>
  onStatus?: (status: AudioBlockQueueStatus) => void
  /** Esperas entre tentativas (ms). A última se repete enquanto houver falha temporária. */
  backoffMs?: number[]
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

export async function sha256OfBlob(blob: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blobBytes(blob))
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function defaultSleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  })
}

function errorStatus(error: unknown) {
  return typeof error === 'object' && error && 'status' in error ? Number((error as { status: unknown }).status) : 0
}

/**
 * Erros definitivos (o reenvio não muda o resultado): pedido inválido, consulta
 * inexistente ou fora de andamento, conflito de bloco, arquivo grande demais.
 * Integridade (422), rede e erros do servidor são temporários.
 */
export function isPermanentUploadError(error: unknown) {
  const status = errorStatus(error)
  return status === 400 || status === 401 || status === 403 || status === 404 || status === 409 || status === 413
}

export function createAudioBlockQueue(options: QueueOptions) {
  const backoff = options.backoffMs || [1_000, 2_000, 4_000, 8_000, 15_000]
  const sleep = options.sleep || defaultSleep
  const hash = options.hash || sha256OfBlob
  const queue: PendingAudioBlock[] = []
  const controller = new AbortController()
  let running: Promise<void> | null = null
  let status: AudioBlockQueueStatus = { pendentes: 0, enviados: 0, falhas: 0, aviso: null }
  const idleWaiters = new Set<() => void>()

  const emit = (patch: Partial<AudioBlockQueueStatus>) => {
    status = { ...status, ...patch, pendentes: queue.length }
    options.onStatus?.(status)
  }

  const run = async () => {
    while (queue.length && !controller.signal.aborted) {
      const block = queue[0]
      let attempt = 0
      let sha256: string
      try {
        sha256 = await hash(block.blob)
      } catch {
        // Sem hash não há como o servidor conferir o bloco: descarta este e segue.
        queue.shift()
        emit({ falhas: status.falhas + 1, aviso: 'Um trecho do áudio não pôde ser preparado para envio.' })
        continue
      }
      for (;;) {
        if (controller.signal.aborted) return
        try {
          await options.upload(block.blob, { ...block.metadata, sha256 }, controller.signal)
          queue.shift()
          emit({ enviados: status.enviados + 1, aviso: null })
          break
        } catch (error) {
          if (controller.signal.aborted) return
          if (isPermanentUploadError(error)) {
            queue.shift()
            emit({
              falhas: status.falhas + 1,
              aviso: error instanceof Error ? error.message : 'Um trecho do áudio foi recusado pelo servidor.',
            })
            break
          }
          emit({ aviso: 'Sem conexão com o servidor. O áudio continua guardado e será reenviado.' })
          await sleep(backoff[Math.min(attempt, backoff.length - 1)], controller.signal)
          attempt += 1
        }
      }
    }
    idleWaiters.forEach((resolve) => resolve())
    idleWaiters.clear()
  }

  const ensureRunning = () => {
    if (running) return
    running = run().finally(() => {
      running = null
      if (queue.length && !controller.signal.aborted) ensureRunning()
    })
  }

  return {
    enqueue(block: PendingAudioBlock) {
      if (controller.signal.aborted) return
      queue.push(block)
      emit({})
      ensureRunning()
    },
    /** Espera a fila esvaziar. Devolve quantos blocos ainda faltavam no prazo. */
    async drain(timeoutMs: number) {
      if (!queue.length) return 0
      await Promise.race([
        new Promise<void>((resolve) => idleWaiters.add(resolve)),
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
      ])
      return queue.length
    },
    status: () => status,
    dispose() {
      controller.abort()
      idleWaiters.forEach((resolve) => resolve())
      idleWaiters.clear()
    },
  }
}

export type AudioBlockQueue = ReturnType<typeof createAudioBlockQueue>
