'use client'

import { useEffect, useState, type HTMLAttributes } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Loader2, Save } from 'lucide-react'
import { PageHeader } from '@/components/ui/PageHeader'
import { api, apiFieldErrors } from '@/services/api'
import { Patient } from '@/types'
import { useFeedback } from '@/components/ui/FeedbackProvider'
import { Button } from '@/components/ui/Button'
import { maskCep, maskCpf, maskPhone, maskRg } from '@/lib/masks'
import {
  BLOOD_TYPES,
  BRAZILIAN_STATES,
  LIMITS,
  MARITAL_STATUS_OPTIONS,
  PATIENT_SEX_OPTIONS,
  patientFormSchema,
  todayIso,
  toPatientPayload,
  type PatientFormValues,
} from '@/lib/validation'

const schema = patientFormSchema
type FormData = PatientFormValues

type FieldOptions = {
  type?: string
  placeholder?: string
  maxLength?: number
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode']
  autoComplete?: string
  mask?: (value: string) => string
  min?: string
  max?: string
  hint?: string
}

function FormField({ label, name, register, error, options = {} }: {
  label: string
  name: keyof FormData
  register: ReturnType<typeof useForm<FormData>>['register']
  error?: string
  options?: FieldOptions
}) {
  const id = `patient-${name}`
  const registration = register(name)
  const describedBy = [error ? `${id}-error` : null, options.hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined
  return (
    <div>
      <label htmlFor={id} className="form-label">{label}</label>
      <input
        id={id}
        {...registration}
        onChange={(event) => {
          if (options.mask) event.target.value = options.mask(event.target.value)
          return registration.onChange(event)
        }}
        type={options.type || 'text'}
        placeholder={options.placeholder}
        maxLength={options.maxLength}
        inputMode={options.inputMode}
        autoComplete={options.autoComplete}
        min={options.min}
        max={options.max}
        className="form-input"
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
      />
      {options.hint && !error ? <p id={`${id}-hint`} className="mt-1 text-xs text-ink-muted">{options.hint}</p> : null}
      {error ? <p id={`${id}-error`} className="mt-1 text-xs text-state-danger" role="alert">{error}</p> : null}
    </div>
  )
}

function toFormValues(patient?: Patient): Partial<FormData> {
  if (!patient) return {}
  const text = (value?: string | null) => value ?? ''
  return {
    name: patient.name,
    socialName: text(patient.socialName),
    cpf: patient.cpf ? maskCpf(patient.cpf) : '',
    rg: text(patient.rg),
    birthDate: text(patient.birthDate),
    sex: text(patient.sex) as FormData['sex'],
    maritalStatus: text(patient.maritalStatus) as FormData['maritalStatus'],
    phone: patient.phone ? maskPhone(patient.phone) : '',
    whatsapp: patient.whatsapp ? maskPhone(patient.whatsapp) : '',
    email: text(patient.email),
    cep: patient.cep ? maskCep(patient.cep) : '',
    address: text(patient.address),
    addressNumber: text(patient.addressNumber),
    neighborhood: text(patient.neighborhood),
    city: text(patient.city),
    state: text(patient.state) as FormData['state'],
    emergencyContact: text(patient.emergencyContact),
    emergencyPhone: patient.emergencyPhone ? maskPhone(patient.emergencyPhone) : '',
    bloodType: text(patient.bloodType) as FormData['bloodType'],
    allergies: text(patient.allergies),
    chronicDiseases: text(patient.chronicDiseases),
    notes: text(patient.notes),
  }
}

function SelectField({ label, name, register, error, options }: {
  label: string
  name: keyof FormData
  register: ReturnType<typeof useForm<FormData>>['register']
  error?: string
  options: readonly string[]
}) {
  const id = `patient-${name}`
  return (
    <div>
      <label htmlFor={id} className="form-label">{label}</label>
      <select id={id} {...register(name)} className="form-input" aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}>
        <option value="">Selecionar</option>
        {options.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
      {error ? <p id={`${id}-error`} className="mt-1 text-xs text-state-danger" role="alert">{error}</p> : null}
    </div>
  )
}

export function PatientForm({ patient }: { patient?: Patient }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { notify, confirm } = useFeedback()
  const [duplicates, setDuplicates] = useState<Patient[]>([])
  const form = useForm<FormData>({ resolver: zodResolver(schema), defaultValues: toFormValues(patient), mode: 'onTouched' })
  const { register, handleSubmit, setError, watch, formState: { errors, isDirty } } = form
  const notesLength = (watch('notes') || '').length

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirty) return
      event.preventDefault()
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [isDirty])

  const mutation = useMutation({
    mutationFn: (data: FormData) => {
      const payload = toPatientPayload(data)
      return patient ? api.patients.update(patient.id, payload) : api.patients.create(payload)
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['patients'] })
      void queryClient.invalidateQueries({ queryKey: ['patients-page'] })
      notify('success', patient ? 'Cadastro atualizado' : 'Paciente cadastrado')
      router.push(`/patients/${saved.id}`)
    },
    onError: (error) => {
      for (const [fieldName, message] of Object.entries(apiFieldErrors(error))) {
        if (fieldName in schema.shape) setError(fieldName as keyof FormData, { message })
      }
      notify('error', 'Não foi possível salvar o paciente', error.message)
    },
  })

  const submit = handleSubmit(async (data) => {
    const payload = toPatientPayload(data)
    const result = await api.patients.duplicates({
      cpf: payload.cpf || undefined,
      name: payload.name,
      birthDate: payload.birthDate || undefined,
    })
    const matches = result.matches.filter((item) => item.id !== patient?.id)
    setDuplicates(matches)
    if (matches.length) {
      const proceed = await confirm({
        title: 'Possível cadastro duplicado',
        description: `Encontramos ${matches.length} paciente(s) com dados semelhantes. Confirme apenas se este for realmente um novo cadastro.`,
        confirmLabel: 'Salvar mesmo assim',
      })
      if (!proceed) return
    }
    mutation.mutate(data)
  })

  const field = (name: keyof FormData, label: string, options?: FieldOptions) => (
    <FormField label={label} name={name} register={register} error={errors[name]?.message} options={options} />
  )
  const select = (name: keyof FormData, label: string, options: readonly string[]) => (
    <SelectField label={label} name={name} register={register} error={errors[name]?.message} options={options} />
  )
  const nameOptions: FieldOptions = { maxLength: LIMITS.personName.max, autoComplete: 'off' }
  const phoneOptions: FieldOptions = { placeholder: '(11) 99999-9999', mask: maskPhone, maxLength: 15, inputMode: 'tel', autoComplete: 'off' }

  const backHref = patient ? `/patients/${patient.id}` : '/patients'

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
      <PageHeader
        backHref={backHref}
        backLabel={patient ? 'Voltar para o paciente' : 'Voltar para pacientes'}
        eyebrow={patient ? patient.name : 'Pacientes'}
        title={patient ? 'Editar paciente' : 'Novo paciente'}
        description="Dados cadastrais e alertas clínicos que aparecem em todos os atendimentos. Só o nome é obrigatório."
      />

      <div className="space-y-3">
      {duplicates.length ? (
        <div className="rounded-2xl bg-state-warn-soft px-5 py-4" role="alert">
          <p className="flex items-center gap-2 text-sm font-semibold text-state-warn"><AlertTriangle className="h-4 w-4" /> Possíveis duplicidades</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {duplicates.map((item) => <Link key={item.id} href={`/patients/${item.id}`} target="_blank" className="text-sm font-medium text-ink underline">{item.name}{item.birthDate ? ` · ${item.birthDate}` : ''}</Link>)}
          </div>
        </div>
      ) : null}

      <form onSubmit={submit} className="overflow-hidden rounded-2xl bg-surface">
        <section className="border-b border-line p-5 lg:p-7">
          <h2 className="mb-5 font-serif text-lg font-semibold text-ink">Identificação</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="md:col-span-2">{field('name', 'Nome completo *', { ...nameOptions, placeholder: 'Nome do paciente' })}</div>
            {field('socialName', 'Nome social', nameOptions)}
            {field('cpf', 'CPF', { placeholder: '000.000.000-00', mask: maskCpf, maxLength: 14, inputMode: 'numeric', autoComplete: 'off' })}
            {field('rg', 'RG', { mask: maskRg, maxLength: LIMITS.rg.max, autoComplete: 'off', hint: 'Somente letras e números' })}
            {field('birthDate', 'Data de nascimento', { type: 'date', min: '1900-01-01', max: todayIso() })}
            {select('sex', 'Sexo', PATIENT_SEX_OPTIONS)}
            {select('maritalStatus', 'Estado civil', MARITAL_STATUS_OPTIONS)}
          </div>
        </section>

        <section className="border-b border-line p-5 lg:p-7">
          <h2 className="mb-5 font-serif text-lg font-semibold text-ink">Contato e endereço</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {field('phone', 'Telefone', phoneOptions)}
            {field('whatsapp', 'WhatsApp', phoneOptions)}
            {field('email', 'E-mail', { type: 'email', maxLength: LIMITS.email.max, autoComplete: 'off' })}
            {field('cep', 'CEP', { placeholder: '00000-000', mask: maskCep, maxLength: 9, inputMode: 'numeric', autoComplete: 'off' })}
            <div className="md:col-span-2">{field('address', 'Logradouro', { maxLength: LIMITS.address.max })}</div>
            {field('addressNumber', 'Número', { maxLength: LIMITS.addressNumber.max, placeholder: 'Ex.: 120 ou S/N' })}
            {field('neighborhood', 'Bairro', { maxLength: LIMITS.neighborhood.max })}
            {field('city', 'Cidade', { maxLength: LIMITS.city.max })}
            {select('state', 'Estado', BRAZILIAN_STATES)}
          </div>
        </section>

        <section className="p-5 lg:p-7">
          <h2 className="mb-5 font-serif text-lg font-semibold text-ink">Segurança clínica e emergência</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {field('emergencyContact', 'Contato de emergência', nameOptions)}
            {field('emergencyPhone', 'Telefone de emergência', phoneOptions)}
            {select('bloodType', 'Tipo sanguíneo', BLOOD_TYPES)}
            <div className="lg:col-span-3">{field('allergies', 'Alergias conhecidas', { placeholder: 'Ex.: penicilina, AAS', maxLength: LIMITS.clinicalShortText.max })}</div>
            <div className="lg:col-span-3">{field('chronicDiseases', 'Doenças crônicas', { placeholder: 'Ex.: diabetes tipo 2, HAS', maxLength: LIMITS.clinicalShortText.max })}</div>
            <div className="lg:col-span-3">
              <label htmlFor="patient-notes" className="form-label">Observações</label>
              <textarea
                id="patient-notes"
                {...register('notes')}
                rows={3}
                maxLength={LIMITS.notes.max}
                className="form-textarea"
                aria-invalid={Boolean(errors.notes)}
                aria-describedby="patient-notes-count"
              />
              <p id="patient-notes-count" className="mt-1 flex justify-between text-xs text-ink-muted">
                <span className="text-state-danger" role={errors.notes ? 'alert' : undefined}>{errors.notes?.message}</span>
                <span className="tabular-nums">{notesLength}/{LIMITS.notes.max}</span>
              </p>
            </div>
          </div>
        </section>

        <footer className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-line bg-surface-subtle px-5 py-3.5 lg:px-7">
          <p className="hidden text-sm text-ink-muted sm:block">{isDirty ? 'Alterações ainda não salvas' : 'Nenhuma alteração pendente'}</p>
          <div className="ml-auto flex gap-2">
            <Link href={backHref} className="btn-secondary">Cancelar</Link>
            <Button type="submit" variant="primary" disabled={mutation.isPending}>
              {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {mutation.isPending ? 'Salvando...' : 'Salvar paciente'}
            </Button>
          </div>
        </footer>
      </form>
      </div>
    </div>
  )
}
