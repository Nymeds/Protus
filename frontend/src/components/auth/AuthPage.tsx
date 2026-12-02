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
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="relative hidden h-screen flex-col overflow-hidden bg-sidebar px-14 py-8 text-sidebar-muted lg:sticky lg:top-0 lg:flex">
        <div className="pointer-events-none absolute -left-24 top-10 h-96 w-96 rounded-full bg-primary-500/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-16 bottom-24 h-72 w-72 rounded-full bg-primary-400/10 blur-3xl" aria-hidden="true" />

        <div className="relative flex flex-1 items-center justify-center">
          <LoginIlustracao className="max-w-[min(540px,50vh)]" />
        </div>

        <div className="relative mt-4 max-w-xl">
          <h1>
            <span className="block text-5xl font-semibold tracking-tight text-white">Protus</span>
            <span className="mt-2 block text-2xl font-medium text-primary-300">seu prontuário eletrônico</span>
          </h1>
          <p className="mt-4 text-base leading-relaxed text-sidebar-muted">
            Você atende e o Protus acompanha a conversa. Ele transcreve, sugere o preenchimento
            do prontuário mostrando de onde veio cada informação, e só entra no registro o que você aprovar.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2" aria-label="Recursos">
            {DESTAQUES.map(({ icone: Icone, texto }) => (
              <li
                key={texto}
                className="inline-flex items-center gap-1.5 rounded-full border border-sidebar-raised bg-sidebar-raised/60 px-3 py-1 text-xs font-medium text-sidebar-ink"
              >
                <Icone className="h-3.5 w-3.5 text-primary-300" aria-hidden="true" />
                {texto}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative mt-6 text-xs text-sidebar-muted/80">
          Versão beta. Use apenas dados fictícios ou de piloto controlado.
        </p>
      </section>

      <section className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-12 sm:px-6">
        <div className="pointer-events-none absolute -right-28 -top-28 h-80 w-80 rounded-full bg-primary-200/40 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-primary-100/60 blur-3xl" aria-hidden="true" />

        <div className="relative w-full max-w-[26rem]">
          <p className="mb-20 text-center text-sm font-semibold tracking-wide text-ink lg:hidden">
            Protus <span className="font-normal text-ink-muted">· seu prontuário eletrônico</span>
          </p>

          <div className="relative rounded-2xl border border-line bg-surface px-6 pb-7 pt-16 shadow-[0_24px_60px_-28px_rgb(16_32_40/0.35)] sm:px-8">
            <div className="absolute -top-12 left-1/2 -translate-x-1/2">
              <div className="rounded-[28px] bg-surface p-1.5 shadow-panel ring-1 ring-line">
                <MascoteAtento estado={mascoteEstado} tamanho={84} />
              </div>
              <span
                key={fala}
                className="absolute bottom-[70%] left-[85%] whitespace-nowrap rounded-xl rounded-bl-sm border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary shadow-panel animate-fade-in"
                aria-hidden="true"
              >
                {fala}
              </span>
            </div>

            <div className="mb-6 text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary-600">
                {mode === 'register' ? 'Boas-vindas ao Protus' : 'Bem-vindo(a) de volta'}
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
                {mode === 'register' ? 'Crie sua conta' : 'Entre na sua conta'}
              </h2>
              <p className="mx-auto mt-1.5 max-w-[32ch] text-sm leading-relaxed text-ink-muted">
                {mode === 'register'
                  ? 'A conta já vem com uma agenda e com os modelos de prontuário de Clínica Geral e Psicologia.'
                  : 'Seus atendimentos continuam de onde você parou.'}
              </p>
            </div>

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

              <button type="submit" disabled={mutation.isPending} className="btn-primary group h-11 w-full justify-center text-[15px] shadow-panel">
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

            <div className="mt-6 flex items-center gap-3 text-xs text-ink-muted" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              {mode === 'register' ? 'já usa o Protus?' : 'primeira vez aqui?'}
              <span className="h-px flex-1 bg-line" />
            </div>

            <Link
              href={mode === 'register' ? '/login' : '/cadastro'}
              className="btn-secondary mt-4 h-11 w-full justify-center"
            >
              {mode === 'register' ? 'Entrar na minha conta' : 'Criar uma conta'}
            </Link>
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-ink-muted">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-state-ok" aria-hidden="true" />
            A gravação só começa com o consentimento registrado no prontuário.
          </p>

          <p className="mt-3 text-center text-xs text-ink-muted lg:hidden">
            Versão beta. Use apenas dados fictícios ou de piloto controlado.
          </p>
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
