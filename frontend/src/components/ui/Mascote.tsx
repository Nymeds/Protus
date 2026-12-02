import { cn } from '@/components/shared/utils'
import styles from './Mascote.module.css'

/**
 * Mascote do Protus: um losango na cor da marca, de óculos.
 *
 * Mostra o que o assistente está fazendo, sem substituir o texto ao lado:
 * - `parado`: em repouso (padrão);
 * - `ouvindo`: gravação em andamento;
 * - `pensando`: a IA está processando;
 * - `pronto`: algo terminou bem;
 * - `atencao`: algo precisa do usuário (erro, pendência).
 *
 * As animações são só CSS e param com `prefers-reduced-motion`.
 * Não use em formulários clínicos: ele acompanha estados, não dados do paciente.
 */
export type MascoteEstado = 'parado' | 'ouvindo' | 'pensando' | 'pronto' | 'atencao'
export type MascoteTamanho = 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const TAMANHOS: Record<MascoteTamanho, number> = {
  xs: 20,
  sm: 28,
  md: 40,
  lg: 56,
  xl: 88,
}

/** Quanto as pupilas andam, em unidades do desenho, sem sair das lentes. */
const OLHAR_MAXIMO = 2.6

export const MASCOTE_ROTULOS: Record<MascoteEstado, string> = {
  parado: 'Assistente em espera',
  ouvindo: 'Assistente ouvindo a consulta',
  pensando: 'Assistente processando',
  pronto: 'Assistente concluiu',
  atencao: 'Assistente pede atenção',
}

export function Mascote({
  estado = 'parado',
  tamanho = 'md',
  rotulo,
  olhar,
  className,
}: {
  estado?: MascoteEstado
  /** Tamanho nomeado ou largura em pixels. */
  tamanho?: MascoteTamanho | number
  /**
   * Texto para leitores de tela. Sem ele o mascote é decorativo (`aria-hidden`),
   * que é o certo quando o texto ao lado já diz o estado.
   * Passe `true` para usar o rótulo padrão do estado.
   */
  rotulo?: string | true
  /**
   * Para onde as pupilas olham, de -1 a 1 em cada eixo (0,0 = para a frente).
   * Use `MascoteAtento` para seguir o cursor.
   */
  olhar?: { x: number; y: number }
  className?: string
}) {
  const px = typeof tamanho === 'number' ? tamanho : TAMANHOS[tamanho]
  const label = rotulo === true ? MASCOTE_ROTULOS[estado] : rotulo
  const limite = (valor: number) => Math.max(-1, Math.min(1, valor)) * OLHAR_MAXIMO
  const olharStyle = olhar ? { transform: `translate(${limite(olhar.x).toFixed(2)}px, ${limite(olhar.y).toFixed(2)}px)` } : undefined

  return (
    <svg
      viewBox="-4 -4 72 72"
      width={px}
      height={px}
      className={cn(styles.mascote, styles[estado], 'shrink-0', className)}
      data-estado={estado}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: false })}
    >
      <g className={styles.corpo}>
        <rect className={cn(styles.losango, 'fill-primary-600')} x="14" y="14" width="36" height="36" rx="9" transform="rotate(45 32 32)" />
        <path className={styles.brilho} d="M19.5 25.5 L26 19" />

        <g className={styles.oculos}>
          <path className={styles.haste} d="M17.6 32.6 L13.4 30.4 M46.4 32.6 L50.6 30.4" />
          <path className={styles.haste} d="M30.4 33.2 Q32 31.4 33.6 33.2" />
          <circle className={styles.lente} cx="24" cy="34" r="6.4" />
          <circle className={styles.lente} cx="40" cy="34" r="6.4" />
        </g>

        <g style={olharStyle} className={styles.olhar}>
          <g className={styles.olhos}>
            <g className={styles.piscar}>
              <circle className={styles.pupila} cx="24" cy="34" r="2.2" />
              <circle className={styles.pupila} cx="40" cy="34" r="2.2" />
            </g>
          </g>
        </g>

        {estado === 'atencao' ? (
          <ellipse className={styles.boca} cx="32" cy="45.6" rx="1.8" ry="2" />
        ) : (
          <path
            className={styles.boca}
            d={estado === 'pronto' ? 'M27 44 Q32 48.6 37 44' : 'M29 44.6 Q32 46.6 35 44.6'}
          />
        )}
      </g>

      {estado === 'ouvindo' ? (
        <g className={cn(styles.ondas, 'stroke-primary-400')}>
          <path className={styles.onda1} d="M57 27 Q60 32 57 37" />
          <path className={styles.onda2} d="M61 23.5 Q65.5 32 61 40.5" />
        </g>
      ) : null}

      {estado === 'pensando' ? (
        <g className={cn(styles.pontos, 'fill-primary-400')}>
          <circle className={styles.ponto1} cx="47" cy="5" r="2.1" />
          <circle className={styles.ponto2} cx="54" cy="5" r="2.1" />
          <circle className={styles.ponto3} cx="61" cy="5" r="2.1" />
        </g>
      ) : null}

      {estado === 'pronto' ? (
        <path
          className={styles.faisca}
          d="M55 1 Q56 7 61 8 Q56 9 55 15 Q54 9 49 8 Q54 7 55 1 Z"
        />
      ) : null}

      {estado === 'atencao' ? (
        <g className={styles.alerta}>
          <circle cx="55" cy="9" r="8" />
          <path d="M55 4.6 V10" />
          <circle className={styles.alertaPonto} cx="55" cy="13.2" r="1.3" />
        </g>
      ) : null}
    </svg>
  )
}
