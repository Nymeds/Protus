'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  AudioLines,
  ClipboardCheck,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Mail,
  ShieldCheck,
  Smile,
  Sparkles,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useForm, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { api } from '@/services/api'
import { useSession } from '@/components/providers/SessionProvider'
import { emailField, LIMITS, personName } from '@/lib/validation'
import { MascoteAtento } from '@/components/ui/MascoteAtento'
import { greeting } from '@/components/shared/display-name'
import { LoginIlustracao } from './LoginIlustracao'

const DESTAQUES: { icone: LucideIcon; texto: string }[] = [
  { icone: AudioLines, texto: 'Transcrição por quem falou' },
  { icone: Sparkles, texto: 'Sugestões com a fonte' },
  { icone: ClipboardCheck, texto: 'Evolução em SOAP, DAP ou BIRP' },
]

/** Altura confortável e 16 px no celular, para o navegador não dar zoom ao focar. */
const CAMPO = 'form-input h-11 pl-10 text-base sm:text-sm'

interface Props {
  mode: 'login' | 'register'
}

type FormData = {
  name?: string
  suggestedName?: string
  email: string
  password: string
}

export function AuthPage({ mode }: Props) {
  const router = useRouter()
  const { setSessionUser } = useSession()
  const [mostrarSenha, setMostrarSenha] = useState(false)
  // A saudação depende do relógio de quem acessa: calcula só no navegador para não divergir do servidor.
  const [saudacao, setSaudacao] = useState('Olá')
  useEffect(() => setSaudacao(greeting()), [])

  const schema = useMemo(() => {
    return z.object({
      name:
        mode === 'register'
          ? personName('O nome completo')
          : z.string().optional(),
      suggestedName:
        mode === 'register'
          ? z
              .string()
              .trim()
              .min(LIMITS.suggestedName.min, 'Informe como prefere ser chamado(a)')
              .max(LIMITS.suggestedName.max, `Use no máximo ${LIMITS.suggestedName.max} caracteres`)
          : z.string().optional(),
      email: emailField,
      password: mode === 'register'
        ? z
            .string()
            .min(LIMITS.password.min, `A senha deve ter pelo menos ${LIMITS.password.min} caracteres`)
            .max(LIMITS.password.max, `A senha deve ter no máximo ${LIMITS.password.max} caracteres`)
        : z.string().min(1, 'Informe a senha').max(LIMITS.password.max, 'Senha inválida'),
    })
  }, [mode])

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({
    // O esquema muda conforme o modo; os campos de cadastro ficam opcionais no login.
    resolver: zodResolver(schema) as unknown as Resolver<FormData>,
    defaultValues:
      mode === 'register'
        ? { suggestedName: '', email: '', password: '', name: '' }
        : { email: '', password: '' },
  })

  const mutation = useMutation({
    mutationFn: async (data: FormData) => {
      if (mode === 'register') {
        return api.auth.register({
          email: data.email,
          password: data.password,
          name: data.name || '',
          suggestedName: data.suggestedName || '',
        })
      }

      return api.auth.login({
        email: data.email,
        password: data.password,
      })
    },
    onSuccess: ({ user }) => {
      setSessionUser(user)
      router.replace('/')
    },
  })

  const mascoteEstado = mutation.isPending ? 'pensando' : mutation.isError ? 'atencao' : mutation.isSuccess ? 'pronto' : 'parado'
  const fala = mutation.isPending
    ? 'Só um instante…'
    : mutation.isError
      ? 'Hmm, confira os dados.'
      : mutation.isSuccess
        ? 'Tudo certo!'
        : mode === 'register'
          ? 'Que bom ter você aqui!'
          : `${saudacao}!`

  return (
    <div className="min-h-screen bg-surface lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="flex min-h-screen flex-col px-6 py-8 sm:px-12 lg:px-16 xl:px-24">
        <Link href="/login" className="flex w-fit items-center gap-2.5" aria-label="Protus">
          <MascoteAtento estado={mascoteEstado} tamanho={40} />
          <span className="text-lg font-bold tracking-tight text-ink">Protus</span>
        </Link>

        <div className="flex flex-1 items-center py-10">
          <div className="w-full max-w-[27rem]">
            <p key={fala} className="animate-fade-in text-sm font-semibold text-primary-600" aria-live="polite">
              {fala}
            </p>
            <h1 className="mt-2 font-serif text-[34px] font-semibold leading-[1.1] tracking-tight text-ink sm:text-[40px]">
              {mode === 'register' ? 'Crie sua conta no Protus.' : 'Seu consultório, do jeito que você deixou.'}
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
              {mode === 'register'
                ? 'A conta já vem com uma agenda e com os modelos de prontuário de Clínica Geral e Psicologia.'
                : 'Seus atendimentos continuam de onde você parou.'}
            </p>

            <div className="mt-8">
          <form onSubmit={handleSubmit((data) => mutation.mutate(data))} className="space-y-4" noValidate>
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-name" className="form-label">Nome completo</label>
                  <CampoComIcone icone={UserRound}>
                    <input id="auth-name" {...register('name')} maxLength={LIMITS.personName.max} className={CAMPO} placeholder="Ana Beatriz Souza" autoComplete="name" aria-invalid={Boolean(errors.name)} />
                  </CampoComIcone>
                  {errors.name && <p className="mt-1 text-xs text-state-danger">{errors.name.message}</p>}
                </div>

                <div>
                  <label htmlFor="auth-suggested-name" className="form-label">Como prefere ser chamado(a)</label>
                  <CampoComIcone icone={Smile}>
                    <input
                      id="auth-suggested-name"
                      {...register('suggestedName')}
                      maxLength={LIMITS.suggestedName.max}
                      className={CAMPO}
                      placeholder="Dra. Ana"
                      aria-invalid={Boolean(errors.suggestedName)}
                    />
                  </CampoComIcone>
                  <p className="mt-1 text-xs text-ink-muted">
                    Usado na saudação e para identificar sua voz na transcrição.
                  </p>
                  {errors.suggestedName && (
                    <p className="mt-1 text-xs text-state-danger">{errors.suggestedName.message}</p>
                  )}
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="form-label">E-mail</label>
              <CampoComIcone icone={Mail}>
                <input id="auth-email" {...register('email')} type="email" maxLength={LIMITS.email.max} className={CAMPO} placeholder="voce@consultorio.com" autoComplete="email" aria-invalid={Boolean(errors.email)} />
              </CampoComIcone>
              {errors.email && <p className="mt-1 text-xs text-state-danger">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="auth-password" className="form-label">Senha</label>
              <CampoComIcone icone={LockKeyhole}>
                <input
                  id="auth-password"
                  {...register('password')}
                  maxLength={LIMITS.password.max}
                  type={mostrarSenha ? 'text' : 'password'}
                  className={`${CAMPO} pr-11`}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  aria-invalid={Boolean(errors.password)}
                />
                <button
                  type="button"
                  onClick={() => setMostrarSenha((atual) => !atual)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-control text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                  aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-pressed={mostrarSenha}
                  aria-controls="auth-password"
                >
                  {mostrarSenha ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </CampoComIcone>
              {mode === 'register' && !errors.password && (
                <p className="mt-1 text-xs text-ink-muted">Pelo menos 8 caracteres.</p>
              )}
              {errors.password && <p className="mt-1 text-xs text-state-danger">{errors.password.message}</p>}
            </div>

            {mutation.isError && (
              <p className="rounded-control border border-state-danger-line bg-state-danger-soft px-3 py-2 text-sm text-state-danger" role="alert">
                {mutation.error.message}
              </p>
            )}

            <button type="submit" disabled={mutation.isPending} className="btn-primary group h-12 w-full justify-center text-[15px]">
              {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {mutation.isPending
                ? mode === 'register'
                  ? 'Criando conta...'
                  : 'Entrando...'
                : mode === 'register'
                  ? 'Criar conta'
                  : 'Entrar'}
              {!mutation.isPending ? (
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              ) : null}
            </button>
          </form>

            <p className="mt-6 text-center text-sm text-ink-muted">
              {mode === 'register' ? 'Já usa o Protus?' : 'Primeira vez aqui?'}{' '}
              <Link href={mode === 'register' ? '/login' : '/cadastro'} className="font-semibold text-primary-600 hover:text-primary-700">
                {mode === 'register' ? 'Entrar na minha conta' : 'Criar uma conta'}
              </Link>
            </p>
            </div>
          </div>
        </div>

        <div className="space-y-1.5 text-xs text-ink-muted">
          <p className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-state-ok" aria-hidden="true" />
            A gravação só começa com o consentimento registrado no prontuário.
          </p>
          <p>Versão beta. Use apenas dados fictícios ou de piloto controlado.</p>
        </div>
      </section>

      <section className="relative hidden h-screen bg-canvas p-6 lg:sticky lg:top-0 lg:flex xl:p-8" aria-label="Sobre o Protus">
        <div className="flex flex-1 flex-col items-center justify-center overflow-hidden rounded-b-[2rem] rounded-t-[50%_9rem] bg-sidebar px-10 pb-12 pt-24 text-center xl:px-14">
          <LoginIlustracao className="max-w-[min(440px,42vh)]" />
          <p className="mt-8 max-w-[26ch] font-serif text-[26px] font-medium leading-snug text-white xl:text-[28px]">
            Você conversa com o paciente. O prontuário se escreve, e só guarda o que você aprovar.
          </p>
          <ul className="mt-6 flex flex-wrap justify-center gap-2" aria-label="Recursos">
            {DESTAQUES.map(({ icone: Icone, texto }) => (
              <li
                key={texto}
                className="inline-flex items-center gap-1.5 rounded-full bg-sidebar-raised px-3.5 py-1.5 text-[13px] font-medium text-[#D4DEEA]"
              >
                <Icone className="h-3.5 w-3.5 text-primary-400" aria-hidden="true" />
                {texto}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  )
}

/** Campo com ícone à esquerda; o filho é o input (e, se houver, um botão à direita). */
function CampoComIcone({ icone: Icone, children }: { icone: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="relative">
      <Icone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
      {children}
    </div>
  )
}
