'use client'

import { useEffect, useRef, useState } from 'react'
import { CloudOff, Loader2, Mic, Radio, ShieldCheck, Square } from 'lucide-react'
import { RecordingState, TranscriptionMode } from '@/hooks/useRealtimeTranscription'
import { cn } from '../shared/utils'

interface Props {
  recordingState: RecordingState
  transcriptionMode: TranscriptionMode
  connectionError?: string | null
  isInterpreting?: boolean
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

  const detail = connectionError
    || (startDisabled
      ? disabledReason || 'A gravação ainda não está liberada.'
      : isRecording
        ? transcriptionMode === 'local' ? 'Modo local: transcrição consolidada ao parar.' : 'Transcrição em tempo real.'
        : isProcessing
          ? 'Preservando o áudio e consolidando a transcrição.'
          : 'O formulário é preenchido durante a conversa.')

  return (
    <div className={cn('border-b border-line bg-surface px-3 py-2.5', className)} role="region" aria-label="Gravação da consulta">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={isRecording ? onStop : isProcessing ? undefined : onStart}
          disabled={isProcessing || startDisabled}
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-1',
            isRecording
              ? 'border-state-danger bg-state-danger text-white hover:brightness-95'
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

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm">
            {isRecording ? <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-state-danger" aria-hidden="true" /> : null}
            <span className="font-medium text-ink">{statusLabel}</span>
            {isRecording ? (
              <span className="font-mono text-xs tabular-nums text-ink-secondary">{formatDuration(elapsed)}</span>
            ) : null}
            {isRecording ? (
              <span
                className={cn('ml-auto inline-flex items-center gap-1 text-2xs', transcriptionMode === 'local' ? 'text-state-warn' : 'text-state-ok')}
                title={transcriptionMode === 'local' ? 'Modo local seguro' : 'Realtime conectado'}
              >
                {transcriptionMode === 'local' ? <CloudOff className="h-3 w-3" aria-hidden="true" /> : <Radio className="h-3 w-3" aria-hidden="true" />}
                {transcriptionMode === 'local' ? 'Local' : 'Realtime'}
              </span>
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
          className="mt-2 inline-flex min-h-8 w-full items-center justify-center gap-1.5 rounded-control border border-state-warn-line bg-state-warn-soft px-3 text-xs font-medium text-state-warn transition-colors hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-1"
        >
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Registrar consentimentos
        </button>
      ) : null}
    </div>
  )
}
