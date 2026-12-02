'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CircleStop,
  CloudOff,
  FileLock2,
  FileText,
  History,
  Keyboard,
  Loader2,
  LockKeyhole,
  Play,
  RefreshCw,
  Save,
  X,
} from 'lucide-react'
import type { Consultation } from '@/types'
import type {
  ClinicalDocumentFormat,
  ClinicalDocumentKind,
  DynamicConsentType,
  DynamicFormVersionPreview,
  DynamicGeneratedContent,
  DynamicGeneratedDocument,
  DynamicParticipant,
  DynamicQuarantineItem,
  DynamicTranscriptVersionCreateResult,
} from '@/types/forms'
import { ApiError, api } from '@/services/api'
import { dynamicConsultationApi } from '@/services/dynamic-consultation-api'
import { useDynamicConsultation } from '@/hooks/useDynamicConsultation'
import {
  useConsultationCapture,
  type TranscriptionMode,
} from '@/hooks/useConsultationCapture'
import {
  useConsultationEvents,
  type ConsultationEventMessage,
} from '@/hooks/useConsultationEvents'
import type { CaptureStatus } from '@/types'
import { useFeedback } from '@/components/ui/FeedbackProvider'
import { useSession } from '@/components/providers/SessionProvider'
import { Button } from '@/components/ui/Button'
import { cn } from '@/components/shared/utils'
import { usePersistentState } from '@/hooks/usePersistentState'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { REVIEW_SHORTCUTS, useReviewShortcuts, type ReviewShortcut } from '@/hooks/useReviewShortcuts'
import { Badge, CountBadge } from '@/components/ui/Badge'
import { Kbd } from '@/components/ui/Kbd'
import { Panel, PanelBody } from '@/components/ui/Panel'
import { RecordingBar } from '@/components/consultation/RecordingBar'
import { Mascote } from '@/components/ui/Mascote'
import {
  ConsultationStartDialog,
  type ActiveConsultationStartConflict,
} from './ConsultationStartDialog'
import { DynamicTabRenderer, dynamicFieldInputId } from './DynamicFieldRenderer'
import {
  DynamicPreparationPanel,
  getDynamicRecordingBlockers,
  isDynamicRecordingReady,
} from './DynamicPreparationPanel'
import { DynamicReviewPanel } from './DynamicReviewPanel'
import { TranscriptPanel } from './TranscriptPanel'
import {
  buildReviewQueue,
  fieldLocationKey,
  indexFormFields,
  isEmptyFieldValue,
  nextSelectionAfterResolve,
  type QuarantineReviewItem,
  type ReviewItem,
} from './review-model'
import { DynamicEvolutionPanel } from './DynamicEvolutionPanel'
import { DynamicConversationHistoryModal } from './DynamicConversationHistoryModal'
import { getDynamicAiVoiceReadiness } from './dynamic-voice-readiness'
import {
  DynamicMedicationPanel,
  type DynamicMedicationReferenceRecord,
} from './DynamicMedicationPanel'

interface Props {
  consultation: Consultation
}

type SidePanelTab = 'transcricao' | 'revisao' | 'preparacao' | 'medicamentos' | 'evolucao'
type MobileView = 'formulario' | 'painel'

const SIDE_PANEL_TABS: Array<{ id: SidePanelTab; label: string; title: string }> = [
  { id: 'transcricao', label: 'Transcrição', title: 'Transcrição da consulta' },
  { id: 'revisao', label: 'Revisão', title: 'Fila de revisão das sugestões' },
  { id: 'preparacao', label: 'Consentimentos', title: 'Consentimentos da consulta' },
  { id: 'medicamentos', label: 'Medicamentos', title: 'Referências de medicamentos' },
  { id: 'evolucao', label: 'Evolução', title: 'SOAP, DAP ou BIRP' },
]

const STATUS_INFO: Record<string, { label: string; tone: 'info' | 'warn' | 'ok' }> = {
  em_espera: { label: 'Em espera', tone: 'info' },
  scheduled: { label: 'Em espera', tone: 'info' },
  em_consulta: { label: 'Em consulta', tone: 'warn' },
  active: { label: 'Em consulta', tone: 'warn' },
  finalizado: { label: 'Finalizada', tone: 'ok' },
  completed: { label: 'Finalizada', tone: 'ok' },
}

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === '?') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="atalhos-titulo"
        className="w-full max-w-sm rounded-panel border border-line bg-surface p-4 shadow-overlay"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 id="atalhos-titulo" className="text-sm font-semibold text-ink">Atalhos da revisão</h2>
          <Button ref={closeRef} size="icon-sm" variant="ghost" onClick={onClose} aria-label="Fechar atalhos">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <p className="mt-1 text-xs text-ink-muted">Funcionam fora dos campos de texto. Dentro de um campo, Esc volta para a fila.</p>
        <dl className="mt-3 divide-y divide-line">
          {REVIEW_SHORTCUTS.map((shortcut) => (
            <div key={shortcut.label} className="flex items-center justify-between gap-3 py-1.5">
              <dt className="text-xs text-ink-secondary">{shortcut.label}</dt>
              <dd className="flex gap-1">{shortcut.keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}

function isWaitingStatus(status: string) {
  return status === 'em_espera' || status === 'scheduled'
}

function isInProgressStatus(status: string) {
  return status === 'em_consulta' || status === 'active'
}

function isFinishedStatus(status: string) {
  return status === 'finalizado' || status === 'completed'
}

function parseActiveConsultationStartConflict(
  error: unknown
): ActiveConsultationStartConflict | null {
  if (!(error instanceof ApiError) || error.code !== 'ACTIVE_CONSULTATION_EXISTS') return null

  const candidate = error.payload?.activeConsultation
  if (!candidate || typeof candidate !== 'object') return null
  const activeConsultation = candidate as Record<string, unknown>
  if (
    typeof activeConsultation.id !== 'string' ||
    typeof activeConsultation.patientName !== 'string'
  ) {
    return null
  }

  return {
    message: error.message,
    activeConsultation: {
      id: activeConsultation.id,
      patientName: activeConsultation.patientName,
      startedAt: typeof activeConsultation.startedAt === 'string'
        ? activeConsultation.startedAt
        : null,
      scheduleTitle: typeof activeConsultation.scheduleTitle === 'string'
        ? activeConsultation.scheduleTitle
        : null,
    },
  }
}

function DynamicVersionDialog({
  preview,
  busy,
  onClose,
  onConfirm,
}: {
  preview: DynamicFormVersionPreview
  busy: boolean
  onClose: () => void
  onConfirm: (suppressWarning: boolean) => void
}) {
  const [suppressWarning, setSuppressWarning] = useState(false)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(busy)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const animationFrame = window.requestAnimationFrame(() => cancelButtonRef.current?.focus())
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || busyRef.current) return
      event.preventDefault()
      onCloseRef.current()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.cancelAnimationFrame(animationFrame)
      document.removeEventListener('keydown', handleKeyDown)
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [])

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dynamic-version-title"
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="dynamic-version-title" className="text-base font-semibold text-slate-950">
              Atualizar formulário da consulta?
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {preview.current?.name || 'Formulário atual'} v{preview.current?.version || '—'} →{' '}
              {preview.next.name} v{preview.next.version}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-xs font-semibold text-emerald-900">{preview.addedFieldIds.length} campo(s) novo(s)</p>
          </div>
          <div className={cn(
            'rounded-lg border p-3',
            preview.orphanedFieldIds.length
              ? 'border-amber-200 bg-amber-50'
              : 'border-slate-200 bg-slate-50'
          )}>
            <p className={cn('text-xs font-semibold', preview.orphanedFieldIds.length ? 'text-amber-900' : 'text-slate-700')}>
              {preview.orphanedFieldIds.length} incompatibilidade(s)
            </p>
          </div>
        </div>

        {preview.incompatibleFields.length ? (
          <div className="mt-3 max-h-32 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
            {preview.incompatibleFields.map((field) => (
              <p key={`${field.fieldId}:${field.reason}`} className="text-[11px] text-slate-600">
                <strong>{field.fieldId}</strong>: {field.reason.replaceAll('_', ' ')}
              </p>
            ))}
          </div>
        ) : null}

        <p className="mt-3 text-xs leading-relaxed text-slate-600">
          Valores manuais incompatíveis não serão apagados: permanecem no histórico auditável. A troca só é permitida antes do início.
        </p>

        <label className="mt-4 flex items-start gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={suppressWarning}
            onChange={(event) => setSuppressWarning(event.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
          />
          Não perguntar novamente em futuras trocas. A alteração continuará sendo auditada.
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <Button ref={cancelButtonRef} onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="primary" onClick={() => onConfirm(suppressWarning)} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Usar nova versão
          </Button>
        </div>
      </div>
    </div>
  )
}

export function DynamicConsultationView({ consultation }: Props) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { notify, confirm } = useFeedback()
  const { user } = useSession()
  const dynamic = useDynamicConsultation(consultation.id)
  const [currentConsultation, setCurrentConsultation] = useState(consultation)
  const [startDialogOpen, setStartDialogOpen] = useState(() => isWaitingStatus(consultation.status))
  const [startConflict, setStartConflict] = useState<ActiveConsultationStartConflict | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const [documentKind, setDocumentKind] = useState<ClinicalDocumentKind>('compartilhavel')
  const [activeTabId, setActiveTabId] = useState('')
  const [sideTab, setSideTab] = useState<SidePanelTab>('revisao')
  const [conversationHistoryOpen, setConversationHistoryOpen] = useState(false)
  const [mobileView, setMobileView] = useState<MobileView>('formulario')
  const [selectedReviewKey, setSelectedReviewKey] = useState<string | null>(null)
  const [editingReviewKey, setEditingReviewKey] = useState<string | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const returnToReviewRef = useRef(false)
  const reviewListRef = useRef<HTMLDivElement>(null)
  const formScrollRef = useRef<HTMLDivElement>(null)
  const isWide = useMediaQuery('(min-width: 1280px)')
  const isMedium = useMediaQuery('(min-width: 768px)')
  const [working, setWorking] = useState<string | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)
  const [adendumReason, setAdendumReason] = useState('')
  const [isServerInterpreting, setIsServerInterpreting] = useState(false)
  const [captureStatus, setCaptureStatus] = useState<CaptureStatus | null>(null)
  const [versionPreview, setVersionPreview] = useState<DynamicFormVersionPreview | null>(null)
  const [versionBusy, setVersionBusy] = useState(false)
  const [rememberStartTerms, setRememberStartTerms, startTermsPreferenceLoaded] = usePersistentState(
    `pep-ui:consultation-start-reminder:v1:${user?.id || 'sem-usuario'}`,
    false
  )
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const runtime = dynamic.runtime

  useEffect(() => {
    setCurrentConsultation(consultation)
    if (!isWaitingStatus(consultation.status)) setStartDialogOpen(false)
  }, [consultation])

  const reportError = useCallback((title: string, error: unknown) => {
    const message = error instanceof Error ? error.message : title
    setLastError(message)
    notify('error', title, message)
  }, [notify])

  const refreshRuntime = useCallback(async () => {
    const result = await dynamic.refetch()
    return result.data
  }, [dynamic])

  const refreshCaptureStatus = useCallback(async () => {
    try {
      setCaptureStatus(await api.consultations.captureStatus(consultation.id))
    } catch {
      // A situação dos blocos é informativa; a próxima atualização corrige.
    }
  }, [consultation.id])

  /** Agrupa avisos seguidos numa única busca do estado. */
  const scheduleRuntimeRefresh = useCallback(() => {
    if (refreshTimerRef.current) return
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null
      void dynamic.refetch()
    }, 300)
  }, [dynamic])

  useEffect(() => () => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current)
  }, [])

  const handleConsultationEvent = useCallback((event: ConsultationEventMessage) => {
    switch (event.type) {
      case 'segmentos.novos':
        scheduleRuntimeRefresh()
        void refreshCaptureStatus()
        break
      case 'bloco.recebido':
      case 'bloco.transcrito':
        void refreshCaptureStatus()
        break
      case 'bloco.falhou':
        void refreshCaptureStatus()
        notify(
          'info',
          'Um trecho não pôde ser transcrito',
          'O áudio dele está guardado. Revise a transcrição antes de gerar a evolução.'
        )
        break
      case 'interpretacao.iniciada':
        setIsServerInterpreting(true)
        break
      case 'interpretacao.concluida':
        setIsServerInterpreting(false)
        scheduleRuntimeRefresh()
        break
      case 'interpretacao.falhou':
        setIsServerInterpreting(false)
        scheduleRuntimeRefresh()
        if (event.data.definitiva) {
          notify('error', 'O preenchimento automático foi interrompido', 'Use "Reinterpretar" para tentar de novo.')
        }
        break
    }
  }, [notify, refreshCaptureStatus, scheduleRuntimeRefresh])

  const handleAudioStopped = useCallback(async (
    fullBlob: Blob,
    context: { mode: Exclude<TranscriptionMode, 'none'>; pendingBlocks: number }
  ) => {
    try {
      await api.consultations.saveAudio(consultation.id, fullBlob)
      await refreshRuntime()
      void refreshCaptureStatus()
      notify(
        'success',
        'Áudio preservado',
        context.pendingBlocks > 0
          ? `${context.pendingBlocks} trecho(s) ainda aguardam envio. A transcrição continua chegando.`
          : 'Os últimos trechos estão sendo transcritos e o PEP será atualizado em seguida.'
      )
    } catch (error) {
      reportError('Não foi possível preservar o áudio da consulta', error)
    }
  }, [consultation.id, notify, refreshCaptureStatus, refreshRuntime, reportError])

  const {
    state: recordingState,
    liveTranscript,
    mode: transcriptionMode,
    connectionError,
    speaking,
    uploadStatus,
    startRecording,
    stopRecording,
    acknowledgePreview,
  } = useConsultationCapture({
    consultationId: consultation.id,
    onStop: handleAudioStopped,
  })

  const eventsStatus = useConsultationEvents(consultation.id, {
    enabled: isInProgressStatus(currentConsultation.status),
    onEvent: handleConsultationEvent,
    onReconnect: () => {
      scheduleRuntimeRefresh()
      void refreshCaptureStatus()
    },
  })

  // Sem avisos ao vivo (rede ou proxy bloqueando SSE): busca o estado periodicamente
  // enquanto há gravação ou trechos em processamento.
  const capturePending = recordingState !== 'idle' || (captureStatus?.pendentes || 0) > 0
  useEffect(() => {
    if (eventsStatus === 'conectado' || !capturePending) return
    const timer = setInterval(() => {
      void dynamic.refetch()
      void refreshCaptureStatus()
    }, 5_000)
    return () => clearInterval(timer)
  }, [capturePending, dynamic, eventsStatus, refreshCaptureStatus])

  // Transcrição confirmada chegou: a prévia ao vivo correspondente sai da tela.
  const confirmedTranscript = runtime?.conversation.transcript || ''
  useEffect(() => {
    acknowledgePreview()
  }, [acknowledgePreview, confirmedTranscript])

  useEffect(() => {
    if (isInProgressStatus(currentConsultation.status)) void refreshCaptureStatus()
  }, [currentConsultation.status, refreshCaptureStatus])

  useEffect(() => {
    if (connectionError) notify('info', 'Envio do áudio com atraso', connectionError)
  }, [connectionError, notify])

  const isWaiting = isWaitingStatus(currentConsultation.status)
  const isInProgress = isInProgressStatus(currentConsultation.status)
  const isFinished = isFinishedStatus(currentConsultation.status)
  const recordingBlockers = runtime ? getDynamicRecordingBlockers(runtime) : []
  const recordingReady = runtime ? isDynamicRecordingReady(runtime) : false
  const voiceReadiness = runtime
    ? getDynamicAiVoiceReadiness(runtime.conversation.turns, runtime.participants)
    : null
  const hasTranscript = Boolean(runtime?.conversation.transcript?.trim())
  const pendingCaptureBlocks = (captureStatus?.pendentes || 0) + uploadStatus.pendentes
  const canGenerateWithAi =
    isInProgress && recordingState === 'idle' && recordingReady && hasTranscript && pendingCaptureBlocks === 0
  const canCreateManual = isInProgress && recordingState === 'idle'
  const canConfirmDocument = recordingState === 'idle' && working == null
  const confirmationBlockedReason = recordingState !== 'idle'
    ? 'Encerre a gravação e aguarde o processamento do áudio antes de confirmar.'
    : working
      ? 'Aguarde a operação clínica em andamento antes de confirmar.'
      : undefined
  const aiBlockedReason = recordingState === 'recording'
    ? 'Encerre a gravação para gerar a evolução. O PEP continua sendo preenchido durante a conversa.'
    : recordingState === 'processing'
      ? 'O áudio e o preenchimento do PEP ainda estão sendo consolidados.'
      : pendingCaptureBlocks > 0
        ? `Aguarde: ${pendingCaptureBlocks} trecho(s) de áudio ainda estão sendo transcritos.`
      : !recordingReady
        ? 'Há consentimentos pendentes para transcrição e assistência por IA.'
        : !hasTranscript
          ? 'Ainda não há falas transcritas para gerar a evolução.'
          : undefined
  // Prévia ao vivo: texto parcial que ainda não é transcrição confirmada.
  const pendingTranscript = liveTranscript
  const status = STATUS_INFO[currentConsultation.status] || STATUS_INFO.em_espera

  const openAssistantSection = (section: SidePanelTab) => {
    setSideTab(section)
    setMobileView('painel')
  }

  const activeDocument = runtime?.definition.documents.find((document) => document.kind === documentKind)
  const activeTab = activeDocument?.tabs.find((tab) => tab.id === activeTabId) || activeDocument?.tabs[0]
  const runtimeDocument = runtime?.documents.find((document) => document.kind === documentKind)

  useEffect(() => {
    if (!activeDocument?.tabs.length) return
    if (!activeDocument.tabs.some((tab) => tab.id === activeTabId)) {
      setActiveTabId(activeDocument.tabs[0].id)
    }
  }, [activeDocument, activeTabId])

  const assistantBusy = working != null || recordingState !== 'idle'

  const handleStartConsultation = async (rememberTerms: boolean) => {
    if (working) return
    setStartConflict(null)
    setStartError(null)
    setWorking('start')
    try {
      const updated = await api.consultations.start(consultation.id)
      setCurrentConsultation(updated)
      queryClient.setQueryData(['consultations', consultation.id], updated)
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['schedule-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['schedule-calendar'] }),
        queryClient.invalidateQueries({ queryKey: ['agenda-calendar'] }),
        queryClient.invalidateQueries({ queryKey: ['agenda-slots'] }),
        queryClient.invalidateQueries({ queryKey: ['patients'] }),
      ])
      setRememberStartTerms(rememberTerms)
      setStartDialogOpen(false)
      setStartConflict(null)
      setStartError(null)
      notify('success', 'Consulta iniciada', 'O preenchimento manual está liberado. A gravação depende dos consentimentos.')
      if (!recordingReady) openAssistantSection('preparacao')
      setLastError(null)
    } catch (error) {
      const conflict = parseActiveConsultationStartConflict(error)
      if (conflict) {
        setStartConflict(conflict)
        setStartError(null)
        setLastError(conflict.message)
      } else {
        setStartError(error instanceof Error ? error.message : 'Não foi possível iniciar a consulta')
        reportError('Não foi possível iniciar a consulta', error)
      }
    } finally {
      setWorking(null)
    }
  }

  const handleStartRecording = () => {
    if (!isInProgress) {
      notify('error', 'Inicie a consulta antes de gravar')
      return
    }
    if (!recordingReady) {
      openAssistantSection('preparacao')
      notify('error', 'Gravação bloqueada', 'Registre os consentimentos de áudio, IA e participantes ativos.')
      return
    }
    void startRecording()
      .then(() => notify(
        'success',
        'Gravação iniciada',
        'A conversa será transcrita e o PEP atualizado durante o atendimento.'
      ))
      .catch((error) => reportError('Não foi possível iniciar a gravação', error))
  }

  const handleStopRecording = () => {
    void stopRecording()
      .then(() => notify(
        'info',
        'Gravação encerrada',
        'A transcrição e o preenchimento do PEP foram consolidados.'
      ))
      .catch((error) => reportError('Não foi possível encerrar a gravação', error))
  }

  const handleOpenFinalization = async () => {
    if (working) {
      notify('info', 'Aguarde a operação atual', 'Depois você poderá preparar a evolução para finalizar o atendimento.')
      return
    }
    if (recordingState === 'processing') {
      notify('info', 'Áudio em processamento', 'Aguarde a preservação do áudio antes de finalizar.')
      return
    }
    if (recordingState === 'recording') {
      const accepted = await confirm({
        title: 'Parar a gravação para finalizar?',
        description: 'O áudio será preservado e processado antes de abrir a evolução clínica.',
        confirmLabel: 'Parar e continuar',
      })
      if (!accepted) return
      try {
        await stopRecording()
      } catch (error) {
        reportError('Não foi possível encerrar a gravação', error)
        return
      }
    }

    try {
      await dynamic.flushPending()
      openAssistantSection('evolucao')
      notify(
        'info',
        'Finalizar atendimento',
        'Crie ou revise a evolução compartilhável e confirme para encerrar a consulta.'
      )
    } catch (error) {
      reportError('Não foi possível preparar a finalização', error)
    }
  }

  const handleConsent = async (
    type: DynamicConsentType,
    granted: boolean,
    participantId?: string
  ) => {
    setWorking(`consent:${type}:${participantId || 'consulta'}`)
    try {
      await dynamicConsultationApi.recordConsent(consultation.id, {
        type,
        granted,
        participantId,
        evidence: { source: 'interface_consulta', recordedAt: new Date().toISOString() },
      })
      await refreshRuntime()
      notify('success', 'Decisão registrada', 'O registro permanece na trilha de consentimentos.')
    } catch (error) {
      reportError('Não foi possível registrar o consentimento', error)
    } finally {
      setWorking(null)
    }
  }

  const handleAddParticipant = async (data: { name: string; role: string }) => {
    setWorking('participant:add')
    try {
      await dynamicConsultationApi.addParticipant(consultation.id, data)
      await refreshRuntime()
      notify('success', 'Participante cadastrado', 'Agora registre a autorização ou recusa separadamente.')
    } catch (error) {
      reportError('Não foi possível cadastrar o participante', error)
    } finally {
      setWorking(null)
    }
  }

  const handleUpdateParticipant = async (
    participantId: string,
    data: Pick<DynamicParticipant, 'active'>
  ) => {
    setWorking(`participant:${participantId}`)
    try {
      await dynamicConsultationApi.updateParticipant(consultation.id, participantId, data)
      await refreshRuntime()
      notify('success', 'Participante atualizado')
    } catch (error) {
      reportError('Não foi possível atualizar o participante', error)
    } finally {
      setWorking(null)
    }
  }

  const handleInterpret = async () => {
    setWorking('interpret')
    try {
      await dynamic.flushPending()
      const result = await dynamicConsultationApi.reinterpret(consultation.id)
      await refreshRuntime()
      openAssistantSection('revisao')
      setLastError(null)
      notify(
        'success',
        'Prontuário reinterpretado',
        `${result.updates.length} campo(s) sugerido(s) e ${result.quarantine.length} item(ns) enviado(s) à revisão.`
      )
    } catch (error) {
      reportError('Não foi possível reinterpretar a consulta', error)
    } finally {
      setWorking(null)
    }
  }

  const handleResolveQuarantine = async (
    item: DynamicQuarantineItem,
    action: 'dismiss' | 'restore',
    restore?: { fieldId: string; documentKind: ClinicalDocumentKind; value: unknown }
  ) => {
    setWorking(`quarantine:${item.id}`)
    try {
      await dynamicConsultationApi.resolveQuarantine(
        consultation.id,
        item.id,
        action === 'dismiss' ? { action } : { action, ...restore! }
      )
      await refreshRuntime()
      notify('success', action === 'dismiss' ? 'Item descartado após revisão' : 'Item restaurado como informação manual')
    } catch (error) {
      reportError('Não foi possível concluir a revisão', error)
    } finally {
      setWorking(null)
    }
  }

  const handleAcceptAiValue = async (
    fieldId: string,
    kind: ClinicalDocumentKind,
    value: unknown,
    label?: string
  ) => {
    if (isFinished && adendumReason.trim().length < 5) {
      notify('error', 'Informe o motivo do adendo', 'Consultas finalizadas não podem ser alteradas sem justificativa.')
      return false
    }
    dynamic.updateField(kind, fieldId, value, {
      immediate: true,
      reason: isFinished ? adendumReason.trim() : 'Confirmado após revisão profissional',
    })
    await dynamic.flushPending()
    await refreshRuntime()
    notify('success', label ? `Aceito: ${label}` : 'Valor confirmado', 'Registrado como revisado pelo profissional.')
    return true
  }

  const handleTranscriptVersionCreated = async (
    result: DynamicTranscriptVersionCreateResult
  ) => {
    dynamic.setRuntime(result.runtime)
    setLastError(null)

    try {
      await dynamicConsultationApi.reinterpret(consultation.id)
      await refreshRuntime()
      notify(
        'success',
        'Correção preservada',
        `A versão ${result.savedVersion} foi registrada e o PEP foi recalculado.`
      )
    } catch (error) {
      await refreshRuntime().catch(() => undefined)
      reportError(
        'A correção foi salva, mas o PEP não pôde ser recalculado agora',
        error
      )
    }
  }

  const handleGenerateDocument = async (
    format: ClinicalDocumentFormat,
    kind: ClinicalDocumentKind
  ) => {
    setWorking('document:generate')
    try {
      await dynamic.flushPending()
      await dynamicConsultationApi.generateDocument(consultation.id, {
        format,
        documentKind: kind,
      })
      await refreshRuntime()
      notify('success', `${format} gerado`, 'Revise e edite todas as seções antes de confirmar.')
    } catch (error) {
      if (
        error instanceof ApiError &&
        ['AUTHORIZED_SPEECH_REQUIRED', 'SPEAKER_CONFIRMATION_REQUIRED'].includes(error.code || '')
      ) {
        setSideTab('evolucao')
        setLastError('Ainda não há falas elegíveis suficientes para gerar a evolução.')
        notify(
          'info',
          'Não há falas elegíveis para a evolução',
          'Vozes ambíguas clinicamente relevantes podem entrar como fonte não identificada e exigem revisão. Falas sem relação com o atendimento ou com recusa não são usadas.'
        )
      } else {
        reportError(`Não foi possível gerar ${format}`, error)
      }
    } finally {
      setWorking(null)
    }
  }

  const handleCreateManualDocument = async (content: DynamicGeneratedContent) => {
    setWorking('document:manual')
    try {
      await dynamic.flushPending()
      await dynamicConsultationApi.generateDocument(consultation.id, {
        format: content.format,
        documentKind: content.documentKind,
        manualContent: content,
      })
      await refreshRuntime()
      notify('success', 'Rascunho manual salvo', 'Confirme a revisão profissional para concluir o documento.')
    } catch (error) {
      reportError('Não foi possível salvar a evolução manual', error)
    } finally {
      setWorking(null)
    }
  }

  const handleConfirmDocument = async (
    document: DynamicGeneratedDocument,
    content: DynamicGeneratedContent,
    reason?: string
  ) => {
    if (recordingState !== 'idle' || working) {
      notify(
        'info',
        'Finalização temporariamente bloqueada',
        recordingState !== 'idle'
          ? 'Encerre a gravação e aguarde o áudio ser preservado antes de confirmar.'
          : 'Aguarde a operação clínica em andamento.'
      )
      return
    }
    const isAmendment = document.status === 'confirmado'
    const accepted = await confirm({
      title: isAmendment ? 'Registrar adendo imutável?' : 'Confirmar revisão profissional?',
      description: isAmendment
        ? 'O documento original permanecerá preservado. A correção será vinculada com autor, data e motivo.'
        : document.documentKind === 'compartilhavel'
        ? 'O documento compartilhável será confirmado e a consulta será finalizada. Alterações posteriores exigirão adendo com motivo.'
        : 'O registro restrito será confirmado e permanecerá separado do prontuário compartilhável.',
      confirmLabel: isAmendment
        ? 'Registrar adendo'
        : document.documentKind === 'compartilhavel' ? 'Confirmar e finalizar' : 'Confirmar registro',
    })
    if (!accepted) return

    setWorking(`document:confirm:${document.id}`)
    try {
      await dynamic.flushPending()
      await dynamicConsultationApi.confirmDocument(consultation.id, document.id, content, reason)
      await refreshRuntime()
      const updated = await api.consultations.get(consultation.id)
      setCurrentConsultation(updated)
      queryClient.setQueryData(['consultations', consultation.id], updated)
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['schedule-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['schedule-calendar'] }),
        queryClient.invalidateQueries({ queryKey: ['agenda-calendar'] }),
        queryClient.invalidateQueries({ queryKey: ['agenda-slots'] }),
        queryClient.invalidateQueries({ queryKey: ['patients'] }),
      ])
      notify(
        'success',
        isAmendment
          ? 'Adendo registrado'
          : document.documentKind === 'compartilhavel' ? 'Consulta finalizada' : 'Registro restrito confirmado',
        'A revisão, o autor e a data foram registrados.'
      )
    } catch (error) {
      reportError('Não foi possível confirmar o documento', error)
    } finally {
      setWorking(null)
    }
  }

  const handleMedicationSearch = async (name: string) => {
    setWorking('medication:search')
    try {
      const result = await dynamicConsultationApi.medicationReference(consultation.id, name)
      await refreshRuntime()
      notify(
        result.found ? 'success' : 'info',
        result.found ? 'Fonte oficial localizada' : 'Fonte oficial não localizada',
        'A referência não altera o prontuário até ser aceita pelo profissional.'
      )
    } finally {
      setWorking(null)
    }
  }

  const handleMedicationReview = async (
    reference: DynamicMedicationReferenceRecord,
    action: 'accept' | 'dismiss'
  ) => {
    const referenceId = reference.id || reference.recordId
    if (!referenceId) throw new Error('Referência farmacológica sem identificador')
    setWorking(`medication:${referenceId}`)
    try {
      await dynamicConsultationApi.reviewMedicationReference(consultation.id, referenceId, action)
      await refreshRuntime()
      notify('success', action === 'accept' ? 'Referência aceita após revisão' : 'Referência descartada')
    } finally {
      setWorking(null)
    }
  }

  const handleExport = async (kind: ClinicalDocumentKind) => {
    setWorking(`export:${kind}`)
    try {
      await dynamic.flushPending()
      const { blob, filename } = await dynamicConsultationApi.exportDocument(consultation.id, kind)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      notify('success', kind === 'restrito' ? 'Registro restrito exportado separadamente' : 'Prontuário exportado')
    } catch (error) {
      reportError('Não foi possível exportar o documento', error)
    } finally {
      setWorking(null)
    }
  }

  const applyLatestVersion = async (versionId: string, suppressWarning: boolean) => {
    setVersionBusy(true)
    try {
      const result = await dynamicConsultationApi.changeFormVersion(
        consultation.id,
        versionId,
        suppressWarning
      )
      setVersionPreview(null)
      await refreshRuntime()
      await queryClient.invalidateQueries({ queryKey: ['consultations', consultation.id] })
      notify('success', 'Formulário atualizado', result.message)
    } catch (error) {
      reportError('Não foi possível atualizar o formulário', error)
    } finally {
      setVersionBusy(false)
    }
  }

  const handlePreviewLatestVersion = async () => {
    if (!runtime?.template.latestVersionId) return
    if (runtime.suppressFormChangeWarning) {
      await applyLatestVersion(runtime.template.latestVersionId, true)
      return
    }
    setVersionBusy(true)
    try {
      setVersionPreview(await dynamicConsultationApi.previewFormVersion(
        consultation.id,
        runtime.template.latestVersionId
      ))
    } catch (error) {
      reportError('Não foi possível comparar as versões', error)
    } finally {
      setVersionBusy(false)
    }
  }

  /* ---------------------------------------------------------------- */
  /* Revisão: fila, seleção, ações e atalhos                           */
  /* ---------------------------------------------------------------- */

  const reviewQueue = useMemo(() => (runtime ? buildReviewQueue(runtime) : []), [runtime])
  const fieldIndex = useMemo(
    () => (runtime ? indexFormFields(runtime) : new Map<string, never>()),
    [runtime]
  )
  const fieldOptions = useMemo(() => Array.from(fieldIndex.values()), [fieldIndex])
  const selectedReview = reviewQueue.find((item) => item.key === selectedReviewKey) ?? null
  const selectedLocation = selectedReview?.location ?? null
  const selectedLocationKey = selectedLocation
    ? fieldLocationKey(selectedLocation.documentKind, selectedLocation.field.id)
    : null
  const selectedTabId = selectedLocation?.tab.id ?? null
  const confirmedCount = useMemo(
    () => runtime?.documents.reduce(
      (total, document) => total + Object.values(document.values)
        .filter((value) => value.reviewStatus === 'confirmado' && !isEmptyFieldValue(value.value)).length,
      0
    ) ?? 0,
    [runtime]
  )
  const quarantineByField = useMemo(() => {
    const map = new Map<string, QuarantineReviewItem[]>()
    for (const item of reviewQueue) {
      if (item.type !== 'quarantine' || item.location?.documentKind !== documentKind) continue
      const fieldId = item.location.field.id
      map.set(fieldId, [...(map.get(fieldId) || []), item])
    }
    return map
  }, [documentKind, reviewQueue])
  const reviewBusyKey = working?.startsWith('review:')
    ? working.slice('review:'.length)
    : working?.startsWith('quarantine:')
      ? `q:${working.slice('quarantine:'.length)}`
      : null

  // Item resolvido fora da fila (por edição direta, por exemplo): limpa a seleção.
  useEffect(() => {
    if (selectedReviewKey && !reviewQueue.some((item) => item.key === selectedReviewKey)) {
      setSelectedReviewKey(null)
      setEditingReviewKey(null)
    }
  }, [reviewQueue, selectedReviewKey])

  // Selecionar um item leva o formulário ao campo correspondente.
  useEffect(() => {
    if (!selectedLocationKey || !selectedTabId) return
    const kind = selectedLocationKey.split(':')[0] as ClinicalDocumentKind
    setDocumentKind(kind)
    setActiveTabId(selectedTabId)
    const frame = window.requestAnimationFrame(() => {
      const element = Array.from(formScrollRef.current?.querySelectorAll<HTMLElement>('[data-field-key]') || [])
        .find((candidate) => candidate.dataset.fieldKey === selectedLocationKey)
      element?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [selectedLocationKey, selectedTabId])

  const selectReviewItem = useCallback((key: string | null) => {
    setSelectedReviewKey(key)
    setEditingReviewKey(null)
  }, [])

  const focusReviewList = () => {
    window.requestAnimationFrame(() => {
      reviewListRef.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus()
    })
  }

  const focusFieldInput = (kind: ClinicalDocumentKind, fieldId: string) => {
    // Espera a troca de aba/documento renderizar antes de focar.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const element = document.getElementById(dynamicFieldInputId(kind, fieldId))
      if (!element) return
      const focusable = element.matches('input, textarea, select')
        ? element
        : element.querySelector<HTMLElement>('input, textarea, select') || element
      focusable.focus()
      if (focusable instanceof HTMLTextAreaElement || (focusable instanceof HTMLInputElement && focusable.type === 'text')) {
        const length = focusable.value.length
        focusable.setSelectionRange(length, length)
      }
    }))
  }

  const runReviewAction = async (item: ReviewItem, action: () => Promise<boolean | void>) => {
    const next = nextSelectionAfterResolve(reviewQueue, item.key)
    try {
      const done = await action()
      if (done !== false) {
        setSelectedReviewKey(next)
        setEditingReviewKey(null)
      }
    } catch (error) {
      reportError('Não foi possível concluir a revisão', error)
    }
  }

  const acceptReviewItem = (item: ReviewItem) => {
    if (working || !item.canAccept) return
    if (item.type === 'field') {
      void runReviewAction(item, async () => {
        setWorking(`review:${item.key}`)
        try {
          return await handleAcceptAiValue(item.fieldId, item.documentKind, item.acceptValue, item.title)
        } finally {
          setWorking(null)
        }
      })
      return
    }
    const location = item.location
    if (!location) return
    void runReviewAction(item, () => handleResolveQuarantine(item.item, 'restore', {
      fieldId: location.field.id,
      documentKind: location.documentKind,
      value: item.acceptValue,
    }))
  }

  const editReviewItem = (item: ReviewItem) => {
    selectReviewItem(item.key)
    if (item.type === 'quarantine') {
      setEditingReviewKey(item.key)
      openAssistantSection('revisao')
      return
    }
    setDocumentKind(item.documentKind)
    if (item.location) setActiveTabId(item.location.tab.id)
    setMobileView('formulario')
    returnToReviewRef.current = true
    focusFieldInput(item.documentKind, item.fieldId)
  }

  const rejectReviewItem = (item: ReviewItem) => {
    if (working) return
    if (item.type === 'field') {
      if (item.location?.field.required) {
        notify('info', 'Campo obrigatório', 'Corrija o valor no campo em vez de rejeitar a sugestão.')
        editReviewItem(item)
        return
      }
      if (isFinished && adendumReason.trim().length < 5) {
        notify('error', 'Informe o motivo do adendo', 'Consultas finalizadas não podem ser alteradas sem justificativa.')
        return
      }
      void runReviewAction(item, async () => {
        setWorking(`review:${item.key}`)
        try {
          dynamic.updateField(item.documentKind, item.fieldId, null, {
            immediate: true,
            reason: isFinished ? adendumReason.trim() : 'Sugestão rejeitada na revisão profissional',
          })
          await dynamic.flushPending()
          await refreshRuntime()
          notify('success', `Rejeitado: ${item.title}`, 'O campo ficou vazio e a decisão foi registrada no histórico.')
        } finally {
          setWorking(null)
        }
      })
      return
    }
    void runReviewAction(item, async () => {
      if (item.risk) {
        const accepted = await confirm({
          title: 'Marcar alerta como avaliado?',
          description: 'O alerta sai da fila e continua registrado na trilha de revisão, com autor e data.',
          confirmLabel: 'Marcar como avaliado',
        })
        if (!accepted) return false
      }
      await handleResolveQuarantine(item.item, 'dismiss')
    })
  }

  const moveReviewSelection = (delta: number) => {
    if (!reviewQueue.length) return
    const index = reviewQueue.findIndex((item) => item.key === selectedReviewKey)
    const nextIndex = index < 0
      ? (delta > 0 ? 0 : reviewQueue.length - 1)
      : Math.min(reviewQueue.length - 1, Math.max(0, index + delta))
    selectReviewItem(reviewQueue[nextIndex].key)
    if (sideTab !== 'revisao' && (isMedium || mobileView === 'painel')) setSideTab('revisao')
  }

  const handleShortcut = (shortcut: ReviewShortcut, event: KeyboardEvent) => {
    if (shortcut === 'leave-field') {
      if (!returnToReviewRef.current) return
      event.preventDefault()
      returnToReviewRef.current = false
      if (event.target instanceof HTMLElement) event.target.blur()
      openAssistantSection('revisao')
      focusReviewList()
      return
    }
    if (shortcut === 'help') {
      event.preventDefault()
      setShortcutsOpen((current) => !current)
      return
    }
    if (!reviewQueue.length) return
    event.preventDefault()
    if (shortcut === 'next') return moveReviewSelection(1)
    if (shortcut === 'previous') return moveReviewSelection(-1)
    if (!selectedReview) {
      selectReviewItem(reviewQueue[0].key)
      return
    }
    if (shortcut === 'accept') acceptReviewItem(selectedReview)
    else if (shortcut === 'reject') rejectReviewItem(selectedReview)
    else if (shortcut === 'edit') editReviewItem(selectedReview)
  }

  useReviewShortcuts(Boolean(runtime) && !shortcutsOpen, handleShortcut)

  const fieldReviewKey = (fieldId: string) => {
    const fieldKey = `f:${documentKind}:${fieldId}`
    if (reviewQueue.some((item) => item.key === fieldKey)) return fieldKey
    return quarantineByField.get(fieldId)?.[0]?.key ?? null
  }

  if (dynamic.isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-canvas">
        <div className="text-center">
          <Mascote estado="pensando" tamanho="lg" className="mx-auto block" />
          <p className="mt-2 text-sm text-ink-muted" role="status">Carregando a consulta…</p>
        </div>
      </div>
    )
  }

  if (dynamic.error || !runtime) {
    return (
      <div className="flex h-dvh items-center justify-center bg-canvas p-4">
        <div className="w-full max-w-md rounded-panel border border-state-danger-line bg-surface p-5 text-center shadow-panel">
          <Mascote estado="atencao" tamanho="lg" className="mx-auto block" />
          <h1 className="mt-2 text-base font-semibold text-ink">Formulário indisponível</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {dynamic.error instanceof Error ? dynamic.error.message : 'Não foi possível carregar esta consulta.'}
          </p>
          <Button className="mt-4" onClick={() => void dynamic.refetch()}>Tentar novamente</Button>
        </div>
      </div>
    )
  }

  const fieldEditingDisabled = isFinished && adendumReason.trim().length < 5
  const blockingReviewCount = reviewQueue.filter((item) => item.blocking).length
  const visibleSideTabs = SIDE_PANEL_TABS.filter((tab) => tab.id !== 'transcricao' || !isWide)
  const effectiveSideTab: SidePanelTab = isWide && sideTab === 'transcricao' ? 'revisao' : sideTab

  const recordingBar = isInProgress ? (
    <RecordingBar
      recordingState={recordingState}
      transcriptionMode={transcriptionMode}
      connectionError={connectionError}
      isInterpreting={working === 'interpret' || isServerInterpreting}
      speaking={speaking}
      uploadStatus={uploadStatus}
      pendingServerBlocks={captureStatus?.pendentes || 0}
      disabled={!recordingReady}
      disabledReason={recordingBlockers.length
        ? `Pendências para gravar: ${recordingBlockers.join(', ')}.`
        : 'Registre os consentimentos antes de gravar.'}
      onPrepare={() => openAssistantSection('preparacao')}
      onStart={handleStartRecording}
      onStop={handleStopRecording}
      className={isWide ? undefined : 'border-b-0'}
    />
  ) : null

  const transcriptPanel = (className?: string) => (
    <TranscriptPanel
      runtime={runtime}
      liveText={pendingTranscript}
      recordingControl={isWide ? recordingBar : null}
      highlightedEvidence={selectedReview?.evidence || []}
      highlightLabel={selectedReview && selectedReview.evidence.length ? selectedReview.title : null}
      onOpenHistory={() => setConversationHistoryOpen(true)}
      className={className}
    />
  )

  const renderSideContent = () => {
    switch (effectiveSideTab) {
      case 'transcricao':
        return transcriptPanel('h-full')
      case 'preparacao':
        return (
          <DynamicPreparationPanel
            runtime={runtime}
            busy={assistantBusy}
            onConsent={(type, granted, participantId) => void handleConsent(type, granted, participantId)}
            onAddParticipant={(data) => void handleAddParticipant(data)}
            onUpdateParticipant={(participantId, data) => void handleUpdateParticipant(participantId, data)}
          />
        )
      case 'medicamentos':
        return (
          <DynamicMedicationPanel
            references={runtime.medicationReferences}
            disabled={assistantBusy || isFinished}
            isSearching={working === 'medication:search'}
            reviewingId={working?.startsWith('medication:') ? working.replace('medication:', '') : null}
            onSearch={handleMedicationSearch}
            onAccept={(reference) => handleMedicationReview(reference, 'accept')}
            onDismiss={(reference) => handleMedicationReview(reference, 'dismiss')}
          />
        )
      case 'evolucao':
        return (
          <DynamicEvolutionPanel
            runtime={runtime}
            busy={working?.startsWith('document:')}
            canGenerate={canGenerateWithAi}
            aiBlockedReason={aiBlockedReason}
            excludedVoiceCount={voiceReadiness?.unknownVoiceCount || 0}
            canCreateManual={canCreateManual}
            canConfirm={canConfirmDocument}
            confirmationBlockedReason={confirmationBlockedReason}
            onGenerate={(format, kind) => void handleGenerateDocument(format, kind)}
            onCreateManual={(content) => void handleCreateManualDocument(content)}
            onConfirm={(document, content) => void handleConfirmDocument(document, content)}
          />
        )
      default:
        return (
          <div ref={reviewListRef} className="min-h-full">
            <DynamicReviewPanel
              queue={reviewQueue}
              fields={fieldOptions}
              selectedKey={selectedReviewKey}
              editingKey={editingReviewKey}
              busyKey={reviewBusyKey}
              confirmedCount={confirmedCount}
              actions={{
                onSelect: selectReviewItem,
                onMove: moveReviewSelection,
                onAccept: acceptReviewItem,
                onReject: rejectReviewItem,
                onEdit: editReviewItem,
                onCancelEdit: () => {
                  setEditingReviewKey(null)
                  focusReviewList()
                },
                onRestore: (item, fieldId, kind, value) => void runReviewAction(
                  item,
                  () => handleResolveQuarantine(item.item, 'restore', { fieldId, documentKind: kind, value })
                ),
              }}
            />
          </div>
        )
    }
  }

  const sidePanel = (
    <Panel aria-label="Painel clínico" className={cn(isMedium ? 'w-[340px] shrink-0 border-l border-line xl:w-[372px]' : 'flex-1')}>
      <div className="flex h-11 shrink-0 items-stretch overflow-x-auto border-b border-line px-1.5 scrollbar-thin" role="tablist" aria-label="Ferramentas da consulta">
        {visibleSideTabs.map((tab) => {
          const active = effectiveSideTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={tab.title}
              onClick={() => setSideTab(tab.id)}
              className={cn(
                'relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2 text-xs font-medium transition-colors',
                active ? 'text-ink' : 'text-ink-muted hover:text-ink-secondary'
              )}
            >
              {tab.label}
              {tab.id === 'revisao' && reviewQueue.length ? (
                <CountBadge value={reviewQueue.length} tone={blockingReviewCount ? 'warn' : 'info'} aria-hidden="true" />
              ) : null}
              {active ? <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-primary-600" aria-hidden="true" /> : null}
            </button>
          )
        })}
      </div>
      <div
        role="tabpanel"
        aria-label={visibleSideTabs.find((tab) => tab.id === effectiveSideTab)?.title}
        className={cn(
          'min-h-0 flex-1 scrollbar-thin',
          effectiveSideTab === 'transcricao' ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain'
        )}
      >
        {renderSideContent()}
      </div>
    </Panel>
  )

  const formPanel = (
    <Panel aria-label="Formulário" className="flex-1 bg-canvas">
      <div className="shrink-0 border-b border-line bg-surface">
        <div className="flex min-h-11 items-center gap-2 px-3">
          <div className="inline-flex rounded-control border border-line bg-surface-sunken p-0.5" role="tablist" aria-label="Documento clínico">
            {(['compartilhavel', 'restrito'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                role="tab"
                aria-selected={documentKind === kind}
                aria-label={kind === 'restrito' ? 'Registro restrito' : 'Prontuário'}
                onClick={() => setDocumentKind(kind)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2.5 text-xs font-medium transition-colors',
                  documentKind === kind
                    ? cn('bg-surface shadow-panel', kind === 'restrito' ? 'text-state-restricted' : 'text-ink')
                    : 'text-ink-muted hover:text-ink-secondary'
                )}
              >
                {kind === 'restrito'
                  ? <LockKeyhole className="h-3.5 w-3.5" aria-hidden="true" />
                  : <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
                {kind === 'restrito'
                  ? <><span className="sm:hidden">Restrito</span><span className="hidden sm:inline">Registro restrito</span></>
                  : 'Prontuário'}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => void handleInterpret()}
              disabled={!canGenerateWithAi || working === 'interpret'}
              title={aiBlockedReason || 'Reler a conversa inteira e atualizar as sugestões do formulário'}
            >
              {working === 'interpret'
                ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              Atualizar com IA
            </Button>
          </div>
        </div>
        <nav className="flex gap-0.5 overflow-x-auto px-2 scrollbar-hide" aria-label="Abas do prontuário">
          {activeDocument?.tabs.map((tab) => {
            const requiredMissing = tab.elements.filter(
              (field) => field.required && isEmptyFieldValue(dynamic.values[documentKind][field.id])
            ).length
            const pendingInTab = reviewQueue.filter(
              (item) => item.location?.documentKind === documentKind && item.location.tab.id === tab.id
            ).length
            const active = activeTab?.id === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTabId(tab.id)}
                aria-current={active ? 'page' : undefined}
                title={requiredMissing ? `${requiredMissing} obrigatório(s) sem valor` : undefined}
                className={cn(
                  'relative inline-flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-[13px] transition-colors',
                  active ? 'font-medium text-ink' : 'text-ink-muted hover:text-ink-secondary'
                )}
              >
                {tab.label}
                {pendingInTab ? (
                  <CountBadge value={pendingInTab} tone="info" title={`${pendingInTab} para revisar`} />
                ) : requiredMissing ? (
                  <CountBadge value={requiredMissing} tone="warn" title={`${requiredMissing} obrigatório(s) pendente(s)`} />
                ) : null}
                {active ? <span className="absolute inset-x-1.5 bottom-0 h-0.5 rounded-full bg-primary-600" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </nav>
      </div>

      <PanelBody ref={formScrollRef} className="px-3 pb-16 pt-3 sm:px-5 lg:pt-4">
        <div className="mx-auto w-full max-w-[1100px]">
          {documentKind === 'restrito' ? (
            <div className="mb-3 flex items-start gap-2 rounded-panel border border-state-restricted-line bg-state-restricted-soft px-3 py-2">
              <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-state-restricted" aria-hidden="true" />
              <p className="text-xs text-state-restricted">
                <span className="font-semibold">Registro clínico restrito.</span>{' '}
                <span>Conteúdo privativo do profissional, separado do prontuário compartilhável e de sua exportação.</span>
              </p>
            </div>
          ) : null}
          {activeTab ? (
            <section className="rounded-panel border border-line bg-surface px-4 py-3 shadow-panel sm:px-5">
              <DynamicTabRenderer
                tab={activeTab}
                documentKind={documentKind}
                values={dynamic.values[documentKind]}
                metadata={runtimeDocument?.values || {}}
                quarantineByField={quarantineByField}
                selectedFieldId={selectedLocation?.documentKind === documentKind ? selectedLocation.field.id : null}
                disabled={fieldEditingDisabled}
                onChange={(fieldId, value) => dynamic.updateField(documentKind, fieldId, value, {
                  reason: isFinished ? adendumReason.trim() : undefined,
                })}
                actions={{
                  onSelectField: (fieldId) => {
                    const key = fieldReviewKey(fieldId)
                    if (key && key !== selectedReviewKey) selectReviewItem(key)
                  },
                  onShowOrigin: (fieldId) => {
                    const key = fieldReviewKey(fieldId)
                    if (key) selectReviewItem(key)
                    if (!isWide) openAssistantSection('transcricao')
                  },
                  onAcceptField: (fieldId) => {
                    const item = reviewQueue.find((entry) => entry.key === `f:${documentKind}:${fieldId}`)
                    if (item) acceptReviewItem(item)
                  },
                  onRejectField: (fieldId) => {
                    const item = reviewQueue.find((entry) => entry.key === `f:${documentKind}:${fieldId}`)
                    if (item) rejectReviewItem(item)
                  },
                  onOpenQuarantine: (key) => {
                    selectReviewItem(key)
                    openAssistantSection('revisao')
                  },
                }}
              />
            </section>
          ) : (
            <div className="rounded-panel border border-dashed border-line-strong bg-surface p-8 text-center text-sm text-ink-muted">
              Nenhuma aba foi cadastrada neste documento.
            </div>
          )}
        </div>
      </PanelBody>
    </Panel>
  )

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
      {isWaiting && startDialogOpen && startTermsPreferenceLoaded ? (
        <ConsultationStartDialog
          patientName={currentConsultation.patient?.name || 'Paciente'}
          scheduledAt={currentConsultation.scheduledAt}
          templateName={runtime.template.name}
          remembered={rememberStartTerms}
          busy={working === 'start'}
          conflict={startConflict}
          errorMessage={startError}
          onClose={() => setStartDialogOpen(false)}
          onStart={handleStartConsultation}
          onOpenActiveConsultation={(consultationId) => {
            setStartDialogOpen(false)
            router.push(`/consultations/${encodeURIComponent(consultationId)}`)
          }}
        />
      ) : null}

      {versionPreview ? (
        <DynamicVersionDialog
          preview={versionPreview}
          busy={versionBusy}
          onClose={() => setVersionPreview(null)}
          onConfirm={(suppressWarning) => void applyLatestVersion(versionPreview.next.id, suppressWarning)}
        />
      ) : null}

      {conversationHistoryOpen ? (
        <DynamicConversationHistoryModal
          runtime={runtime}
          consultationStatus={currentConsultation.status}
          onClose={() => setConversationHistoryOpen(false)}
          onBeforeVersionCreate={async () => {
            await dynamic.flushPending()
          }}
          onVersionCreated={handleTranscriptVersionCreated}
          onTurnRolesCorrected={async () => {
            await dynamic.refetch()
          }}
        />
      ) : null}

      {shortcutsOpen ? <ShortcutsDialog onClose={() => setShortcutsOpen(false)} /> : null}

      <header className="z-20 flex min-h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 py-2 sm:gap-3 sm:px-3">
        <Link
          href={currentConsultation.patient ? `/patients/${currentConsultation.patient.id}` : '/patients'}
          onClick={(event) => {
            event.preventDefault()
            if (recordingState === 'processing') {
              notify('info', 'Áudio em processamento', 'Aguarde a preservação do áudio antes de sair.')
              return
            }
            const target = currentConsultation.patient ? `/patients/${currentConsultation.patient.id}` : '/patients'
            void (async () => {
              if (recordingState === 'recording') await stopRecording()
              await dynamic.flushPending()
              router.push(target)
            })().catch((error) => reportError('Não foi possível sair com segurança', error))
          }}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-surface-sunken hover:text-ink"
          aria-label="Voltar ao paciente"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-[15px] font-semibold text-ink">
              {currentConsultation.patient?.name || 'Paciente'}
            </h1>
            <Badge tone={status.tone}>{status.label}</Badge>
            {currentConsultation.patient?.allergies ? (
              <Badge tone="danger" className="hidden max-w-[18rem] sm:inline-flex" title={`Alergias: ${currentConsultation.patient.allergies}`}>
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">Alergias: {currentConsultation.patient.allergies}</span>
              </Badge>
            ) : null}
          </div>
          <p className="truncate text-2xs text-ink-muted">
            {runtime.template.name} · versão {runtime.template.version}
          </p>
        </div>

        <span className="hidden items-center gap-1 whitespace-nowrap text-2xs text-ink-muted md:inline-flex" role="status" aria-live="polite">
          {dynamic.saveState === 'error' ? (
            <><CloudOff className="h-3.5 w-3.5 text-state-danger" aria-hidden="true" /> Não salvo</>
          ) : dynamic.saveState === 'saving' ? (
            <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Salvando</>
          ) : dynamic.hasPendingChanges ? (
            <><Save className="h-3.5 w-3.5" aria-hidden="true" /> Alterações pendentes</>
          ) : dynamic.lastSavedAt ? (
            <><CheckCircle2 className="h-3.5 w-3.5 text-state-ok" aria-hidden="true" /> Salvo às {dynamic.lastSavedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</>
          ) : (
            <><CheckCircle2 className="h-3.5 w-3.5 text-state-ok" aria-hidden="true" /> Salvamento automático</>
          )}
        </span>

        <div className="flex shrink-0 items-center gap-0.5">
          <Button size="icon-sm" variant="ghost" onClick={() => void dynamic.flushPending()} title="Salvar alterações agora" aria-label="Salvar alterações agora">
            <Save className="h-4 w-4" />
          </Button>
          {!isWide ? (
            <Button size="sm" variant="ghost" onClick={() => setConversationHistoryOpen(true)} aria-label="Abrir histórico da conversa">
              <History className="h-4 w-4" aria-hidden="true" />
              <span className="hidden lg:inline">Histórico</span>
            </Button>
          ) : null}
          <Button size="icon-sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => void handleExport('compartilhavel')} title="Exportar prontuário compartilhável" aria-label="Exportar prontuário compartilhável">
            <FileText className="h-4 w-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => void handleExport('restrito')} title="Exportar registro restrito separadamente" aria-label="Exportar registro restrito separadamente">
            <FileLock2 className="h-4 w-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" className="hidden md:inline-flex" onClick={() => setShortcutsOpen(true)} title="Atalhos de teclado (?)" aria-label="Atalhos de teclado">
            <Keyboard className="h-4 w-4" />
          </Button>
        </div>

        {isWaiting ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setStartConflict(null)
              setStartDialogOpen(true)
            }}
            aria-label="Iniciar consulta"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Iniciar consulta</span>
          </Button>
        ) : isInProgress ? (
          <Button
            size="sm"
            variant="danger"
            onClick={() => void handleOpenFinalization()}
            disabled={working != null || recordingState === 'processing'}
            title={recordingState === 'processing' ? 'Aguarde o processamento do áudio' : 'Preparar evolução e finalizar atendimento'}
            aria-label="Finalizar atendimento"
          >
            <CircleStop className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Finalizar atendimento</span>
            <span className="sm:hidden">Finalizar</span>
          </Button>
        ) : isFinished ? (
          <Badge tone="ok" className="h-8 px-2.5 text-xs">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Finalizada
          </Badge>
        ) : null}
      </header>

      {runtime.template.newVersionAvailable && runtime.canChangeForm ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-state-info-line bg-state-info-soft px-3 py-1.5">
          <p className="text-xs text-state-info">
            Nova versão {runtime.template.latestVersion} do formulário disponível. Esta consulta segue na versão {runtime.template.version} até você trocar.
          </p>
          <Button size="xs" onClick={() => void handlePreviewLatestVersion()} disabled={versionBusy}>
            {versionBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
            Avaliar nova versão
          </Button>
        </div>
      ) : null}

      {isWaiting ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-state-warn-line bg-state-warn-soft px-3 py-1.5 text-xs text-state-warn">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          A consulta pode ser preparada agora. Inicie o atendimento para gravar, gerar evolução ou finalizar.
        </div>
      ) : null}

      {isFinished ? (
        <div className="flex shrink-0 flex-col gap-2 border-b border-state-restricted-line bg-state-restricted-soft px-3 py-2 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-xs text-state-restricted">
            <span className="font-semibold">Consulta finalizada: alterações viram adendos.</span> Informe o motivo antes de editar qualquer campo.
          </p>
          <input
            value={adendumReason}
            onChange={(event) => setAdendumReason(event.target.value)}
            maxLength={2000}
            placeholder="Motivo do adendo"
            className="form-input h-8 w-full py-1 text-xs sm:w-80"
            aria-label="Motivo do adendo"
          />
        </div>
      ) : null}

      {lastError || dynamic.saveError ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-state-danger-line bg-state-danger-soft px-3 py-1.5" role="alert">
          <p className="text-xs text-state-danger">{dynamic.saveError || lastError}</p>
          {dynamic.saveError ? <Button size="xs" onClick={() => void dynamic.retryPending()}>Tentar salvar</Button> : null}
        </div>
      ) : null}

      {!isWide && recordingBar ? <div className="shrink-0 border-b border-line">{recordingBar}</div> : null}

      {!isMedium ? (
        <div className="flex shrink-0 gap-1 border-b border-line bg-surface p-1" role="tablist" aria-label="Área da consulta">
          {([
            { id: 'formulario', label: 'Formulário' },
            { id: 'painel', label: 'Painel clínico' },
          ] as const).map((view) => (
            <button
              key={view.id}
              type="button"
              role="tab"
              aria-selected={mobileView === view.id}
              onClick={() => setMobileView(view.id)}
              className={cn(
                'inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-control text-xs font-medium',
                mobileView === view.id ? 'bg-surface-sunken text-ink' : 'text-ink-muted'
              )}
            >
              {view.label}
              {view.id === 'painel' && reviewQueue.length ? <CountBadge value={reviewQueue.length} tone="info" aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {isWide ? transcriptPanel('w-[300px] shrink-0 border-r border-line 2xl:w-[340px]') : null}
        {isMedium || mobileView === 'formulario' ? formPanel : null}
        {isMedium || mobileView === 'painel' ? sidePanel : null}
      </div>
    </div>
  )
}
