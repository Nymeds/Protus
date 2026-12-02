import Link from 'next/link'
import { Mascote } from '@/components/ui/Mascote'

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-sm text-center">
        <Mascote estado="pensando" tamanho="xl" className="mx-auto mb-5 block" />
        <h1 className="text-lg font-semibold text-ink">Página não encontrada</h1>
        <p className="mt-1 text-sm leading-6 text-ink-secondary">
          O endereço pode ter mudado ou o registro foi removido.
        </p>
        <Link href="/" className="btn-primary mt-5 justify-center">Voltar ao início</Link>
      </div>
    </main>
  )
}
