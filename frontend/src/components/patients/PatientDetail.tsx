'use client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/services/api'
import { Pencil, Trash2, CalendarClock, Loader2, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { format, calcAge, cn } from '../shared/utils'
import { useFeedback } from '@/components/ui/FeedbackProvider'
import { EmptyState, LoadingState } from '@/components/ui/AsyncState'
import { PageHeader } from '@/components/ui/PageHeader'
import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { avatarInitials } from '@/components/ui/Avatar'
import { formatCpf, formatPhone } from '@/lib/masks'

const STATUS_BADGE: Record<string, { label: string; tone: BadgeTone }> = {
  scheduled: { label: 'Agendada', tone: 'accent' },
  em_espera: { label: 'Agendada', tone: 'accent' },
  active: { label: 'Em consulta', tone: 'warn' },
  em_consulta: { label: 'Em consulta', tone: 'warn' },
  finalizado: { label: 'Finalizada', tone: 'ok' },
  completed: { label: 'Concluída', tone: 'ok' },
  cancelado: { label: 'Cancelada', tone: 'neutral' },
  faltou: { label: 'Faltou', tone: 'danger' },
}

const isScheduledStatus = (status: string) => status === 'scheduled' || status === 'em_espera'
const FINISHED = new Set(['finalizado', 'completed'])

function shortDate(value: string) {
  const date = new Date(value)
  return {
    day: date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
    time: date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  }
}

function relativeDay(value: string) {
  const date = new Date(value)
  const today = new Date()
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((startOf(date) - startOf(today)) / 86_400_000)
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  if (diff === 0) return `Hoje, ${time}`
  if (diff === 1) return `Amanhã, ${time}`
  return `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${time}`
}

export function PatientDetail({ patientId }: { patientId: string }) {
  const router = useRouter()
  const qc = useQueryClient()
  const { confirm, notify } = useFeedback()

  const { data: patient, isLoading } = useQuery({
    queryKey: ['patients', patientId],
    queryFn: () => api.patients.get(patientId),
  })


  const deletePatient = useMutation({
    mutationFn: () => api.patients.delete(patientId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patients'] })
      qc.invalidateQueries({ queryKey: ['patients-page'] })
      notify('success', 'Paciente excluído')
      router.push('/patients')
    },
    onError: (error) => notify('error', 'Não foi possível excluir o paciente', error.message),
  })

  // Resumo do paciente gerado pela IA com base em todos os atendimentos
  const summary = useMutation({
    mutationFn: () => api.patients.summary(patientId),
  })

  const handleDelete = async () => {
    const accepted = await confirm({
      title: 'Excluir paciente?',
      description: 'O paciente e todas as consultas vinculadas serão removidos. Esta ação não pode ser desfeita.',
      confirmLabel: 'Excluir paciente',
      danger: true,
    })
    if (accepted) deletePatient.mutate()
  }

  if (isLoading) return <LoadingState label="Carregando paciente..." />
  if (!patient) {
    return (
      <div className="mx-auto w-full max-w-3xl p-4 lg:p-6">
        <div className="card">
          <EmptyState title="Paciente não encontrado" description="O cadastro pode ter sido excluído." action={<Link href="/patients" className="btn-secondary">Voltar para pacientes</Link>} />
        </div>
      </div>
    )
  }

  const consultations = patient.consultations || []
  const now = Date.now()
  const upcoming = consultations
    .filter((c) => isScheduledStatus(c.status) && c.scheduledAt && new Date(c.scheduledAt).getTime() >= now - 60 * 60 * 1000)
    .sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime())[0]
  const finishedCount = consultations.filter((c) => FINISHED.has(c.status)).length
  const phone = formatPhone(patient.phone || patient.whatsapp)

  const facts = [
    { label: 'Próxima consulta', value: upcoming?.scheduledAt ? relativeDay(upcoming.scheduledAt) : null, empty: 'Sem agendamento' },
    { label: 'Consultas realizadas', value: String(finishedCount), empty: '0' },
    { label: 'Alergias', value: patient.allergies, empty: 'Nenhuma registrada', tone: 'text-state-danger' },
    { label: 'Doenças crônicas', value: patient.chronicDiseases, empty: 'Nenhuma registrada', tone: 'text-state-warn' },
  ]

  const fields = [
    { label: 'Nascimento', value: patient.birthDate ? new Date(`${patient.birthDate.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : null },
    { label: 'Telefone', value: phone },
    { label: 'CPF', value: formatCpf(patient.cpf) },
    { label: 'Tipo sanguíneo', value: patient.bloodType },
    { label: 'E-mail', value: patient.email },
    { label: 'Cidade', value: [patient.city, patient.state].filter(Boolean).join(' / ') },
    { label: 'Contato de emergência', value: [patient.emergencyContact, formatPhone(patient.emergencyPhone)].filter(Boolean).join(' · ') },
  ]
  const missingCount = fields.filter((field) => !field.value).length

  return (
    <div className="mx-auto w-full max-w-[1328px] px-4 py-6 lg:px-8 lg:py-8">
      <PageHeader
        backHref="/patients"
        backLabel="Voltar para pacientes"
        eyebrow="Pacientes"
        leading={
          <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-full bg-sidebar-raised text-lg font-semibold text-white sm:flex" aria-hidden="true">
            {avatarInitials(patient.name)}
          </span>
        }
        title={patient.name}
        description={[calcAge(patient.birthDate), patient.sex, phone, patient.socialName ? `Nome social: ${patient.socialName}` : null].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <Link href={`/patients/${patientId}/edit`} className="btn-secondary">
              <Pencil className="h-4 w-4" /> Editar
            </Link>
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="btn-secondary px-3"
              aria-label="Excluir paciente"
              title="Excluir paciente"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <Link href="/agendas" className="btn-primary">
              <CalendarClock className="h-4 w-4" /> Agendar consulta
            </Link>
          </>
        }
      />

      <div className="space-y-8">
        <dl className="grid grid-cols-2 overflow-hidden rounded-2xl bg-surface lg:grid-cols-4">
          {facts.map((fact, index) => (
            <div
              key={fact.label}
              className={cn(
                'min-w-0 px-5 py-4',
                index % 2 === 1 && 'border-l border-line',
                index >= 2 && 'border-t border-line lg:border-t-0',
                index === 2 && 'lg:border-l'
              )}
            >
              <dt className="text-[13px] text-ink-muted">{fact.label}</dt>
              <dd className={cn('mt-1 truncate text-[17px] font-semibold', fact.value ? fact.tone || 'text-ink' : 'text-ink-muted')} title={fact.value || undefined}>
                {fact.value || fact.empty}
              </dd>
            </div>
          ))}
        </dl>

        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="min-w-0 space-y-8">
            <section aria-labelledby="resumo-historico-titulo">
              <h2 id="resumo-historico-titulo" className="section-label">Resumo do histórico</h2>
              <div className="flex gap-4 rounded-2xl bg-surface p-5 sm:p-6">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-100 text-primary-600" aria-hidden="true">
                  <Sparkles className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  {summary.isPending ? (
                    <div className="flex items-center gap-2 py-2 text-[15px] text-ink-muted">
                      <Loader2 className="h-4 w-4 animate-spin" /> A IA está analisando o histórico...
                    </div>
                  ) : !summary.data ? (
                    <>
                      <p className="font-serif text-lg font-semibold text-ink">Ainda sem resumo</p>
                      <p className="mt-1 text-[15px] leading-relaxed text-ink-secondary">
                        Gere um resumo com problemas ativos, medicações e pontos de atenção a partir dos atendimentos anteriores.
                      </p>
                      <button type="button" onClick={() => summary.mutate()} className="btn-secondary mt-4">
                        Gerar resumo
                      </button>
                    </>
                  ) : !summary.data.summary ? (
                    <p className="py-2 text-[15px] text-ink-muted">{summary.data.message || 'Sem dados para resumir.'}</p>
                  ) : (
                    <>
                      <p className="text-[15px] leading-relaxed text-ink-secondary">{summary.data.summary.overview}</p>
                      {[
                        { label: 'Problemas ativos', items: summary.data.summary.activeProblems },
                        { label: 'Medicações', items: summary.data.summary.medications },
                        { label: 'Alergias', items: summary.data.summary.allergies },
                      ].some((group) => group.items?.length) ? (
                        <dl className="mt-4 grid gap-4 border-t border-line pt-4 md:grid-cols-3">
                          {[
                            { label: 'Problemas ativos', items: summary.data.summary.activeProblems },
                            { label: 'Medicações', items: summary.data.summary.medications },
                            { label: 'Alergias', items: summary.data.summary.allergies },
                          ].filter((group) => group.items?.length).map((group) => (
                            <div key={group.label}>
                              <dt className="text-[13px] font-semibold text-ink-muted">{group.label}</dt>
                              <dd>
                                <ul className="mt-1 space-y-0.5 text-sm text-ink">
                                  {group.items.map((item, i) => <li key={i}>{item}</li>)}
                                </ul>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                      {summary.data.summary.recommendations ? (
                        <div className="mt-4 rounded-xl bg-surface-tint p-4">
                          <p className="text-[13px] font-semibold text-ink-muted">Pontos de atenção para hoje</p>
                          <p className="mt-1 text-sm leading-relaxed text-ink">{summary.data.summary.recommendations}</p>
                        </div>
                      ) : null}
                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        {summary.data.consultationCount != null ? (
                          <Badge>Gerado de {summary.data.consultationCount} consulta{summary.data.consultationCount === 1 ? '' : 's'}</Badge>
                        ) : null}
                        <button type="button" onClick={() => summary.mutate()} className="text-sm font-semibold text-primary-600 hover:text-primary-700">
                          Atualizar resumo
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>

            <section aria-labelledby="historico-consultas-titulo">
              <h2 id="historico-consultas-titulo" className="section-label">
                Histórico de consultas{consultations.length ? ` · ${consultations.length}` : ''}
              </h2>
              <div className="rounded-2xl bg-surface p-3 sm:p-5">
                {!consultations.length ? (
                  <EmptyState
                    title="Nenhuma consulta registrada"
                    description="Marque um horário na agenda para iniciar o primeiro atendimento deste paciente."
                    action={<Link href="/agendas" className="btn-primary"><CalendarClock className="h-4 w-4" /> Agendar consulta</Link>}
                  />
                ) : (
                  <ol className="space-y-3">
                    {consultations.map((c, index) => {
                      const badge = STATUS_BADGE[c.status] || STATUS_BADGE.em_espera
                      const scheduled = isScheduledStatus(c.status)
                      const when = shortDate(c.scheduledAt || c.createdAt)
                      const last = index === consultations.length - 1
                      return (
                        <li key={c.id} className="flex gap-3 sm:gap-4">
                          <div className="w-12 shrink-0 pt-3 text-right sm:w-14">
                            <p className="text-sm font-semibold text-ink">{when.day}</p>
                            <p className="text-xs text-ink-muted">{when.time}</p>
                          </div>
                          <div className="relative flex w-4 shrink-0 justify-center pt-4" aria-hidden="true">
                            <span className={cn('relative z-10 h-3 w-3 rounded-full ring-4 ring-surface', scheduled ? 'bg-primary-600' : 'bg-line-strong')} />
                            {!last ? <span className="absolute bottom-[-0.75rem] top-6 w-px bg-line" /> : null}
                          </div>
                          <Link
                            href={`/consultations/${c.id}`}
                            className={cn(
                              'flex min-w-0 flex-1 items-start justify-between gap-3 rounded-xl px-4 py-3 transition-colors',
                              scheduled ? 'bg-primary-50 hover:bg-primary-100' : 'bg-surface-subtle hover:bg-surface-sunken'
                            )}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[15px] font-semibold text-ink">
                                {c.chiefComplaint || (scheduled ? 'Consulta agendada' : 'Consulta sem queixa registrada')}
                              </p>
                              <p className="mt-0.5 truncate text-sm text-ink-muted">
                                {[c.schedule?.title, scheduled ? null : format(c.createdAt)].filter(Boolean).join(' · ') || 'Abrir atendimento'}
                              </p>
                            </div>
                            <Badge tone={badge.tone} className={scheduled ? 'bg-surface' : undefined}>{badge.label}</Badge>
                          </Link>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </div>
            </section>
          </div>

          <aside className="space-y-8">
            <section aria-labelledby="dados-cadastrais-titulo">
              <h2 id="dados-cadastrais-titulo" className="section-label">Dados cadastrais</h2>
              <div className="overflow-hidden rounded-2xl bg-surface">
                <dl className="divide-y divide-line">
                  {fields.map(({ label, value }) => (
                    <div key={label} className="flex items-baseline justify-between gap-4 px-5 py-3">
                      <dt className="shrink-0 text-sm text-ink-muted">{label}</dt>
                      <dd className={cn('min-w-0 break-words text-right text-sm', value ? 'font-semibold text-ink' : 'text-ink-muted')}>
                        {value || 'Não informado'}
                      </dd>
                    </div>
                  ))}
                </dl>
                {missingCount ? (
                  <Link
                    href={`/patients/${patientId}/edit`}
                    className="block border-t border-line px-5 py-3 text-sm font-semibold text-primary-600 hover:bg-surface-subtle hover:text-primary-700"
                  >
                    Completar cadastro
                  </Link>
                ) : null}
              </div>
            </section>

            {patient.notes ? (
              <section aria-labelledby="observacoes-titulo">
                <h2 id="observacoes-titulo" className="section-label">Observações</h2>
                <p className="whitespace-pre-line rounded-2xl bg-surface px-5 py-4 text-sm leading-relaxed text-ink-secondary">{patient.notes}</p>
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </div>
  )
}
