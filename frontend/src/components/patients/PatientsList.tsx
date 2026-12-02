'use client'

import { useDeferredValue, useEffect, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Avatar } from '@/components/ui/Avatar'
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { api } from '@/services/api'
import { calcAge, cn, format } from '../shared/utils'
import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/AsyncState'
import { formatCpf, formatPhone } from '@/lib/masks'

const PAGE_SIZE = 25

export function PatientsList() {
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search.trim())
  const [filter, setFilter] = useState<'all' | 'risk' | 'incomplete'>('all')
  const [sort, setSort] = useState<'name_asc' | 'name_desc' | 'recent'>('name_asc')
  const [page, setPage] = useState(0)

  useEffect(() => setPage(0), [deferredSearch, filter, sort])

  const patientsQuery = useQuery({
    queryKey: ['patients-page', deferredSearch, filter, sort, page],
    queryFn: () => api.patients.page({
      query: deferredSearch || undefined,
      filter,
      sort,
      cursor: page ? String(page * PAGE_SIZE) : undefined,
      limit: PAGE_SIZE,
    }),
    placeholderData: (previous) => previous,
  })

  const response = patientsQuery.data
  const patients = response?.items || []
  const totalPages = Math.max(1, Math.ceil((response?.total || 0) / PAGE_SIZE))

  const FILTERS: Array<{ value: typeof filter; label: string }> = [
    { value: 'all', label: 'Todos' },
    { value: 'risk', label: 'Com alertas' },
    { value: 'incomplete', label: 'Cadastro incompleto' },
  ]
  const total = response?.total || 0

  return (
    <div className="mx-auto w-full max-w-[1328px] px-4 py-6 lg:px-8 lg:py-8">
      <PageHeader
        eyebrow="Cadastro"
        title="Pacientes"
        description={
          <>
            <strong className="font-semibold text-white">{total}</strong> paciente{total === 1 ? '' : 's'} cadastrado{total === 1 ? '' : 's'}
          </>
        }
        actions={
          <Link href="/patients/new" className="btn-primary justify-center">
            <Plus className="h-4 w-4" />
            Novo paciente
          </Link>
        }
      />

      <section className="overflow-hidden rounded-2xl bg-surface">
        <div className="flex flex-col gap-2.5 p-4 lg:flex-row lg:items-center lg:p-5">
          <label className="relative min-w-0 flex-1" htmlFor="patient-search">
            <span className="sr-only">Buscar paciente</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <input
              id="patient-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              maxLength={120}
              placeholder="Buscar por nome, CPF ou telefone"
              className="form-input h-11 pl-10"
              autoComplete="off"
            />
          </label>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="flex rounded-[10px] bg-surface-tint p-1" role="group" aria-label="Filtrar pacientes">
              {FILTERS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setFilter(option.value)}
                  aria-pressed={filter === option.value}
                  className={cn(
                    'flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                    filter === option.value ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(15_23_42/0.08)]' : 'text-ink-muted hover:text-ink'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <label>
              <span className="sr-only">Ordenar pacientes</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="form-input h-11 min-w-44">
                <option value="name_asc">Nome A-Z</option>
                <option value="name_desc">Nome Z-A</option>
                <option value="recent">Atualizados recentemente</option>
              </select>
            </label>
          </div>
        </div>

        {patientsQuery.isLoading ? (
          <LoadingState label="Carregando pacientes..." />
        ) : patientsQuery.isError ? (
          <ErrorState message={patientsQuery.error.message} onRetry={() => void patientsQuery.refetch()} />
        ) : !patients.length ? (
          <EmptyState
            title={deferredSearch ? 'Nenhum paciente encontrado' : 'Nenhum paciente cadastrado'}
            description={deferredSearch ? 'Revise os termos ou remova os filtros.' : 'Cadastre o primeiro paciente para iniciar o fluxo clínico.'}
            action={!deferredSearch ? <Link href="/patients/new" className="btn-primary"><Plus className="h-4 w-4" /> Cadastrar paciente</Link> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] table-fixed">
              <thead className="text-left text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                <tr className="h-11 border-t border-line">
                  <th className="w-[31%] px-5">Paciente</th>
                  <th className="w-[17%] px-5">Contato</th>
                  <th className="w-[22%] px-5">Alertas clínicos</th>
                  <th className="px-5">Última consulta</th>
                  <th className="w-24 px-5 text-right"><span className="sr-only">Ação</span></th>
                </tr>
              </thead>
              <tbody>
                {patients.map((patient) => {
                  const last = patient.consultations?.[0]
                  const hasRisk = Boolean(patient.allergies || patient.chronicDiseases)
                  return (
                    <tr key={patient.id} className="h-[72px] border-t border-line transition-colors hover:bg-surface-subtle">
                      <td className="px-5 py-2">
                        <Link href={`/patients/${patient.id}`} className="flex min-w-0 items-center gap-3">
                          <Avatar name={patient.name} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-[15px] font-semibold text-ink">{patient.name}</p>
                              {patient.quickCreated ? <Badge tone="warn">Completar cadastro</Badge> : null}
                            </div>
                            <p className="truncate text-sm text-ink-muted">{calcAge(patient.birthDate)}{patient.sex ? ` · ${patient.sex}` : ''}{patient.cpf ? ` · CPF ${formatCpf(patient.cpf)}` : ''}</p>
                          </div>
                        </Link>
                      </td>
                      <td className="truncate px-5 py-2 text-[15px] text-ink-secondary">{formatPhone(patient.phone) || patient.email || <span className="text-ink-muted">Não informado</span>}</td>
                      <td className="px-5 py-2">
                        {hasRisk ? (
                          <div className="flex min-w-0 flex-col items-start gap-1">
                            {patient.allergies ? <Badge tone="danger" className="max-w-full" title={patient.allergies}><span className="truncate">Alergia: {patient.allergies}</span></Badge> : null}
                            {patient.chronicDiseases ? <Badge tone="warn" className="max-w-full" title={patient.chronicDiseases}><span className="truncate">{patient.chronicDiseases}</span></Badge> : null}
                          </div>
                        ) : (
                          <Badge>Nenhum registrado</Badge>
                        )}
                      </td>
                      <td className="px-5 py-2">
                        <p className="truncate text-[15px] font-medium text-ink">{last?.chiefComplaint || (!last ? 'Sem consultas' : last.status === 'em_espera' || last.status === 'scheduled' ? 'Consulta agendada' : 'Consulta sem queixa')}</p>
                        {last ? <p className="text-sm text-ink-muted">{format(last.scheduledAt || last.createdAt)}</p> : null}
                      </td>
                      <td className="px-5 py-2 text-right">
                        <Link href={`/patients/${patient.id}`} className="btn-secondary h-9 px-3.5" aria-label={`Abrir prontuário de ${patient.name}`}>
                          Abrir
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {total ? (
          <footer className="flex items-center justify-between border-t border-line px-5 py-3">
            <p className="text-sm text-ink-muted">
              Mostrando {page * PAGE_SIZE + 1}–{page * PAGE_SIZE + patients.length} de {total}
              {totalPages > 1 ? ` · página ${page + 1} de ${totalPages}` : ''}
            </p>
            <div className="flex gap-1.5">
              <Button size="icon" className="h-9 w-9" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))} aria-label="Página anterior"><ChevronLeft className="h-4 w-4" /></Button>
              <Button size="icon" className="h-9 w-9" disabled={!response?.nextCursor} onClick={() => setPage((value) => value + 1)} aria-label="Próxima página"><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </footer>
        ) : null}
      </section>
    </div>
  )
}
