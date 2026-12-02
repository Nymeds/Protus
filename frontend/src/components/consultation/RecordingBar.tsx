'use client'

import { useEffect, useRef, useState } from 'react'
import { CloudUpload, Layers, Loader2, Mic, Radio, ShieldCheck, Square } from 'lucide-react'
import type { RecordingState, TranscriptionMode } from '@/hooks/useConsultationCapture'
import type { AudioBlockQueueStatus } from '@/lib/audio-block-queue'
import { cn } from '../shared/utils'
import { Mascote, type MascoteEstado } from '../ui/Mascote'

interface Props {
  recordingState: RecordingState
  transcriptionMode: TranscriptionMode
  connectionError?: string | null
  isInterpreting?: boolean
  /** VAD detectando fala agora. */
  speaking?: boolean
  /** Fila de envio dos blocos neste navegador. */
  uploadStatus?: AudioBlockQueueStatus
  /** Blocos já no servidor ainda sem transcrição. */
  pendingServerBlocks?: number
  disabled?: boolean
  disabledReason?: string
  onPrepare?: () => void
  onStart: () => void
  onStop: () => void
  className?: string
}

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0')
  const seconds = (totalSeconds % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

/**
 * Controle de gravação da consulta. Fica no topo do painel de transcrição:
 * botão de gravar/parar, tempo, modo de transcrição e pendências.
 */
export function RecordingBar({
  recordingState,
  transcriptionMode,
  connectionError,
  isInterpreting,
  speaking,
  uploadStatus,
  pendingServerBlocks = 0,
  disabled,
  disabledReason,
  onPrepare,
  onStart,
  onStop,
  className,
}: Props) {
  const [elapsed, setElapsed] = useState(0)
  const startedAtRef = useRef<number | null>(null)
  const isRecording = recordingState === 'recording'
  const isProcessing = recordingState === 'processing'
  const startDisabled = Boolean(disabled) && !isRecording

  useEffect(() => {
    if (!isRecording) {
      if (recordingState === 'idle') {
        startedAtRef.current = null
        setElapsed(0)
      }
      return
    }
    if (!startedAtRef.current) startedAtRef.current = Date.now()
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - (startedAtRef.current || Date.now())) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isRecording, recordingState])

  const statusLabel = isRecording
    ? 'Gravando'
    : isProcessing
      ? 'Processando áudio'
      : startDisabled
        ? 'Gravação bloqueada'
        : 'Pronto para gravar'

  // O mascote reflete o que a IA está fazendo; o texto ao lado continua dizendo o mesmo.
  const mascoteEstado: MascoteEstado = connectionError || startDisabled
    ? 'atencao'
    : isProcessing || isInterpreting
      ? 'pensando'
      : isRecording
        ? 'ouvindo'
        : 'parado'

  const waitingUpload = uploadStatus?.pendentes || 0
  const waitingTranscription = pendingServerBlocks
  const queueDetail = waitingUpload > 0
    ? `${waitingUpload} trecho(s) aguardando envio.`
    : waitingTranscription > 0
      ? `${waitingTranscription} trecho(s) sendo transcrito(s).`
      : null

  const detail = connectionError
    || (startDisabled
      ? disabledReason || 'A gravação ainda não está liberada.'
      : isRecording
        ? queueDetail || (transcriptionMode === 'previa'
          ? 'Prévia ao vivo; o texto confirmado chega a cada pausa.'
          : 'O texto confirmado chega a cada pausa na conversa.')
        : isProcessing
          ? 'Enviando os últimos trechos e preservando o áudio.'
          : queueDetail || 'O formulário é preenchido durante a conversa.')

  return (
    <div
      className={cn(
        'border-b border-line px-3 py-3 transition-colors',
        isRecording ? 'bg-state-danger-soft/60' : 'bg-surface',
        className
      )}
      role="region"
      aria-label="Gravação da consulta"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={isRecording ? onStop : isProcessing ? undefined : onStart}
          disabled={isProcessing || startDisabled}
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-full border shadow-sm transition-[color,background-color,box-shadow]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-1',
            isRecording
              ? 'border-state-danger bg-state-danger text-white ring-2 ring-state-danger/15 hover:brightness-95'
              : isProcessing || startDisabled
                ? 'cursor-not-allowed border-line bg-surface-sunken text-ink-muted'
                : 'border-primary-600 bg-primary-600 text-white hover:bg-primary-700'
          )}
          aria-label={isRecording ? 'Parar gravação' : isProcessing ? 'Processando áudio' : startDisabled ? disabledReason || 'Gravação bloqueada' : 'Iniciar gravação'}
          title={isRecording ? 'Parar gravação' : startDisabled ? disabledReason || 'Gravação bloqueada' : 'Iniciar gravação'}
        >
          {isProcessing
            ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            : isRecording
              ? <Square className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
              : <Mic className="h-4 w-4" aria-hidden="true" />}
        </button>

        <Mascote estado={mascoteEstado} tamanho="sm" />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm">
            {isRecording ? <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-state-danger" aria-hidden="true" /> : null}
            <span className="font-medium text-ink">{statusLabel}</span>
            {isRecording ? (
              <span className="font-mono text-xs tabular-nums text-ink-secondary">{formatDuration(elapsed)}</span>
            ) : null}
            {isRecording ? (
              <span
                className={cn('ml-auto inline-flex items-center gap-1 text-2xs', waitingUpload > 0 ? 'text-state-warn' : 'text-state-ok')}
                title={transcriptionMode === 'previa' ? 'Blocos de áudio com prévia ao vivo' : 'Blocos de áudio transcritos no servidor'}
              >
                {waitingUpload > 0
                  ? <CloudUpload className="h-3 w-3" aria-hidden="true" />
                  : transcriptionMode === 'previa'
                    ? <Radio className="h-3 w-3" aria-hidden="true" />
                    : <Layers className="h-3 w-3" aria-hidden="true" />}
                {transcriptionMode === 'previa' ? 'Ao vivo' : 'Blocos'}
              </span>
            ) : null}
            {isRecording ? (
              <span
                className={cn('h-2 w-2 shrink-0 rounded-full transition-colors', speaking ? 'bg-state-ok' : 'bg-line')}
                role="img"
                aria-label={speaking ? 'Fala detectada' : 'Silêncio'}
                title={speaking ? 'Fala detectada' : 'Silêncio'}
              />
            ) : null}
          </div>
          <p className="truncate text-2xs text-ink-muted" title={detail}>
            {isInterpreting ? 'Atualizando o formulário com as falas recentes…' : detail}
          </p>
        </div>
      </div>

      {startDisabled && onPrepare ? (
        <button
          type="button"
          onClick={onPrepare}
          className="mt-2 inline-flex min-h-8 w-full items-center justify-center gap-1.5 rounded-control border border-state-warn-line bg-state-warn-soft px-3 text-xs font-medium text-state-warn transition-colors hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-1"
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Registrar consentimentos
        </button>
      ) : null}
    </div>
  )
}
