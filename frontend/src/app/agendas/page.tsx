'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { AppLayout } from '@/components/layout/AppLayout'
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/AsyncState'
import { api } from '@/services/api'

/**
 * Atalho da navegação "Agenda": abre direto o calendário da primeira agenda
 * ativa. O seletor dentro do calendário permite trocar de agenda.
 */
export default function AgendasIndexPage() {
  const router = useRouter()
  const agendasQuery = useQuery({
    queryKey: ['schedule-agendas'],
    queryFn: () => api.schedule.agendas(),
  })

  const agendas = agendasQuery.data?.agendas
  const target = agendas?.find((agenda) => agenda.status === 'ativa') || agendas?.[0]

  useEffect(() => {
    if (target) router.replace(`/agendas/${target.id}`)
  }, [router, target])

  return (
    <AppLayout>
      <div className="mx-auto w-full max-w-3xl p-4 lg:p-6">
        <div className="card">
          {agendasQuery.isError ? (
            <ErrorState message={agendasQuery.error.message} onRetry={() => void agendasQuery.refetch()} />
          ) : agendas && !agendas.length ? (
            <EmptyState
              title="Nenhuma agenda cadastrada"
              description="Crie uma agenda com seus dias e horários de atendimento para começar a marcar consultas."
              action={<Link href="/settings" className="btn-primary">Criar agenda</Link>}
            />
          ) : (
            <LoadingState label="Abrindo sua agenda..." />
          )}
        </div>
      </div>
    </AppLayout>
  )
}
