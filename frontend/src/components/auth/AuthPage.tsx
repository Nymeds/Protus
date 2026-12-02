'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useForm, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { api } from '@/services/api'
import { useSession } from '@/components/providers/SessionProvider'
import { emailField, LIMITS, personName } from '@/lib/validation'
import { MascoteAtento } from '@/components/ui/MascoteAtento'
import { LoginIlustracao } from './LoginIlustracao'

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

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="hidden lg:flex h-screen lg:sticky lg:top-0 flex-col bg-slate-900 px-14 py-8 text-slate-300">
        <div className="flex flex-1 items-center justify-center">
          <LoginIlustracao className="max-w-[min(560px,54vh)]" />
        </div>

        <div className="mt-4 max-w-xl">
          <h1 className="text-white">
            <span className="block text-5xl font-semibold tracking-tight">Protus</span>
            <span className="mt-2 block text-2xl font-medium text-primary-200">seu prontuário eletrônico</span>
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-400">
            Você atende e o Protus acompanha a conversa. Ele transcreve, sugere o preenchimento
            do prontuário mostrando de onde veio cada informação, e só entra no registro o que você aprovar.
          </p>
        </div>

        <p className="mt-6 text-xs text-slate-500">
          Versão beta. Use apenas dados fictícios ou de piloto controlado.
        </p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-6 py-10">
        <div className="w-full max-w-sm">
          <p className="mb-6 text-sm font-semibold tracking-wide text-slate-900 lg:hidden">Protus</p>

          <div className="mb-6">
            <div className="mb-6 flex justify-center">
              <MascoteAtento
                estado={mutation.isPending ? 'pensando' : mutation.isError ? 'atencao' : mutation.isSuccess ? 'pronto' : 'parado'}
                tamanho={96}
              />
            </div>
            <h2 className="text-xl font-semibold text-slate-900">
              {mode === 'register' ? 'Criar sua conta' : 'Entrar no sistema'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {mode === 'register'
                ? 'A conta já vem com uma agenda e com os modelos de prontuário de Clínica Geral e Psicologia.'
                : 'Use o e-mail e a senha cadastrados.'}
            </p>
          </div>

          <form onSubmit={handleSubmit((data) => mutation.mutate(data))} className="space-y-4" noValidate>
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-name" className="form-label">Nome completo</label>
                  <input id="auth-name" {...register('name')} maxLength={LIMITS.personName.max} className="form-input" placeholder="Ana Beatriz Souza" autoComplete="name" />
                  {errors.name && <p className="text-xs text-red-500 mt-1">{errors.name.message}</p>}
                </div>

                <div>
                  <label htmlFor="auth-suggested-name" className="form-label">Como prefere ser chamado(a)</label>
                  <input
                    id="auth-suggested-name"
                    {...register('suggestedName')}
                    maxLength={LIMITS.suggestedName.max}
                    className="form-input"
                    placeholder="Dra. Ana"
                  />
                  <p className="text-xs text-slate-400 mt-1">
                    Usado na saudação e para identificar sua voz na transcrição.
                  </p>
                  {errors.suggestedName && (
                    <p className="text-xs text-red-500 mt-1">{errors.suggestedName.message}</p>
                  )}
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="form-label">E-mail</label>
              <input id="auth-email" {...register('email')} type="email" maxLength={LIMITS.email.max} className="form-input" autoComplete="email" />
              {errors.email && <p className="text-xs text-red-500 mt-1">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="auth-password" className="form-label">Senha</label>
              <input
                id="auth-password"
                {...register('password')}
                maxLength={LIMITS.password.max}
                type="password"
                className="form-input"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              />
              {mode === 'register' && !errors.password && (
                <p className="text-xs text-slate-400 mt-1">Pelo menos 8 caracteres.</p>
              )}
              {errors.password && <p className="text-xs text-red-500 mt-1">{errors.password.message}</p>}
            </div>

            {mutation.isError && (
              <p className="rounded-md border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-600" role="alert">
                {mutation.error.message}
              </p>
            )}

            <button type="submit" disabled={mutation.isPending} className="btn-primary w-full justify-center py-2.5">
              {mutation.isPending
                ? mode === 'register'
                  ? 'Criando conta...'
                  : 'Entrando...'
                : mode === 'register'
                  ? 'Criar conta'
                  : 'Entrar'}
            </button>
          </form>

          <p className="mt-6 text-sm text-slate-500">
            {mode === 'register' ? 'Já tem uma conta? ' : 'Ainda não tem conta? '}
            <Link
              href={mode === 'register' ? '/login' : '/cadastro'}
              className="font-medium text-slate-900 underline underline-offset-2 hover:text-primary-700"
            >
              {mode === 'register' ? 'Entrar' : 'Criar conta'}
            </Link>
          </p>

          <p className="mt-10 text-xs text-slate-400 lg:hidden">
            Versão beta. Use apenas dados fictícios ou de piloto controlado.
          </p>
        </div>
      </section>
    </div>
  )
}
