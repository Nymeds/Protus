import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/services/api'
import { useConsultationCapture } from './useConsultationCapture'

vi.mock('@/services/api', () => ({
  api: {
    consultations: {
      createRealtimeToken: vi.fn(),
      uploadAudioBlock: vi.fn(),
    },
  },
}))

class FakeMediaRecorder extends EventTarget {
  static instances: FakeMediaRecorder[] = []
  static isTypeSupported() {
    return true
  }

  readonly mimeType: string
  state: RecordingState = 'inactive'
  ondataavailable: ((event: BlobEvent) => void) | null = null

  constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
    super()
    this.mimeType = options?.mimeType || 'audio/webm'
    FakeMediaRecorder.instances.push(this)
  }

  start() {
    this.state = 'recording'
  }

  stop() {
    if (this.state === 'inactive') return
    this.state = 'inactive'
    const isFullRecorder = FakeMediaRecorder.instances[0] === this
    this.ondataavailable?.({ data: new Blob([isFullRecorder ? 'audio-completo' : 'bloco']) } as BlobEvent)
    this.dispatchEvent(new Event('stop'))
  }
}

const track = { stop: vi.fn() }
const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  FakeMediaRecorder.instances = []
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
  })
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      randomUUID: () => 'uuid-de-teste-1234',
      subtle: { digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer) },
    },
  })
  vi.mocked(api.consultations.createRealtimeToken).mockRejectedValue(new Error('Prévia ao vivo desligada'))
  vi.mocked(api.consultations.uploadAudioBlock).mockImplementation(async (_id, _blob, metadata) => ({
    block: { id: `b${metadata.sequence}`, captureSessionId: metadata.captureSessionId, sequence: metadata.sequence, status: 'armazenado' },
    duplicate: false,
  }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('useConsultationCapture', () => {
  it('envia blocos numerados da mesma gravação e preserva o áudio completo ao parar', async () => {
    const onStop = vi.fn().mockResolvedValue(undefined)
    const { result } = renderHook(() => useConsultationCapture({
      consultationId: 'consulta-1',
      fallbackBlockMs: 5_000,
      onStop,
    }))

    await act(async () => {
      await result.current.startRecording()
    })
    expect(result.current.state).toBe('recording')
    // Sem prévia ao vivo, a captura segue só por blocos.
    expect(result.current.mode).toBe('blocos')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    await act(async () => {
      await result.current.stopRecording()
    })

    const uploads = vi.mocked(api.consultations.uploadAudioBlock).mock.calls
    expect(uploads.map(([, , metadata]) => metadata.sequence)).toEqual([1, 2])
    expect(new Set(uploads.map(([, , metadata]) => metadata.captureSessionId)).size).toBe(1)
    expect(uploads.every(([id]) => id === 'consulta-1')).toBe(true)
    expect(uploads.every(([, , metadata]) => /^[0-9a-f]{64}$/.test(metadata.sha256))).toBe(true)
    expect(uploads[1][2].startOffsetMs).toBeGreaterThanOrEqual(uploads[0][2].startOffsetMs)

    expect(onStop).toHaveBeenCalledTimes(1)
    const [fullBlob, context] = onStop.mock.calls[0]
    expect(fullBlob.size).toBe('audio-completo'.length)
    expect(context).toEqual({ mode: 'blocos', pendingBlocks: 0 })
    expect(result.current.state).toBe('idle')
    expect(track.stop).toHaveBeenCalled()
  })
})
