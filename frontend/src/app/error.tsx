'use client'

import Link from 'next/link'
import { Mascote } from '@/components/ui/Mascote'

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-sm text-center" role="alert">
        <Mascote estado="atencao" tamanho="xl" className="mx-auto mb-5 block" />
        <h1 className="text-lg font-semibold text-ink">Algo deu errado nesta tela</h1>
        <p className="mt-1 text-sm leading-6 text-ink-secondary">
          Tente de novo. Se o erro continuar, volte ao início e abra a tela outra vez.
        </p>
        {error.digest ? <p className="mt-2 text-2xs text-ink-muted">Referência: {error.digest}</p> : null}
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={reset} className="btn-primary">Tentar novamente</button>
          <Link href="/" className="btn-secondary">Voltar ao início</Link>
        </div>
      </div>
    </main>
  )
}
