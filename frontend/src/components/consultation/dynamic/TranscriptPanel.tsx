'use client'

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { History, Mic } from 'lucide-react'
import type { DynamicConsultationRuntime, DynamicEvidence } from '@/types/forms'
import { cn } from '@/components/shared/utils'
import { Button } from '@/components/ui/Button'
import { Panel, PanelBody, PanelEmpty, PanelHeader } from '@/components/ui/Panel'
import {
  dynamicVoiceGroupKey,
  getDynamicAiVoiceReadiness,
  getDynamicTurnAiUsage,
  safeSpeakerDisplayName,
} from './dynamic-voice-readiness'
import { formatClock } from './review-model'

interface TranscriptEntry {
  key: string
  segmentId: string | null
  sequence: number | null
  speaker: string
  role: 'profissional' | 'paciente' | 'outro'
  /** Fala que não alimenta o prontuário (excluída, contexto ou recusa). */
  excluded: boolean
  startMs: number | null
  text: string
}

function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

function roleFromParticipant(role?: string | null): TranscriptEntry['role'] {
  if (role === 'profissional') return 'profissional'
  if (role === 'paciente') return 'paciente'
  return 'outro'
}

export function buildTranscriptEntries(runtime: DynamicConsultationRuntime): TranscriptEntry[] {
  const readiness = getDynamicAiVoiceReadiness(runtime.conversation.turns, runtime.participants)
  const voicesByLabel = new Map(
    readiness.voices.flatMap((voice) => (voice.diarizationLabel ? [[voice.diarizationLabel, voice] as const] : []))
  )
  const participantsById = new Map(runtime.participants.map((participant) => [participant.id, participant]))

  if (runtime.conversation.segments.length) {
    return [...runtime.conversation.segments]
      .sort((left, right) => left.sequence - right.sequence)
      .map((segment) => {
        const voice = segment.speakerLabel ? voicesByLabel.get(segment.speakerLabel) : undefined
        const participant = segment.participantId ? participantsById.get(segment.participantId) : undefined
        const role = roleFromParticipant(segment.participantRole || participant?.role || (voice?.role === 'profissional' || voice?.role === 'paciente' ? voice.role : null))
        return {
          key: segment.id,
          segmentId: segment.id,
          sequence: segment.sequence,
          speaker: voice?.displayName || safeSpeakerDisplayName(
            segment.speakerDisplayName,
            segment.speakerLabel || segment.participantId ? 'identificada' : 'nao_identificada'
          ),
          role,
          excluded: Boolean(segment.contextOnly) || segment.participantAuthorized === false,
          startMs: segment.startMs ?? null,
          text: segment.text,
        }
      })
  }

  if (runtime.conversation.turns.length) {
    const voicesByKey = new Map(readiness.voices.map((voice) => [voice.key, voice]))
    return runtime.conversation.turns.map((turn, index) => {
      const voice = voicesByKey.get(dynamicVoiceGroupKey(turn, index))
      const usage = voice ? getDynamicTurnAiUsage(turn, voice) : 'ignorado'
      return {
        key: `turno-${index}`,
        segmentId: null,
        sequence: null,
        speaker: voice?.displayName || safeSpeakerDisplayName(turn.speakerDisplayName),
        role: voice?.role === 'profissional' ? 'profissional' : voice?.role === 'paciente' ? 'paciente' : 'outro',
        excluded: usage === 'ignorado',
        startMs: turn.start != null ? Math.round(turn.start * 1000) : null,
        text: turn.text,
      }
    })
  }

  const transcript = runtime.conversation.transcript?.trim()
  if (!transcript) return []
  return transcript.split(/\n+/).filter(Boolean).map((line, index) => ({
    key: `linha-${index}`,
    segmentId: null,
    sequence: null,
    speaker: '',
    role: 'outro' as const,
    excluded: false,
    startMs: null,
    text: line,
  }))
}

function entryMatchesEvidence(entry: TranscriptEntry, evidence: DynamicEvidence) {
  if (entry.segmentId && entry.segmentId === evidence.segmentId) return true
  if (entry.sequence != null && evidence.sequence > 0 && entry.sequence === evidence.sequence && !entry.segmentId) return true
  const quote = normalize(evidence.quote).trim()
  return quote.length >= 6 && normalize(entry.text).includes(quote)
}

/** Destaca o trecho citado dentro da fala (sem alterar o texto). */
function highlightQuote(text: string, quotes: string[]): ReactNode {
  const normalizedText = normalize(text)
  const ranges: Array<[number, number]> = []
  for (const quote of quotes) {
    const needle = normalize(quote).trim()
    if (needle.length < 3) continue
    const start = normalizedText.indexOf(needle)
    if (start >= 0) ranges.push([start, start + needle.length])
  }
  if (!ranges.length) return text
  ranges.sort((left, right) => left[0] - right[0])
  const parts: ReactNode[] = []
  let cursor = 0
  ranges.forEach(([start, end], index) => {
    if (start < cursor) return
    if (start > cursor) parts.push(<Fragment key={`t-${index}`}>{text.slice(cursor, start)}</Fragment>)
    parts.push(
      <mark key={`m-${index}`} className="rounded-sm bg-state-warn-soft px-0.5 text-ink ring-1 ring-state-warn-line">
        {text.slice(start, end)}
      </mark>
    )
    cursor = end
  })
  if (cursor < text.length) parts.push(<Fragment key="fim">{text.slice(cursor)}</Fragment>)
  return parts
}

export function TranscriptPanel({
  runtime,
  liveText,
  recordingControl,
  highlightedEvidence,
  highlightLabel,
  onOpenHistory,
  className,
  variant,
}: {
  runtime: DynamicConsultationRuntime
  /** Texto ainda não consolidado (fala em curso). */
  liveText?: string
  recordingControl?: ReactNode
  /** Trechos de origem do campo/item selecionado na revisão. */
  highlightedEvidence: DynamicEvidence[]
  highlightLabel?: string | null
  onOpenHistory: () => void
  className?: string
  variant?: 'card'
}) {
  const entries = useMemo(() => buildTranscriptEntries(runtime), [runtime])
  const bodyRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)

  const highlighted = useMemo(() => {
    const matches = new Map<string, string[]>()
    for (const evidence of highlightedEvidence) {
      for (const entry of entries) {
        if (!entryMatchesEvidence(entry, evidence)) continue
        matches.set(entry.key, [...(matches.get(entry.key) || []), evidence.quote])
      }
    }
    return matches
  }, [entries, highlightedEvidence])

  const firstHighlightedKey = useMemo(
    () => entries.find((entry) => highlighted.has(entry.key))?.key ?? null,
    [entries, highlighted]
  )

  // Ao selecionar um campo, traz a fala de origem para a área visível.
  useEffect(() => {
    if (!firstHighlightedKey || !bodyRef.current) return
    const element = Array.from(bodyRef.current.querySelectorAll<HTMLElement>('[data-entry-key]'))
      .find((candidate) => candidate.dataset.entryKey === firstHighlightedKey)
    if (!element) return
    stickToBottomRef.current = false
    element.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [firstHighlightedKey])

  // Mantém a fala mais recente visível enquanto o usuário estiver no fim.
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body || !stickToBottomRef.current || firstHighlightedKey) return
    body.scrollTop = body.scrollHeight
  }, [entries.length, liveText, firstHighlightedKey])

  const live = liveText?.trim()

  return (
    <Panel variant={variant} aria-labelledby="painel-transcricao-titulo" className={className}>
      <PanelHeader
        title="Transcrição"
        titleId="painel-transcricao-titulo"
        meta={entries.length ? <span className="font-mono text-2xs tabular-nums text-ink-muted">{entries.length}</span> : null}
        actions={(
          <Button size="xs" variant="ghost" onClick={onOpenHistory} aria-label="Abrir histórico da conversa" title="Histórico e correções da transcrição">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            Histórico
          </Button>
        )}
      >
        {recordingControl}
        {highlightLabel ? (
          <p className="truncate border-t border-line bg-state-warn-soft/60 px-3 py-1.5 text-2xs text-state-warn" role="status">
            Origem de <span className="font-semibold">{highlightLabel}</span>
            {highlighted.size ? '' : ' · trecho não localizado na transcrição atual'}
          </p>
        ) : null}
      </PanelHeader>

      <PanelBody
        ref={bodyRef}
        className="py-2"
        onScroll={(event) => {
          const body = event.currentTarget
          stickToBottomRef.current = body.scrollHeight - body.scrollTop - body.clientHeight < 48
        }}
      >
        <div>
          {entries.length || live ? (
            <ol className="space-y-px" aria-label="Falas da consulta">
              {entries.map((entry, index) => {
                const previous = entries[index - 1]
                const sameSpeaker = previous && previous.speaker === entry.speaker
                const quotes = highlighted.get(entry.key)
                return (
                  <li
                    key={entry.key}
                    data-entry-key={entry.key}
                    className={cn(
                      'grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2 px-3 py-1',
                      quotes ? 'bg-state-warn-soft/70' : 'hover:bg-surface-subtle',
                      !sameSpeaker && index > 0 && 'mt-1.5'
                    )}
                  >
                    <span className="pt-0.5 text-right font-mono text-[10px] tabular-nums text-ink-muted">
                      {formatClock(entry.startMs) ?? (entry.sequence != null ? `#${entry.sequence}` : '')}
                    </span>
                    <div className="min-w-0">
                      {!sameSpeaker && entry.speaker ? (
                        <p className={cn(
                          'text-2xs font-semibold',
                          entry.role === 'profissional' ? 'text-primary-700' : entry.role === 'paciente' ? 'text-ink' : 'text-ink-secondary'
                        )}>
                          {entry.speaker}
                          {entry.excluded ? <span className="ml-1.5 font-normal text-ink-muted">· não usada no prontuário</span> : null}
                        </p>
                      ) : null}
                      <p className={cn('text-[13px] leading-5', entry.excluded ? 'text-ink-muted' : 'text-ink')}>
                        {quotes ? highlightQuote(entry.text, quotes) : entry.text}
                      </p>
                    </div>
                  </li>
                )
              })}
              {live ? (
                <li className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2 px-3 py-1" aria-live="polite">
                  <span className="pt-0.5 text-right font-mono text-[10px] text-ink-muted">agora</span>
                  <p className="text-[13px] italic leading-5 text-ink-secondary">{live}</p>
                </li>
              ) : null}
            </ol>
          ) : (
            <PanelEmpty
              icon={Mic}
              title="Nenhuma fala registrada"
              description="Com os consentimentos registrados, inicie a gravação. As falas aparecem aqui e alimentam o formulário."
            />
          )}
        </div>
      </PanelBody>
    </Panel>
  )
}
