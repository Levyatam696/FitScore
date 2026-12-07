import type { ReactNode } from 'react'

/**
 * Padrões visuais dos gráficos (Recharts). Atributos SVG não leem variáveis CSS de forma confiável,
 * por isso as cores do tema escuro ficam aqui, espelhando os tokens de index.css.
 */
export const COR = {
  marca: '#E10620',
  grade: '#1f1f1f',
  eixo: '#858589',
  superficie: '#141414',
  texto: '#f4f4f5',
} as const

export const EIXO = { fontSize: 11.5, fill: COR.eixo }

/** Cartão flutuante usado como tooltip em todos os gráficos. */
export function DicaGrafico({ titulo, children }: { titulo?: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-36 rounded-xl bg-[#1a1a1a]/95 px-3.5 py-2.5 text-[13px] text-tinta shadow-flutuante backdrop-blur">
      {titulo && <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-tinta-fraca">{titulo}</p>}
      <div className={titulo ? 'mt-1' : undefined}>{children}</div>
    </div>
  )
}

/** Gradiente vertical sutil sob linhas (id único por gráfico). */
export function GradienteArea({ id, cor = COR.marca, opacidade = 0.22 }: { id: string; cor?: string; opacidade?: number }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={cor} stopOpacity={opacidade} />
        <stop offset="100%" stopColor={cor} stopOpacity={0} />
      </linearGradient>
    </defs>
  )
}

/** Mini gráfico de barras para cartões de indicador (contagens por período; a última barra é o período atual). */
export function Sparkline({ dados, rotulo }: { dados: number[]; rotulo: string }) {
  const max = Math.max(...dados, 1)
  return (
    <div className="flex h-full items-end gap-[3px] px-1" role="img" aria-label={`${rotulo}: ${dados.join(', ')}`}>
      {dados.map((v, i) => (
        <span key={i} title={String(v)}
          className={`flex-1 rounded-[2px] transition-[height] duration-700 ease-suave ${v === 0 ? 'bg-white/[0.06]' : i === dados.length - 1 ? 'bg-marca' : 'bg-marca/45'}`}
          style={{ height: v === 0 ? 2 : `${Math.max(12, (v / max) * 100)}%` }} />
      ))}
    </div>
  )
}
