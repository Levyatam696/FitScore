import { clsx } from 'clsx'
import { AlertTriangle, CloudOff, Loader2, RefreshCw, CheckCircle2, GitMerge } from 'lucide-react'
import { Link } from 'react-router'
import { useContagensFila, useEstadoSync } from '../contexto'
import { relativo } from '../lib/formato'

/** Mostra, em linguagem simples, se os dados estão salvos só no aparelho ou já no servidor. */
export function IndicadorSync({ compacto }: { compacto?: boolean }) {
  const est = useEstadoSync()
  const c = useContagensFila()
  let icone, texto, tom
  if (c.conflitos) { icone = <GitMerge className="size-4" />; texto = `${c.conflitos} conflito${c.conflitos > 1 ? 's' : ''}`; tom = 'aviso' }
  else if (c.erros) { icone = <AlertTriangle className="size-4" />; texto = `${c.erros} com erro`; tom = 'perigo' }
  else if (!est.online) { icone = <CloudOff className="size-4" />; texto = c.total ? `Offline · ${c.total} a enviar` : 'Offline'; tom = 'offline' }
  else if (est.executando) { icone = <Loader2 className="size-4 animate-spin" />; texto = 'Sincronizando…'; tom = 'neutro' }
  else if (est.precisaLogin) { icone = <AlertTriangle className="size-4" />; texto = 'Entre para sincronizar'; tom = 'aviso' }
  else if (c.total) { icone = <RefreshCw className="size-4" />; texto = `${c.total} a enviar`; tom = 'neutro' }
  else { icone = <CheckCircle2 className="size-4" />; texto = 'Sincronizado'; tom = 'ok' }
  const tons: Record<string, string> = {
    ok: 'bg-sucesso/[0.08] text-sucesso ring-sucesso/20',
    neutro: 'bg-elevada text-tinta-suave ring-borda-forte',
    offline: 'bg-white/[0.06] text-tinta ring-white/15',
    aviso: 'bg-aviso/10 text-aviso ring-aviso/25',
    perigo: 'bg-perigo/10 text-perigo ring-perigo/25',
  }
  return (
    <Link
      to="/sincronizacao"
      title={`Última sincronização: ${relativo(est.ultimaSync)}${est.ultimoErro ? ` — ${est.ultimoErro}` : ''}`}
      className={clsx('inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium ring-1 ring-inset transition-[filter,background-color] duration-150 hover:brightness-125 movel:h-10 movel:min-w-10 movel:justify-center', tons[tom])}
      aria-live="polite"
    >
      {icone}
      <span className={clsx(compacto && 'sr-only sm:not-sr-only')}>{texto}</span>
    </Link>
  )
}
