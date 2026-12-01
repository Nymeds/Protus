'use client'

import { useEffect, useRef, useState } from 'react'
import { api } from '@/services/api'

export type ConsultationEventType =
  | 'bloco.recebido'
  | 'bloco.transcrito'
  | 'bloco.falhou'
  | 'segmentos.novos'
  | 'interpretacao.iniciada'
  | 'interpretacao.concluida'
  | 'interpretacao.falhou'

export const CONSULTATION_EVENT_TYPES: ConsultationEventType[] = [
  'bloco.recebido',
  'bloco.transcrito',
  'bloco.falhou',
  'segmentos.novos',
  'interpretacao.iniciada',
  'interpretacao.concluida',
  'interpretacao.falhou',
]

export interface ConsultationEventMessage {
  type: ConsultationEventType
  data: Record<string, string | number | boolean | null>
  at?: string
}

/** conectado: avisos chegando; reconectando: caiu e o navegador tenta de novo. */
export type ConsultationEventsStatus = 'desligado' | 'conectando' | 'conectado' | 'reconectando'

/**
 * Avisos ao vivo da consulta (Server-Sent Events). O aviso só diz o que mudou; quem
 * recebe busca o estado pelas rotas normais. Ao reconectar, `onReconnect` permite
 * buscar tudo de novo, já que avisos podem ter sido perdidos no intervalo.
 */
export function useConsultationEvents(
  consultationId: string,
  options: {
    enabled: boolean
    onEvent: (event: ConsultationEventMessage) => void
    onReconnect?: () => void
  }
) {
  const [status, setStatus] = useState<ConsultationEventsStatus>('desligado')
  const onEventRef = useRef(options.onEvent)
  const onReconnectRef = useRef(options.onReconnect)

  useEffect(() => {
    onEventRef.current = options.onEvent
    onReconnectRef.current = options.onReconnect
  }, [options.onEvent, options.onReconnect])

  useEffect(() => {
    if (!options.enabled || typeof EventSource === 'undefined') {
      setStatus('desligado')
      return
    }
    const source = new EventSource(api.consultations.eventsUrl(consultationId), { withCredentials: true })
    let everConnected = false
    setStatus('conectando')

    const handleReady = () => {
      if (everConnected) onReconnectRef.current?.()
      everConnected = true
      setStatus('conectado')
    }
    const handleError = () => setStatus(everConnected ? 'reconectando' : 'conectando')
    const handleMessage = (message: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(message.data) as Partial<ConsultationEventMessage>
        if (!parsed.type) return
        onEventRef.current({ type: parsed.type, data: parsed.data || {}, at: parsed.at })
      } catch {
        // Aviso malformado é ignorado; o próximo estado completo corrige a tela.
      }
    }

    source.addEventListener('pronto', handleReady)
    source.addEventListener('error', handleError)
    CONSULTATION_EVENT_TYPES.forEach((type) => source.addEventListener(type, handleMessage as EventListener))
    return () => {
      source.close()
      setStatus('desligado')
    }
  }, [consultationId, options.enabled])

  return status
}
