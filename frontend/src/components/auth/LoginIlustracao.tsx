import Image from 'next/image'
import { cn } from '@/components/shared/utils'
import styles from './LoginIlustracao.module.css'

/** Lado da tela base das peças (posições originais em `public/entrada`). */
const BASE = 1254

type Peca = {
  arquivo: string
  x: number
  y: number
  largura: number
  altura: number
  animacao: keyof typeof styles
}

/** Ordem de empilhamento: a primeira fica atrás. */
const PECAS: Peca[] = [
  { arquivo: 'medico', x: 0, y: 426, largura: 702, altura: 780, animacao: 'medico' },
  { arquivo: 'prontuario_ia', x: 441, y: 0, largura: 779, altura: 764, animacao: 'prontuario' },
  { arquivo: 'paciente', x: 599, y: 433, largura: 623, altura: 821, animacao: 'paciente' },
  { arquivo: 'cruz_medica', x: 81, y: 23, largura: 355, altura: 363, animacao: 'cruz' },
  { arquivo: 'estrela_esquerda', x: 0, y: 256, largura: 245, altura: 190, animacao: 'estrelaEsquerda' },
  { arquivo: 'estrela_direita', x: 984, y: 318, largura: 218, altura: 221, animacao: 'estrelaDireita' },
  { arquivo: 'conexao_pontilhada', x: 428, y: 206, largura: 527, altura: 402, animacao: 'conexao' },
]

const pct = (valor: number) => `${(valor / BASE) * 100}%`

/**
 * Ilustração da tela de entrada: médico, paciente e o prontuário com IA,
 * cada peça com a sua animação (só CSS). Tudo para com prefers-reduced-motion.
 */
export function LoginIlustracao({ className }: { className?: string }) {
  return (
    <div className={cn(styles.ilustracao, className)} aria-hidden="true">
      {PECAS.map((peca) => (
        <div
          key={peca.arquivo}
          className={cn(styles.peca, styles[peca.animacao])}
          style={{
            left: pct(peca.x),
            top: pct(peca.y),
            width: pct(peca.largura),
            height: pct(peca.altura),
          }}
        >
          <Image
            src={`/entrada/${peca.arquivo}.png`}
            alt=""
            fill
            priority
            sizes={`(min-width: 1024px) ${Math.ceil((peca.largura / BASE) * 560)}px, 1px`}
            className={styles.imagem}
          />
        </div>
      ))}
    </div>
  )
}
