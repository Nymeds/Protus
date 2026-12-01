'use client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@/services/api'
import { Pencil, Trash2, CalendarClock, FileText, Loader2, AlertTriangle, Pill, Activity } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { format, calcAge } from '../shared/utils'
import { useFeedback } from '@/components/ui/FeedbackProvider'
import { EmptyState, LoadingState } from '@/components/ui/AsyncState'
import { PageHeader } from '@/components/ui/PageHeader'
import { formatCpf, formatPhone } from '@/lib/masks'

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  scheduled: { label: 'Agendada', cls: 'bg-blue-50 text-blue-600' },
  em_espera: { label: 'Agendada', cls: 'bg-blue-50 text-blue-600' },
  active: { label: 'Em consulta', cls: 'bg-amber-50 text-amber-600' },
  em_consulta: { label: 'Em consulta', cls: 'bg-amber-50 text-amber-600' },
  finalizado: { label: 'Finalizada', cls: 'bg-green-50 text-green-600' },
  completed: { label: 'Concluída', cls: 'bg-green-50 text-green-600' },
  cancelado: { label: 'Cancelada', cls: 'bg-slate-100 text-slate-600' },
  faltou: { label: 'Faltou', cls: 'bg-red-50 text-red-700' },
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

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 lg:px-8 lg:py-8">
      <PageHeader
        backHref="/patients"
        backLabel="Voltar para pacientes"
        title={patient.name}
        description={[calcAge(patient.birthDate), patient.sex, patient.socialName ? `Nome social: ${patient.socialName}` : null].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            <Link href={`/patients/${patientId}/edit`} className="btn-secondary">
              <Pencil className="w-4 h-4" /> Editar
            </Link>
            <button
              onClick={() => void handleDelete()}
              className="btn-secondary text-red-600 border-red-100 hover:bg-red-50"
              aria-label="Excluir paciente"
              title="Excluir paciente"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <Link href="/agendas" className="btn-primary">
              <CalendarClock className="w-4 h-4" /> Agendar consulta
            </Link>
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="order-2 min-w-0 space-y-5 xl:order-1">
          {!summary.isPending && !summary.data ? (
            <section className="flex flex-col gap-3 rounded-lg border border-dashed border-slate-300 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-950">Resumo do histórico</h2>
                <p className="mt-0.5 text-sm text-slate-500">Gere um resumo com problemas ativos, medicações e pontos de atenção a partir dos atendimentos anteriores.</p>
              </div>
              <button onClick={() => summary.mutate()} className="btn-secondary shrink-0">
                <FileText className="w-4 h-4" /> Gerar resumo
              </button>
            </section>
          ) : (
            <section className="rounded-lg border border-primary-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-3">
                <h2 className="text-base font-semibold text-slate-950">Resumo do histórico</h2>
                {summary.data?.consultationCount != null && (
                  <span className="text-xs text-slate-400">· {summary.data.consultationCount} atendimento(s)</span>
                )}
              </div>

              {summary.isPending ? (
                <div className="flex items-center gap-2 text-slate-400 text-sm py-4">
                  <Loader2 className="w-4 h-4 animate-spin" /> A IA está analisando o histórico...
                </div>
              ) : !summary.data?.summary ? (
                <p className="text-sm text-slate-400">{summary.data?.message || 'Sem dados para resumir.'}</p>
              ) : (
                <div className="space-y-4">
                  <p className="text-base text-slate-700 leading-relaxed">{summary.data.summary.overview}</p>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {summary.data.summary.activeProblems?.length > 0 && (
                      <div className="bg-amber-50 rounded-lg p-3">
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <Activity className="w-3.5 h-3.5 text-amber-600" />
                          <p className="text-sm font-semibold text-amber-700">Problemas ativos</p>
                        </div>
                        <ul className="text-sm text-slate-700 space-y-0.5 list-disc list-inside">
                          {summary.data.summary.activeProblems.map((p, i) => <li key={i}>{p}</li>)}
                        </ul>
                      </div>
                    )}
                    {summary.data.summary.medications?.length > 0 && (
                      <div className="bg-blue-50 rounded-lg p-3">
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <Pill className="w-3.5 h-3.5 text-blue-600" />
                          <p className="text-sm font-semibold text-blue-700">Medicações</p>
                        </div>
                        <ul className="text-sm text-slate-700 space-y-0.5 list-disc list-inside">
                          {summary.data.summary.medications.map((m, i) => <li key={i}>{m}</li>)}
                        </ul>
                      </div>
                    )}
                    {summary.data.summary.allergies?.length > 0 && (
                      <div className="bg-red-50 rounded-lg p-3">
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                          <p className="text-sm font-semibold text-red-700">Alergias</p>
                        </div>
                        <ul className="text-sm text-slate-700 space-y-0.5 list-disc list-inside">
                          {summary.data.summary.allergies.map((a, i) => <li key={i}>{a}</li>)}
                        </ul>
                      </div>
                    )}
                  </div>

                  {summary.data.summary.recommendations && (
                    <div className="bg-slate-50 rounded-lg p-3">
                      <p className="text-sm font-semibold text-slate-600 mb-1">Pontos de atenção para hoje</p>
                      <p className="text-sm text-slate-700 leading-relaxed">{summary.data.summary.recommendations}</p>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
          <div className="card">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-950">Histórico de consultas</h2>
              <span className="text-sm text-slate-500">{patient.consultations?.length || 0} consulta(s)</span>
            </div>
            {!patient.consultations?.length ? (
              <EmptyState
                title="Nenhuma consulta registrada"
                description="Marque um horário na agenda para iniciar o primeiro atendimento deste paciente."
                action={<Link href="/agendas" className="btn-primary"><CalendarClock className="w-4 h-4" /> Agendar consulta</Link>}
              />
            ) : (
              <div className="divide-y divide-slate-50">
                {patient.consultations.map((c) => {
                  const badge = STATUS_BADGE[c.status] || STATUS_BADGE.em_espera
                  const isScheduled = c.status === 'scheduled' || c.status === 'em_espera'
                  return (
                    <Link
                      key={c.id}
                      href={`/consultations/${c.id}`}
                      className="flex items-center justify-between px-5 py-4 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        {isScheduled && (
                          <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center flex-shrink-0">
                            <CalendarClock className="w-4 h-4 text-blue-500" />
                          </div>
                        )}
                        <div>
                          <p className="text-base font-medium text-slate-900">
                            {c.chiefComplaint || (isScheduled ? 'Consulta agendada' : 'Consulta sem queixa registrada')}
                          </p>
                          <p className="text-sm text-slate-500">
                            {isScheduled && c.scheduledAt
                              ? `Agendada para ${new Date(c.scheduledAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                              : format(c.createdAt)}
                          </p>
                        </div>
                      </div>
                      <span className={`text-sm px-2.5 py-1 rounded-full ${badge.cls}`}>{badge.label}</span>
                    </Link>
                  )
                })}
              </div>
            )}
          </div>
        </div>
        <aside className="order-1 space-y-4 xl:order-2">
          {(patient.allergies || patient.chronicDiseases) && (
            <section className="grid grid-cols-1 gap-3">
              {patient.allergies && (
                <div className="rounded-lg border border-red-100 border-l-4 border-l-red-400 bg-red-50/60 p-4">
                  <p className="form-label flex items-center gap-1.5 text-red-700"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Alergias</p>
                  <p className="text-base text-slate-900">{patient.allergies}</p>
                </div>
              )}
              {patient.chronicDiseases && (
                <div className="rounded-lg border border-amber-100 border-l-4 border-l-amber-400 bg-amber-50/60 p-4">
                  <p className="form-label text-amber-700">Doenças crônicas</p>
                  <p className="text-base text-slate-900">{patient.chronicDiseases}</p>
                </div>
              )}
            </section>
          )}
          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label="Dados cadastrais">
            <h2 className="border-b border-slate-200 px-4 py-3 text-base font-semibold text-slate-950">Dados cadastrais</h2>
            {(() => {
              const fields = [
                { label: 'Nascimento', value: patient.birthDate ? new Date(`${patient.birthDate.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : null },
                { label: 'Telefone', value: formatPhone(patient.phone || patient.whatsapp) },
                { label: 'CPF', value: formatCpf(patient.cpf) },
                { label: 'Tipo sanguíneo', value: patient.bloodType },
                { label: 'E-mail', value: patient.email },
                { label: 'Cidade', value: [patient.city, patient.state].filter(Boolean).join(' / ') },
                { label: 'Contato de emergência', value: [patient.emergencyContact, formatPhone(patient.emergencyPhone)].filter(Boolean).join(' · ') },
                { label: 'Observações', value: patient.notes },
              ]
              const filled = fields.filter((field) => field.value)
              const missing = fields.filter((field) => !field.value)
              return (
                <>
                  {filled.length ? (
                    <dl className="divide-y divide-slate-100">
                      {filled.map(({ label, value }) => (
                        <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                          <dt className="shrink-0 text-sm text-slate-500">{label}</dt>
                          <dd className="min-w-0 break-words text-right text-[15px] text-slate-900">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  {missing.length ? (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-sm text-slate-500">
                      Sem registro: {missing.map((field) => field.label.toLowerCase()).join(', ')}.{' '}
                      <Link href={`/patients/${patientId}/edit`} className="font-medium text-primary-700 hover:text-primary-800">Completar</Link>
                    </div>
                  ) : null}
                </>
              )
            })()}
          </section>
        </aside>
      </div>
    </div>
  )
}
