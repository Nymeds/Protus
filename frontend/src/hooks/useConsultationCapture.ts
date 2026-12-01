'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/services/api'
import { createVadSegmenter, rmsOf, type VadSegmenter } from '@/lib/vad'
import {
  createAudioBlockQueue,
  type AudioBlockQueue,
  type AudioBlockQueueStatus,
} from '@/lib/audio-block-queue'

export type RecordingState = 'idle' | 'recording' | 'processing'
/** blocos: só o servidor transcreve; previa: blocos + texto parcial ao vivo. */
export type TranscriptionMode = 'none' | 'blocos' | 'previa'

interface UseConsultationCaptureOptions {
  consultationId: string
  /** Intervalo da análise de energia do VAD. */
  frameMs?: number
  /** Sem Web Audio (navegador antigo ou testes): blocos de tamanho fixo. */
  fallbackBlockMs?: number
  /** Quanto esperar a fila de envio ao parar a gravação. */
  drainTimeoutMs?: number
  onStop?: (fullBlob: Blob, context: { mode: Exclude<TranscriptionMode, 'none'>; pendingBlocks: number }) => Promise<void>
}

interface RealtimeEventPayload {
  type?: string
  item_id?: string
  transcript?: string
  delta?: string
}

const EMPTY_STATUS: AudioBlockQueueStatus = { pendentes: 0, enviados: 0, falhas: 0, aviso: null }

function newCaptureSessionId() {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `cap-${random}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
}

/**
 * Captura da consulta:
 * 1. grava o áudio completo (preservado ao parar, para ouvir depois e para a revisão);
 * 2. corta a gravação em blocos nas pausas (VAD) e envia cada bloco com hash; o
 *    servidor transcreve e devolve os segmentos confirmados por SSE;
 * 3. opcionalmente abre uma prévia ao vivo (Realtime) só para mostrar o texto parcial.
 *    A prévia nunca vira prontuário: o que vale é a transcrição dos blocos.
 */
export function useConsultationCapture({
  consultationId,
  frameMs = 50,
  fallbackBlockMs = 10_000,
  drainTimeoutMs = 20_000,
  onStop,
}: UseConsultationCaptureOptions) {
  const [state, setState] = useState<RecordingState>('idle')
  const [mode, setMode] = useState<TranscriptionMode>('none')
  const [liveTranscript, setLiveTranscript] = useState('')
  const [speaking, setSpeaking] = useState(false)
  const [uploadStatus, setUploadStatus] = useState<AudioBlockQueueStatus>(EMPTY_STATUS)
  const [connectionError, setConnectionError] = useState<string | null>(null)

  const streamRef = useRef<MediaStream | null>(null)
  const fullRecorderRef = useRef<MediaRecorder | null>(null)
  const fullChunksRef = useRef<Blob[]>([])
  const blockRecorderRef = useRef<MediaRecorder | null>(null)
  const blockStartRef = useRef(0)
  const sessionRef = useRef<{ id: string; startedAt: number; sequence: number } | null>(null)
  const queueRef = useRef<AudioBlockQueue | null>(null)
  const segmenterRef = useRef<VadSegmenter | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const frameTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null)
  const dataChannelRef = useRef<RTCDataChannel | null>(null)
  const previewItemsRef = useRef(new Map<string, string>())
  const previewAbortRef = useRef<AbortController | null>(null)
  const modeRef = useRef<TranscriptionMode>('none')
  const startingRef = useRef(false)
  const onStopRef = useRef(onStop)

  useEffect(() => {
    onStopRef.current = onStop
  }, [onStop])

  const syncPreview = useCallback(() => {
    setLiveTranscript(Array.from(previewItemsRef.current.values()).map((value) => value.trim()).filter(Boolean).join('\n'))
  }, [])

  /** A tela chama quando a transcrição confirmada chega: a prévia antiga sai. */
  const acknowledgePreview = useCallback(() => {
    for (const [key] of previewItemsRef.current) {
      if (key.startsWith('feito:')) previewItemsRef.current.delete(key)
    }
    syncPreview()
  }, [syncPreview])

  const commitPreview = useCallback(() => {
    const channel = dataChannelRef.current
    if (channel?.readyState === 'open') channel.send(JSON.stringify({ type: 'input_audio_buffer.commit' }))
  }, [])

  /** Encerra o bloco atual e (se teve fala) coloca na fila de envio. */
  const finishBlock = useCallback((hadSpeech: boolean) => {
    const recorder = blockRecorderRef.current
    blockRecorderRef.current = null
    if (!recorder || recorder.state === 'inactive') return Promise.resolve()
    const session = sessionRef.current
    const startedAt = blockStartRef.current
    return new Promise<void>((resolve) => {
      const parts: Blob[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) parts.push(event.data)
      }
      recorder.addEventListener('stop', () => {
        const endedAt = Date.now()
        if (hadSpeech && session && parts.length && queueRef.current) {
          session.sequence += 1
          queueRef.current.enqueue({
            blob: new Blob(parts, { type: recorder.mimeType || 'audio/webm' }),
            metadata: {
              captureSessionId: session.id,
              sessionStartedAt: new Date(session.startedAt).toISOString(),
              sequence: session.sequence,
              startOffsetMs: Math.max(0, startedAt - session.startedAt),
              durationMs: Math.max(1, Math.min(60_000, endedAt - startedAt)),
            },
          })
        }
        resolve()
      }, { once: true })
      recorder.stop()
    })
  }, [])

  const startBlock = useCallback(() => {
    const stream = streamRef.current
    const mimeType = fullRecorderRef.current?.mimeType || 'audio/webm'
    if (!stream) return
    const recorder = new MediaRecorder(stream, { mimeType })
    blockRecorderRef.current = recorder
    blockStartRef.current = Date.now()
    segmenterRef.current?.startBlock(performance.now())
    recorder.start()
  }, [])

  const cutBlock = useCallback((hadSpeech: boolean) => {
    void finishBlock(hadSpeech)
    commitPreview()
    startBlock()
  }, [commitPreview, finishBlock, startBlock])

  const startAnalysis = useCallback((stream: MediaStream) => {
    const AudioContextClass = typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined
    if (!AudioContextClass) {
      // Sem Web Audio: blocos de tamanho fixo, todos tratados como fala.
      frameTimerRef.current = setInterval(() => cutBlock(true), fallbackBlockMs)
      return
    }
    const context = new AudioContextClass()
    audioContextRef.current = context
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    context.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const segmenter = createVadSegmenter()
    segmenterRef.current = segmenter
    segmenter.startBlock(performance.now())
    let wasSpeaking = false
    frameTimerRef.current = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      const decision = segmenter.push({ timeMs: performance.now(), rms: rmsOf(samples) })
      if (decision.speaking !== wasSpeaking) {
        wasSpeaking = decision.speaking
        setSpeaking(decision.speaking)
      }
      if (decision.action === 'cortar') cutBlock(decision.hadSpeech)
    }, frameMs)
  }, [cutBlock, fallbackBlockMs, frameMs])

  const stopAnalysis = useCallback(() => {
    if (frameTimerRef.current) clearInterval(frameTimerRef.current)
    frameTimerRef.current = null
    void audioContextRef.current?.close().catch(() => undefined)
    audioContextRef.current = null
    setSpeaking(false)
  }, [])

  const closePreview = useCallback(() => {
    previewAbortRef.current?.abort()
    previewAbortRef.current = null
    dataChannelRef.current?.close()
    dataChannelRef.current = null
    if (peerConnectionRef.current) peerConnectionRef.current.onconnectionstatechange = null
    peerConnectionRef.current?.close()
    peerConnectionRef.current = null
    previewItemsRef.current.clear()
    syncPreview()
  }, [syncPreview])

  const handlePreviewMessage = useCallback((event: MessageEvent<string>) => {
    let payload: RealtimeEventPayload
    try {
      payload = JSON.parse(event.data) as RealtimeEventPayload
    } catch {
      return
    }
    const itemId = payload.item_id || 'atual'
    if (payload.type === 'conversation.item.input_audio_transcription.delta' && payload.delta) {
      const previous = previewItemsRef.current.get(itemId) || ''
      previewItemsRef.current.set(itemId, `${previous}${payload.delta}`)
      syncPreview()
    } else if (payload.type === 'conversation.item.input_audio_transcription.completed') {
      previewItemsRef.current.delete(itemId)
      if (payload.transcript?.trim()) previewItemsRef.current.set(`feito:${itemId}`, payload.transcript)
      syncPreview()
    }
  }, [syncPreview])

  /** Prévia ao vivo: opcional; qualquer falha deixa só a transcrição por blocos. */
  const openPreview = useCallback(async (stream: MediaStream) => {
    const abort = new AbortController()
    previewAbortRef.current = abort
    try {
      const { value: ephemeralKey } = await api.consultations.createRealtimeToken(consultationId)
      if (abort.signal.aborted) return
      const peerConnection = new RTCPeerConnection()
      peerConnectionRef.current = peerConnection
      peerConnection.onconnectionstatechange = () => {
        if (peerConnection.connectionState === 'failed' || peerConnection.connectionState === 'disconnected') {
          closePreview()
          modeRef.current = 'blocos'
          setMode('blocos')
        }
      }
      stream.getAudioTracks().forEach((track) => peerConnection.addTrack(track, stream))
      const channel = peerConnection.createDataChannel('oai-events')
      dataChannelRef.current = channel
      channel.addEventListener('message', handlePreviewMessage)
      const offer = await peerConnection.createOffer()
      if (!offer.sdp) throw new Error('Não foi possível preparar a prévia ao vivo')
      await peerConnection.setLocalDescription(offer)
      const timeout = window.setTimeout(() => abort.abort(), 15_000)
      let response: Response
      try {
        response = await fetch('https://api.openai.com/v1/realtime/calls', {
          method: 'POST',
          body: offer.sdp,
          headers: { Authorization: `Bearer ${ephemeralKey}`, 'Content-Type': 'application/sdp' },
          signal: abort.signal,
        })
      } finally {
        window.clearTimeout(timeout)
      }
      if (!response.ok) throw new Error('A prévia ao vivo não respondeu')
      if (abort.signal.aborted) return
      await peerConnection.setRemoteDescription({ type: 'answer', sdp: await response.text() })
      if (abort.signal.aborted || modeRef.current === 'none') return
      modeRef.current = 'previa'
      setMode('previa')
    } catch {
      if (abort.signal.aborted && modeRef.current === 'none') return
      closePreview()
      if (modeRef.current !== 'none') {
        modeRef.current = 'blocos'
        setMode('blocos')
      }
    }
  }, [closePreview, consultationId, handlePreviewMessage])

  const stopFullRecorder = useCallback(async (): Promise<Blob | null> => {
    const recorder = fullRecorderRef.current
    fullRecorderRef.current = null
    if (!recorder) return null
    const build = () => fullChunksRef.current.length
      ? new Blob(fullChunksRef.current, { type: recorder.mimeType || 'audio/webm' })
      : null
    if (recorder.state === 'inactive') return build()
    return new Promise((resolve) => {
      recorder.addEventListener('stop', () => resolve(build()), { once: true })
      recorder.stop()
    })
  }, [])

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }, [])

  const startRecording = useCallback(async () => {
    if (state !== 'idle' || startingRef.current) return
    startingRef.current = true
    setConnectionError(null)
    setLiveTranscript('')
    previewItemsRef.current.clear()
    fullChunksRef.current = []
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, sampleRate: 24000 },
      })
      streamRef.current = stream
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'
      const fullRecorder = new MediaRecorder(stream, { mimeType })
      fullRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) fullChunksRef.current.push(event.data)
      }
      fullRecorderRef.current = fullRecorder
      fullRecorder.start()

      queueRef.current?.dispose()
      setUploadStatus(EMPTY_STATUS)
      queueRef.current = createAudioBlockQueue({
        upload: (blob, metadata, signal) => api.consultations.uploadAudioBlock(consultationId, blob, metadata, signal),
        onStatus: (status) => {
          setUploadStatus(status)
          setConnectionError(status.aviso)
        },
      })
      sessionRef.current = { id: newCaptureSessionId(), startedAt: Date.now(), sequence: 0 }
      startBlock()
      startAnalysis(stream)
      modeRef.current = 'blocos'
      setMode('blocos')
      setState('recording')
      void openPreview(stream)
    } catch (error) {
      stopAnalysis()
      blockRecorderRef.current = null
      await stopFullRecorder()
      releaseStream()
      modeRef.current = 'none'
      setMode('none')
      setState('idle')
      throw error
    } finally {
      startingRef.current = false
    }
  }, [consultationId, openPreview, releaseStream, startAnalysis, startBlock, state, stopAnalysis, stopFullRecorder])

  const stopRecording = useCallback(async () => {
    if (state !== 'recording') return
    setState('processing')
    const completedMode = modeRef.current === 'previa' ? 'previa' : 'blocos'
    stopAnalysis()
    const hadSpeech = segmenterRef.current ? segmenterRef.current.blockHadSpeech() : true
    await finishBlock(hadSpeech)
    commitPreview()
    const pendingBlocks = (await queueRef.current?.drain(drainTimeoutMs)) ?? 0
    const fullBlob = await stopFullRecorder()
    closePreview()
    releaseStream()
    modeRef.current = 'none'
    try {
      if (onStopRef.current && fullBlob) await onStopRef.current(fullBlob, { mode: completedMode, pendingBlocks })
    } finally {
      setMode('none')
      setState('idle')
    }
  }, [closePreview, commitPreview, drainTimeoutMs, finishBlock, releaseStream, state, stopAnalysis, stopFullRecorder])

  useEffect(() => {
    return () => {
      // Saindo da tela no meio da gravação: o último bloco e o áudio completo são
      // enviados em segundo plano, sem esperar a resposta.
      if (!fullRecorderRef.current) return
      const completedMode = modeRef.current === 'previa' ? 'previa' : 'blocos'
      stopAnalysis()
      void (async () => {
        await finishBlock(true)
        const fullBlob = await stopFullRecorder()
        closePreview()
        releaseStream()
        if (onStopRef.current && fullBlob) {
          await onStopRef.current(fullBlob, { mode: completedMode, pendingBlocks: queueRef.current?.status().pendentes || 0 })
            .catch(() => undefined)
        }
      })()
    }
  }, [closePreview, finishBlock, releaseStream, stopAnalysis, stopFullRecorder])

  return {
    state,
    mode,
    liveTranscript,
    speaking,
    uploadStatus,
    connectionError,
    startRecording,
    stopRecording,
    acknowledgePreview,
  }
}
