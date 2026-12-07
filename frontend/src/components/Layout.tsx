import { clsx } from 'clsx'
import {
  BookOpen, Building2, ClipboardList, Cloud, FileClock, LayoutDashboard, LogOut, Menu, MoreHorizontal, Plus, Settings2,
  ShieldCheck, Table2, UserCog, UserRound, Users, X,
} from 'lucide-react'
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useContagensFila, useEstadoSync, useSessao } from '../contexto'
import { api } from '../lib/api'
import { db } from '../lib/db'
import type { Usuario } from '../lib/tipos'
import { ROTULO_PAPEL } from '../lib/formato'
import { Marca } from './Marca'
import { IndicadorSync } from './IndicadorSync'
import { Avatar, Botao, Campo, Carregando, Confirmar, Dialogo } from './ui'

interface Item { para: string; rotulo: string; curto?: string; icone: ReactNode; fim?: boolean; contador?: number }

function Navegacao({ itens, aoNavegar }: { itens: Item[]; aoNavegar?: () => void }) {
  return (
    <ul className="space-y-0.5">
      {itens.map(i => (
        <li key={i.para}>
          <NavLink
            to={i.para}
            end={i.fim}
            onClick={aoNavegar}
            className={({ isActive }) => clsx(
              'group relative flex h-9 items-center gap-3 rounded-lg px-3 text-[13.5px] font-medium transition-colors duration-150 movel:h-11 movel:text-[15px]',
              isActive ? 'bg-white/[0.06] text-white' : 'text-tinta-fraca hover:bg-white/[0.035] hover:text-tinta',
            )}
          >
            {({ isActive }) => (<>
              <span aria-hidden className={clsx('absolute -left-3 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-marca transition-opacity duration-200', isActive ? 'opacity-100' : 'opacity-0')} />
              <span className={clsx('transition-colors [&>svg]:size-[17px] [&>svg]:stroke-[1.9]', isActive ? 'text-marca' : 'text-tinta-fraca group-hover:text-tinta-suave')}>{i.icone}</span>
              <span className="flex-1 truncate">{i.rotulo}</span>
              {!!i.contador && <span className="num min-w-5 rounded-md bg-marca px-1.5 text-center text-[11px] font-bold leading-5 text-white">{i.contador}</span>}
            </>)}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

function ReentrarDialogo({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const { usuario, entrar } = useSessao()
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  return (
    <Dialogo aberto={aberto} aoFechar={aoFechar} titulo="Entrar novamente" largura="max-w-sm" acoes={<>
      <Botao variante="secundario" onClick={aoFechar}>Agora não</Botao>
      <Botao form="reentrar" type="submit" carregando={enviando}>Entrar e sincronizar</Botao>
    </>}>
      <form id="reentrar" className="space-y-4" onSubmit={async e => {
        e.preventDefault()
        setEnviando(true)
        setErro(null)
        try {
          await entrar(usuario!.email, senha)
          setSenha('')
          aoFechar()
          toast.success('Sessão renovada. Sincronizando…')
        } catch (err) {
          setErro(err instanceof Error ? err.message : 'Não foi possível entrar.')
        } finally {
          setEnviando(false)
        }
      }}>
        <p className="text-sm text-tinta-suave">Sua sessão expirou. Os registros feitos continuam salvos neste aparelho e serão enviados assim que você entrar.</p>
        <Campo rotulo="E-mail" value={usuario?.email ?? ''} disabled />
        <Campo rotulo="Senha" type="password" autoComplete="current-password" value={senha} onChange={e => setSenha(e.target.value)} erro={erro} autoFocus required />
      </form>
    </Dialogo>
  )
}

export function Layout() {
  const { usuario, sair, ehAdmin } = useSessao()
  const est = useEstadoSync()
  const contagens = useContagensFila()
  const [menuAberto, setMenuAberto] = useState(false)
  const [reentrar, setReentrar] = useState(false)
  const [confirmarSaida, setConfirmarSaida] = useState<number | null>(null)
  const navegar = useNavigate()
  const local = useLocation()
  const { needRefresh: [atualizar], updateServiceWorker } = useRegisterSW()

  useEffect(() => setMenuAberto(false), [local.pathname])

  // Administrador: quantos professores se cadastraram e aguardam aprovação (contador no menu "Usuários").
  // Conferido ao trocar de tela, quando há conexão; offline o contador simplesmente não aparece.
  const [pedidos, setPedidos] = useState(0)
  useEffect(() => {
    if (!ehAdmin || !navigator.onLine) return
    let vivo = true
    api.get<Usuario[]>('/api/usuarios')
      .then(us => vivo && setPedidos(us.filter(u => u.aguardando_aprovacao).length))
      .catch(() => { /* sem conexão ou sessão expirada: o aviso de sessão já cobre */ })
    return () => { vivo = false }
  }, [ehAdmin, local.pathname])

  // Gravações são locais e imediatas; se o servidor recusar uma delas depois (validação, duplicidade,
  // conflito com outro aparelho), avisa na hora em vez de só marcar o contador do menu.
  const problemas = contagens.erros + contagens.conflitos
  const problemasAntes = useRef(0)
  useEffect(() => {
    if (problemas > problemasAntes.current) {
      void db.fila.where('estado').anyOf('erro', 'conflito').toArray().then(lista => {
        const ultimo = lista.sort((a, b) => (b.ordem ?? 0) - (a.ordem ?? 0))[0]
        toast.error(problemas === 1 ? 'Uma alteração não foi aceita pelo servidor.' : `${problemas} alterações não foram aceitas pelo servidor.`, {
          id: 'sync-problemas',
          description: ultimo ? `${ultimo.rotulo}: ${ultimo.erro ?? 'conflito de edição'}` : undefined,
          duration: 12_000,
          action: { label: 'Resolver', onClick: () => navegar('/sincronizacao') },
        })
      })
    }
    problemasAntes.current = problemas
  }, [problemas, navegar])
  useEffect(() => {
    if (atualizar) toast('Nova versão do FitScore disponível.', { duration: Infinity, action: { label: 'Atualizar', onClick: () => updateServiceWorker(true) } })
  }, [atualizar, updateServiceWorker])

  const principais: Item[] = [
    { para: '/', rotulo: 'Painel', icone: <LayoutDashboard />, fim: true },
    { para: '/alunos', rotulo: 'Pessoas avaliadas', curto: 'Pessoas', icone: <Users /> },
    { para: '/avaliacoes', rotulo: 'Avaliações', icone: <ClipboardList /> },
    { para: '/instituicoes', rotulo: 'Organizações', icone: <Building2 /> },
  ]
  const apoio: Item[] = [
    { para: '/orientacoes', rotulo: 'Orientações dos testes', icone: <BookOpen /> },
    { para: '/referencias', rotulo: 'Tabelas de referência', icone: <Table2 /> },
    { para: '/sincronizacao', rotulo: 'Sincronização', icone: <Cloud />, contador: contagens.erros + contagens.conflitos },
  ]
  const admin: Item[] = [
    { para: '/admin/usuarios', rotulo: 'Usuários', icone: <UserCog />, contador: pedidos },
    { para: '/admin/auditoria', rotulo: 'Auditoria', icone: <FileClock /> },
    { para: '/admin/sistema', rotulo: 'Sistema e backups', icone: <Settings2 /> },
  ]
  // Seção atual, para o cabeçalho (desktop).
  const atual = [...principais, ...apoio, ...admin, { para: '/perfil', rotulo: 'Meu perfil', icone: <UserRound /> } as Item]
    .filter(i => (i.fim ? local.pathname === i.para : local.pathname.startsWith(i.para)))
    .sort((a, b) => b.para.length - a.para.length)[0]

  async function fazerSaida(forcar = false) {
    const r = await sair(forcar)
    if (r) setConfirmarSaida(r.pendentes)
    else navegar('/entrar')
  }

  const barraLateral = (
    <div className="flex h-full flex-col border-r border-white/[0.06] bg-fundo px-3 pb-3 pt-5 movel:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="px-2.5"><Marca /></div>
      <nav className="mt-9 flex-1 space-y-7 overflow-y-auto pr-0.5 movel:mt-7 movel:space-y-6 movel:overscroll-contain" aria-label="Navegação principal">
        <Navegacao itens={principais} />
        <div>
          <p className="sobrescrito mb-2 px-3">Recursos</p>
          <Navegacao itens={apoio} />
        </div>
        {ehAdmin && (
          <div>
            <p className="sobrescrito mb-2 flex items-center gap-1.5 px-3"><ShieldCheck className="size-3.5" />Administração</p>
            <Navegacao itens={admin} />
          </div>
        )}
      </nav>
      <div className="mt-4 rounded-xl bg-superficie p-1.5 shadow-cartao">
        <NavLink to="/perfil" className={({ isActive }) => clsx('flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-white/[0.04]', isActive && 'bg-white/[0.04]')}>
          <Avatar nome={usuario?.nome ?? '?'} tamanho="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-tinta">{usuario?.nome}</span>
            <span className="block text-[11.5px] text-tinta-fraca">{usuario ? ROTULO_PAPEL[usuario.papel] : ''}</span>
          </span>
        </NavLink>
        <button onClick={() => fazerSaida()} className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-tinta-fraca transition-colors hover:bg-white/[0.04] hover:text-tinta movel:min-h-11 movel:text-sm">
          <LogOut className="size-4" /> Sair
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-dvh lg:pl-[260px] print:pl-0">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-superficie focus:px-3 focus:py-2">Pular para o conteúdo</a>
      <aside className="sem-impressao fixed inset-y-0 left-0 z-30 hidden w-[260px] lg:block">{barraLateral}</aside>

      {menuAberto && (
        <div className="sem-impressao fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" onClick={() => setMenuAberto(false)} />
          <div className="animar-gaveta absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-flutuante">
            {barraLateral}
            <button className="absolute right-3 top-5 rounded-lg p-1.5 text-tinta-fraca transition hover:bg-white/[0.06] hover:text-tinta movel:right-2 movel:top-3.5 movel:p-2.5" onClick={() => setMenuAberto(false)} aria-label="Fechar menu"><X className="size-5" /></button>
          </div>
        </div>
      )}

      <header className="sem-impressao sticky top-0 z-20 border-b border-white/[0.06] bg-fundo/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:h-16 sm:px-6 lg:px-10">
          <button className="-ml-1.5 rounded-lg p-1.5 text-tinta-suave transition hover:bg-white/[0.06] hover:text-tinta lg:hidden movel:-ml-2.5 movel:p-2.5" onClick={() => setMenuAberto(true)} aria-label="Abrir menu"><Menu className="size-5" /></button>
          <span className="lg:hidden"><Marca compacta /></span>
          {atual && (
            <p className="hidden items-center gap-2 text-[13px] font-medium text-tinta-fraca lg:flex">
              <span className="text-tinta-fraca [&>svg]:size-4">{atual.icone}</span>
              <span className="text-tinta">{atual.rotulo}</span>
            </p>
          )}
          <div className="ml-auto flex items-center gap-2">
            <IndicadorSync compacto />
            <span className="hidden sm:block"><Botao tamanho="sm" icone={<Plus className="size-4" />} onClick={() => navegar('/avaliacoes/nova')}>Nova avaliação</Botao></span>
          </div>
        </div>
        {est.precisaLogin && (
          <div className="border-t border-aviso/20 bg-aviso/[0.07]">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm text-tinta sm:px-6 lg:px-10">
              <span className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-aviso" aria-hidden />Sua sessão expirou. Os dados estão salvos neste aparelho; entre novamente para sincronizar.</span>
              <Botao tamanho="sm" variante="secundario" onClick={() => setReentrar(true)}>Entrar novamente</Botao>
            </div>
          </div>
        )}
      </header>

      <main id="conteudo" className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:px-10 lg:pb-14 print:max-w-none print:p-0">
        <Suspense fallback={<Carregando />}>
          <Outlet />
        </Suspense>
      </main>

      <nav className="sem-impressao fixed inset-x-0 bottom-0 z-20 border-t border-white/[0.06] bg-superficie/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Navegação rápida">
        <div className="mx-auto grid max-w-md grid-cols-5 items-end px-2">
          {[principais[0], principais[1]].map(i => <ItemInferior key={i.para} item={i} />)}
          <div className="flex justify-center">
            <button onClick={() => navegar('/avaliacoes/nova')} className="-mt-5 grid size-14 place-items-center rounded-2xl bg-marca text-white shadow-[0_10px_28px_-8px_rgb(225_6_32/0.55),inset_0_1px_0_rgb(255_255_255/0.18)] transition-transform duration-150 hover:bg-marca-hover active:scale-95" aria-label="Nova avaliação">
              <Plus className="size-6" />
            </button>
          </div>
          <ItemInferior item={principais[2]} />
          <button onClick={() => setMenuAberto(true)} className="flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-medium text-tinta-fraca transition-colors hover:text-tinta">
            <MoreHorizontal className="size-5" /> Mais
          </button>
        </div>
      </nav>

      <ReentrarDialogo aberto={reentrar} aoFechar={() => setReentrar(false)} />
      <Confirmar
        aberto={confirmarSaida !== null}
        aoFechar={() => setConfirmarSaida(null)}
        perigo
        titulo="Há dados não sincronizados"
        textoConfirmar="Sair e descartar"
        aoConfirmar={() => { setConfirmarSaida(null); void fazerSaida(true) }}
        mensagem={<>Existem <b>{confirmarSaida}</b> alteração(ões) que ainda não chegaram ao servidor. Ao sair, os dados locais deste aparelho são apagados por segurança e essas alterações serão <b>perdidas</b>. Recomendamos conectar à internet e sincronizar antes.</>}
      />
    </div>
  )
}

function ItemInferior({ item }: { item: Item }) {
  return (
    <NavLink to={item.para} end={item.fim} className={({ isActive }) => clsx('relative flex flex-col items-center gap-1 py-2.5 text-[10.5px] font-medium transition-colors', isActive ? 'text-white' : 'text-tinta-fraca hover:text-tinta')}>
      {({ isActive }) => (<>
        <span aria-hidden className={clsx('absolute top-0 h-[2px] w-6 rounded-b-full bg-marca transition-opacity', isActive ? 'opacity-100' : 'opacity-0')} />
        <span className={clsx('[&>svg]:size-5', isActive && 'text-marca')}>{item.icone}</span>
        <span className="max-w-full truncate px-1 movel:px-0 movel:tracking-[-0.01em]">{item.curto ?? item.rotulo}</span>
      </>)}
    </NavLink>
  )
}
