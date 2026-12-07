import { clsx } from 'clsx'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Info, Loader2, Minus, X, XCircle } from 'lucide-react'
import {
  forwardRef, useEffect, useId, useRef,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react'
import { ESTILO_DESEMPENHO, ESTILO_NIVEL, ESTILO_SAUDE, ROTULO_DESEMPENHO, ROTULO_SAUDE } from '../lib/formato'
import type { ResultadoFaixa, StatusDesempenho, StatusSaude } from '../lib/tipos'

/*
 * Componentes de interface do FitScore. Cores, raios e sombras vêm dos tokens de index.css
 * (fundo #050505 · superfície #141414 · Blood Red #E10620) — nada de cor solta aqui.
 */

// ---------------------------------------------------------------- botões
type Variante = 'primario' | 'secundario' | 'fantasma' | 'perigo' | 'suave'
const VARIANTES: Record<Variante, string> = {
  primario: 'bg-marca text-white shadow-botao hover:bg-marca-hover active:bg-marca-ativo disabled:hover:bg-marca',
  secundario: 'bg-elevada text-tinta ring-1 ring-inset ring-borda-forte hover:bg-[#232323] hover:ring-[#3a3a3a] active:bg-[#1f1f1f] disabled:hover:bg-elevada',
  fantasma: 'text-tinta-suave hover:bg-white/[0.06] hover:text-tinta active:bg-white/[0.04] disabled:hover:bg-transparent',
  perigo: 'bg-perigo/10 text-perigo ring-1 ring-inset ring-perigo/30 hover:bg-perigo/[0.16] hover:ring-perigo/50 active:bg-perigo/20',
  suave: 'bg-marca/10 text-marca-texto ring-1 ring-inset ring-marca/20 hover:bg-marca/[0.16] hover:ring-marca/35 active:bg-marca/20',
}

interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante
  tamanho?: 'sm' | 'md' | 'lg'
  icone?: ReactNode
  carregando?: boolean
}

export const Botao = forwardRef<HTMLButtonElement, BotaoProps>(function Botao(
  { variante = 'primario', tamanho = 'md', icone, carregando, className, children, disabled, type = 'button', ...resto }, ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || carregando}
      aria-busy={carregando || undefined}
      className={clsx(
        'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-controle)] font-semibold tracking-[-0.005em]',
        'transition-[background-color,color,box-shadow,transform] duration-150 ease-suave active:scale-[0.98]',
        'disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100 [&_svg]:shrink-0',
        tamanho === 'sm' && 'h-8 px-3 text-[13px] movel:h-10 movel:min-w-10',
        tamanho === 'md' && 'h-10 px-4 text-sm movel:h-11 movel:min-w-11',
        tamanho === 'lg' && 'h-12 px-5 text-[15px]',
        VARIANTES[variante],
        className,
      )}
      {...resto}
    >
      {carregando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icone}
      {children}
    </button>
  )
})

// ---------------------------------------------------------------- formulário
interface CampoBase { rotulo?: ReactNode; erro?: string | null; dica?: ReactNode; className?: string }

function Mensagem({ id, erro, dica }: { id: string; erro?: string | null; dica?: ReactNode }) {
  if (erro) {
    return (
      <p id={`${id}-erro`} className="animar-entrada mt-1.5 flex items-start gap-1.5 text-[13px] text-perigo">
        <XCircle className="mt-[2px] size-3.5 shrink-0" aria-hidden />{erro}
      </p>
    )
  }
  return dica ? <p id={`${id}-dica`} className="mt-1.5 text-[12.5px] leading-relaxed text-tinta-fraca">{dica}</p> : null
}

export const Campo = forwardRef<HTMLInputElement, CampoBase & InputHTMLAttributes<HTMLInputElement> & { sufixo?: ReactNode }>(
  function Campo({ rotulo, erro, dica, className, sufixo, id, ...resto }, ref) {
    const auto = useId()
    const cid = id ?? auto
    return (
      <div className={className}>
        {rotulo && <label htmlFor={cid} className="rotulo">{rotulo}</label>}
        <div className="relative">
          <input
            ref={ref}
            id={cid}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `${cid}-erro` : dica ? `${cid}-dica` : undefined}
            className={clsx('campo', erro && 'campo-erro', sufixo && 'pr-14')}
            {...resto}
          />
          {sufixo && <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[13px] font-medium text-tinta-fraca">{sufixo}</span>}
        </div>
        <Mensagem id={cid} erro={erro} dica={dica} />
      </div>
    )
  },
)

const SETA_SELECAO = 'bg-[url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20viewBox%3D%270%200%2020%2020%27%20fill%3D%27%23858589%27%3E%3Cpath%20d%3D%27M5.3%207.3a1%201%200%20011.4%200L10%2010.6l3.3-3.3a1%201%200%20111.4%201.4l-4%204a1%201%200%2001-1.4%200l-4-4a1%201%200%20010-1.4z%27/%3E%3C/svg%3E")] bg-[length:18px] bg-[right_12px_center] bg-no-repeat'

export function Selecao({ rotulo, erro, dica, className, children, id, ...resto }: CampoBase & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId()
  const cid = id ?? auto
  return (
    <div className={className}>
      {rotulo && <label htmlFor={cid} className="rotulo">{rotulo}</label>}
      <select id={cid} aria-invalid={erro ? true : undefined} className={clsx('campo cursor-pointer appearance-none pr-10', SETA_SELECAO, erro && 'campo-erro')} {...resto}>
        {children}
      </select>
      <Mensagem id={cid} erro={erro} dica={dica} />
    </div>
  )
}

export function AreaTexto({ rotulo, erro, dica, className, id, ...resto }: CampoBase & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId()
  const cid = id ?? auto
  return (
    <div className={className}>
      {rotulo && <label htmlFor={cid} className="rotulo">{rotulo}</label>}
      <textarea id={cid} className={clsx('campo min-h-[84px] resize-y leading-relaxed', erro && 'campo-erro')} {...resto} />
      <Mensagem id={cid} erro={erro} dica={dica} />
    </div>
  )
}

export function Interruptor({ marcado, aoMudar, rotulo, descricao }: { marcado: boolean; aoMudar: (v: boolean) => void; rotulo: ReactNode; descricao?: ReactNode }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3 movel:min-h-11">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={marcado}
        onClick={() => aoMudar(!marcado)}
        className={clsx(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full ring-1 ring-inset transition-colors duration-200',
          marcado ? 'bg-marca ring-marca' : 'bg-[#262626] ring-borda-forte hover:bg-[#2c2c2c]',
        )}
      >
        <span className={clsx('absolute top-0.5 size-5 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.5)] transition-transform duration-200 ease-suave', marcado ? 'translate-x-[22px]' : 'translate-x-0.5')} />
      </button>
      <label htmlFor={id} className="cursor-pointer select-none">
        <span className="block text-sm font-medium text-tinta">{rotulo}</span>
        {descricao && <span className="mt-0.5 block text-[13px] leading-relaxed text-tinta-fraca">{descricao}</span>}
      </label>
    </div>
  )
}

// ---------------------------------------------------------------- estrutura
export function Cartao({ className, children, interativo, ...resto }: { className?: string; children: ReactNode; interativo?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={clsx('cartao', interativo && 'cartao-interativo', className)} {...resto}>{children}</div>
}

/** Cabeçalho interno de um cartão: título, descrição curta e ação opcional à direita. */
export function TituloSecao({ titulo, descricao, acao, icone, className }: { titulo: ReactNode; descricao?: ReactNode; acao?: ReactNode; icone?: ReactNode; className?: string }) {
  return (
    <div className={clsx('flex items-start justify-between gap-4', className)}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-tinta">
          {icone && <span className="text-marca [&>svg]:size-4">{icone}</span>}
          {titulo}
        </h2>
        {descricao && <p className="mt-0.5 text-[13px] leading-relaxed text-tinta-fraca">{descricao}</p>}
      </div>
      {acao && <div className="shrink-0">{acao}</div>}
    </div>
  )
}

export function CabecalhoPagina({ titulo, subtitulo, acoes, voltar }: { titulo: ReactNode; subtitulo?: ReactNode; acoes?: ReactNode; voltar?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between movel:mb-5">
      <div className="min-w-0">
        {voltar}
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-tinta sm:text-[30px] movel:text-[24px]">{titulo}</h1>
        {subtitulo && <p className="mt-1.5 text-[15px] text-tinta-suave movel:text-sm movel:leading-relaxed">{subtitulo}</p>}
      </div>
      {/* No celular as ações ocupam a largura toda, repartidas entre si. */}
      {acoes && <div className="flex flex-wrap items-center gap-2 movel:[&>*]:flex-1">{acoes}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- selos e classificações
export function Selo({ children, tom = 'neutro', className }: { children: ReactNode; tom?: 'neutro' | 'marca' | 'aviso' | 'perigo' | 'sucesso' | 'info'; className?: string }) {
  const tons = {
    neutro: 'bg-white/[0.05] text-tinta-suave ring-white/10',
    marca: 'bg-marca/10 text-marca-texto ring-marca/25',
    aviso: 'bg-aviso/10 text-aviso ring-aviso/25',
    perigo: 'bg-perigo/10 text-perigo ring-perigo/25',
    sucesso: 'bg-sucesso/10 text-sucesso ring-sucesso/25',
    info: 'bg-info/10 text-info ring-info/25',
  }
  // No celular o texto pode quebrar (títulos de protocolo longos não empurram a página para o lado).
  return <span className={clsx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset movel:max-w-full movel:whitespace-normal', tons[tom], className)}>{children}</span>
}

const CHIP_BASE = 'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset'
const CHIP = `${CHIP_BASE} whitespace-nowrap`

export function ChipSaude({ status, compacto }: { status?: StatusSaude; compacto?: boolean }) {
  if (!status || status === 'nao_aplicavel') return null
  if (status === 'sem_referencia') return <Selo tom="neutro">Sem referência</Selo>
  return (
    <span className={clsx(CHIP, ESTILO_SAUDE[status].chip)}>
      <span className="size-1.5 rounded-full" style={{ background: ESTILO_SAUDE[status].cor }} aria-hidden />
      {compacto ? (status === 'saudavel' ? 'Saudável' : 'Risco') : ROTULO_SAUDE[status]}
    </span>
  )
}

export function ChipDesempenho({ status }: { status?: StatusDesempenho }) {
  if (!status || status === 'nao_aplicavel') return null
  if (status === 'sem_referencia') return <Selo tom="neutro">Sem referência</Selo>
  return (
    <span className={clsx(CHIP, ESTILO_DESEMPENHO[status].chip)}>
      <EscalaMini status={status} />
      {ROTULO_DESEMPENHO[status]}
    </span>
  )
}

/** Classificação por faixas (protocolos de adultos): o rótulo vem do próprio protocolo. */
export function ChipFaixa({ faixa, compacto }: { faixa?: ResultadoFaixa; compacto?: boolean }) {
  if (!faixa || faixa.status === 'nao_aplicavel') return null
  if (faixa.status === 'sem_referencia' || !faixa.nivel) return <Selo tom="neutro">Sem referência</Selo>
  const estilo = ESTILO_NIVEL[faixa.nivel]
  return (
    <span title={faixa.rotulo} className={clsx(CHIP_BASE, 'max-w-full text-left leading-snug', compacto ? 'whitespace-nowrap [&>span:last-child]:truncate' : 'whitespace-normal', estilo.chip)}>
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: estilo.cor }} aria-hidden />
      <span>{faixa.rotulo}</span>
    </span>
  )
}

/** Pequena escala de 5 barras indicando a posição da categoria (não depende só da cor). */
export function EscalaMini({ status }: { status: keyof typeof ESTILO_DESEMPENHO }) {
  const pos = ['fraco', 'razoavel', 'bom', 'muito_bom', 'excelencia'].indexOf(status)
  return (
    <span className="inline-flex items-end gap-[2px]" aria-hidden>
      {[0, 1, 2, 3, 4].map(i => (
        <span key={i} className="w-[3px] rounded-sm" style={{ height: 4 + i * 2, background: i <= pos ? ESTILO_DESEMPENHO[status].cor : 'color-mix(in oklab, currentColor 18%, transparent)' }} />
      ))}
    </span>
  )
}

// ---------------------------------------------------------------- feedback
export function Alerta({ tom = 'info', titulo, children, className, acao }: { tom?: 'info' | 'aviso' | 'perigo' | 'sucesso'; titulo?: ReactNode; children?: ReactNode; className?: string; acao?: ReactNode }) {
  const cfg = {
    info: ['bg-info/[0.07] ring-info/20', Info, 'text-info'],
    aviso: ['bg-aviso/[0.07] ring-aviso/20', AlertTriangle, 'text-aviso'],
    perigo: ['bg-perigo/[0.07] ring-perigo/25', XCircle, 'text-perigo'],
    sucesso: ['bg-sucesso/[0.07] ring-sucesso/20', CheckCircle2, 'text-sucesso'],
  } as const
  const [cls, Icone, cor] = cfg[tom]
  return (
    <div role={tom === 'perigo' ? 'alert' : 'status'} className={clsx('flex gap-3 rounded-xl p-3.5 text-sm text-tinta ring-1 ring-inset movel:flex-wrap', cls, className)}>
      <Icone className={clsx('mt-0.5 size-[18px] shrink-0', cor)} aria-hidden />
      <div className="min-w-0 flex-1">
        {titulo && <p className="font-semibold">{titulo}</p>}
        {children && <div className={clsx(titulo && 'mt-0.5', 'leading-relaxed text-tinta-suave')}>{children}</div>}
      </div>
      {/* "contents" = sem caixa própria no desktop; no celular a ação desce para uma linha inteira, alinhada ao texto. */}
      {acao && <div className="contents movel:block movel:basis-full movel:pl-[30px]">{acao}</div>}
    </div>
  )
}

export function Vazio({ icone, titulo, descricao, acao }: { icone: ReactNode; titulo: ReactNode; descricao?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="relative mb-5">
        <div className="absolute inset-0 -z-0 scale-150 rounded-full bg-marca/10 blur-2xl" aria-hidden />
        <div className="relative grid size-14 place-items-center rounded-2xl bg-elevada text-marca ring-1 ring-inset ring-borda-forte">{icone}</div>
      </div>
      <p className="text-base font-semibold text-tinta">{titulo}</p>
      {descricao && <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-tinta-suave">{descricao}</p>}
      {acao && <div className="mt-6">{acao}</div>}
    </div>
  )
}

export function Esqueleto({ className }: { className?: string }) {
  return <div className={clsx('esqueleto', className)} aria-hidden />
}

/** Estado de carregamento de página: esqueleto do layout típico (cabeçalho + indicadores + conteúdo). */
export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return (
    <div role="status" aria-live="polite" className="animar-entrada">
      <span className="sr-only">{texto}</span>
      <Esqueleto className="h-8 w-56" />
      <Esqueleto className="mt-3 h-4 w-80 max-w-full" />
      <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="cartao p-5"><Esqueleto className="h-3 w-24" /><Esqueleto className="mt-4 h-8 w-16" /><Esqueleto className="mt-3 h-3 w-28" /></div>
        ))}
      </div>
      <div className="cartao mt-4 space-y-4 p-6">
        <Esqueleto className="h-4 w-48" />
        {[0, 1, 2, 3].map(i => <Esqueleto key={i} className="h-10 w-full" />)}
      </div>
    </div>
  )
}

/** Carregamento em linha (dentro de um cartão ou botão). */
export function Processando({ texto = 'Processando…' }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-tinta-fraca" role="status">
      <Loader2 className="size-4 animate-spin text-marca" aria-hidden /> {texto}
    </div>
  )
}

// ---------------------------------------------------------------- navegação interna
export function Abas<T extends string>({ abas, ativa, aoMudar }: { abas: { id: T; rotulo: ReactNode; contador?: number }[]; ativa: T; aoMudar: (id: T) => void }) {
  return (
    // Celular: ocupa a largura toda; as abas se repartem o espaço e, se não couberem, a faixa rola de lado.
    <div role="tablist" className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-afundada p-1 ring-1 ring-inset ring-borda movel:flex movel:w-full movel:snap-x movel:[scrollbar-width:none]">
      {abas.map(a => (
        <button
          key={a.id}
          role="tab"
          aria-selected={ativa === a.id}
          onClick={() => aoMudar(a.id)}
          className={clsx(
            'relative flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-150',
            'movel:min-h-10 movel:flex-1 movel:snap-start movel:justify-center movel:px-3',
            ativa === a.id ? 'bg-elevada text-tinta shadow-cartao' : 'text-tinta-fraca hover:bg-white/[0.03] hover:text-tinta',
          )}
        >
          {a.rotulo}
          {a.contador !== undefined && (
            <span className={clsx('num rounded-md px-1.5 text-[11px] font-semibold', ativa === a.id ? 'bg-marca/15 text-marca-texto' : 'bg-white/[0.06] text-tinta-fraca')}>{a.contador}</span>
          )}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- diálogos
export function Dialogo({ aberto, aoFechar, titulo, children, acoes, largura = 'max-w-lg' }: {
  aberto: boolean; aoFechar: () => void; titulo: ReactNode; children: ReactNode; acoes?: ReactNode; largura?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (aberto && !d.open) d.showModal()
    if (!aberto && d.open) d.close()
  }, [aberto])
  return (
    <dialog
      ref={ref}
      onClose={aoFechar}
      onClick={e => { if (e.target === ref.current) aoFechar() }}
      // Celular: folha que sobe da borda inferior, na largura da tela, com espaço para a barra do sistema.
      className={clsx('m-auto w-[calc(100%-2rem)] rounded-2xl bg-superficie p-0 text-tinta shadow-flutuante', largura,
        'movel:mb-0 movel:w-full movel:max-w-none movel:rounded-b-none')}
    >
      {aberto && (
        <div>
          <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-5 sm:px-6 movel:pr-3 movel:pt-3.5">
            <h2 className="text-lg font-semibold tracking-[-0.015em] movel:pt-2">{titulo}</h2>
            <button onClick={aoFechar} className="-mr-1 rounded-lg p-1 text-tinta-fraca transition hover:bg-white/[0.06] hover:text-tinta movel:mr-0 movel:p-2.5" aria-label="Fechar"><X className="size-5" /></button>
          </div>
          <div className="max-h-[70vh] overflow-y-auto px-5 pb-5 pt-1 sm:px-6 movel:max-h-[calc(85dvh-9rem)] movel:overscroll-contain">{children}</div>
          {acoes && <div className="flex flex-wrap justify-end gap-2 border-t border-borda bg-afundada/60 px-5 py-3.5 sm:px-6 movel:pb-[max(0.875rem,env(safe-area-inset-bottom))] movel:[&>*]:flex-1">{acoes}</div>}
        </div>
      )}
    </dialog>
  )
}

export function Confirmar({ aberto, aoFechar, aoConfirmar, titulo, mensagem, textoConfirmar = 'Confirmar', perigo, carregando }: {
  aberto: boolean; aoFechar: () => void; aoConfirmar: () => void; titulo: ReactNode; mensagem: ReactNode; textoConfirmar?: string; perigo?: boolean; carregando?: boolean
}) {
  return (
    <Dialogo aberto={aberto} aoFechar={aoFechar} titulo={titulo} largura="max-w-md" acoes={<>
      <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
      <Botao variante={perigo ? 'perigo' : 'primario'} onClick={aoConfirmar} carregando={carregando}>{textoConfirmar}</Botao>
    </>}>
      <div className="text-sm leading-relaxed text-tinta-suave">{mensagem}</div>
    </Dialogo>
  )
}

// ---------------------------------------------------------------- pessoas e indicadores
export function Avatar({ nome, tamanho = 'md' }: { nome: string; sexo?: 'M' | 'F'; tamanho?: 'sm' | 'md' | 'lg' }) {
  const p = nome.trim().split(/\s+/)
  const ini = ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase()
  return (
    <span className={clsx(
      'grid shrink-0 place-items-center rounded-full bg-linear-to-b from-[#262626] to-[#1a1a1a] font-semibold tracking-wide text-tinta-suave ring-1 ring-inset ring-white/[0.08]',
      tamanho === 'sm' && 'size-8 text-[11px]', tamanho === 'md' && 'size-10 text-[13px]', tamanho === 'lg' && 'size-14 text-base',
    )} aria-hidden>{ini}</span>
  )
}

/** Variação entre dois períodos/valores, com seta e cor conforme o que é "melhor". */
export function Tendencia({ delta, sufixo = '', melhorQuando = 'alta', casas = 0 }: { delta: number; sufixo?: string; melhorQuando?: 'alta' | 'baixa' | 'neutro'; casas?: number }) {
  const zero = Math.abs(delta) < 10 ** -(casas + 1)
  const bom = melhorQuando === 'neutro' || zero ? null : (delta > 0) === (melhorQuando === 'alta')
  const Icone = zero ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight
  const texto = `${delta > 0 ? '+' : ''}${delta.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}${sufixo}`
  return (
    <span className={clsx('num inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold',
      bom === null ? 'bg-white/[0.05] text-tinta-suave' : bom ? 'bg-sucesso/10 text-sucesso' : 'bg-perigo/10 text-perigo')}>
      <Icone className="size-3.5" aria-hidden />{texto}
    </span>
  )
}

export function Estatistica({ rotulo, valor, detalhe, icone, tom = 'marca', tendencia, grafico }: {
  rotulo: ReactNode; valor: ReactNode; detalhe?: ReactNode; icone?: ReactNode
  /** 'marca' = neutro com ícone vermelho; 'alerta' = pede atenção. Outros valores antigos equivalem a 'marca'. */
  tom?: 'marca' | 'alerta' | 'ambar' | 'rosa' | 'indigo'
  tendencia?: ReactNode; grafico?: ReactNode
}) {
  const alerta = tom === 'alerta' || tom === 'rosa'
  return (
    <Cartao className="group relative flex flex-col overflow-hidden p-4 transition-shadow duration-200 hover:shadow-cartao-hover sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="sobrescrito">{rotulo}</p>
        {icone && (
          <span className={clsx('grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset transition-colors [&>svg]:size-4',
            alerta ? 'bg-perigo/10 text-perigo ring-perigo/20' : 'bg-elevada text-tinta-fraca ring-borda group-hover:text-marca')}>{icone}</span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <p className="num numero-destaque text-[28px] leading-none sm:text-[34px]">{valor}</p>
        {tendencia}
      </div>
      {detalhe && <p className="mt-2 text-xs leading-relaxed text-tinta-fraca sm:text-[13px]">{detalhe}</p>}
      {grafico && <div className="-mx-1 mt-3 h-10">{grafico}</div>}
    </Cartao>
  )
}
