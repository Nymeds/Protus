import type { Metadata } from 'next'
import { Fraunces, IBM_Plex_Mono, Inter } from 'next/font/google'
import './globals.css'
import { QueryProvider } from '@/components/providers/QueryProvider'
import { SessionProvider } from '@/components/providers/SessionProvider'
import { FeedbackProvider } from '@/components/ui/FeedbackProvider'

const plexSans = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
})

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['500', '600'],
  variable: '--font-serif',
  display: 'swap',
})

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Protus | Prontuário eletrônico',
  description: 'Sistema de prontuário eletrônico assistido por inteligência artificial',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${plexSans.variable} ${fraunces.variable} ${plexMono.variable}`}>
      <body>
        <QueryProvider>
          <FeedbackProvider>
            <SessionProvider>{children}</SessionProvider>
          </FeedbackProvider>
        </QueryProvider>
      </body>
    </html>
  )
}
