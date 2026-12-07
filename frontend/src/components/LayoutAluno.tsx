import { clsx } from 'clsx'
import { LineChart, LogOut, UserRound } from 'lucide-react'
import { Suspense } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { useSessao } from '../contexto'
import { Marca } from './Marca'
import { Avatar, Carregando } from './ui'

/** Moldura da área do aluno: só "Meus resultados" e "Perfil" — nenhuma tela da equipe. */
export function LayoutAluno() {
  const { usuario, sair } = useSessao()
  const navegar = useNavigate()
  const link = ({ isActive }: { isActive: boolean }) => clsx(
    'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors [&>svg]:size-4 movel:min-h-10 movel:min-w-10 movel:justify-center',
    isActive ? 'bg-white/[0.07] text-white [&>svg]:text-marca' : 'text-tinta-fraca hover:bg-white/[0.04] hover:text-tinta',
  )
  return (
    <div className="min-h-dvh">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-superficie focus:px-3 focus:py-2">Pular para o conteúdo</a>
      <header className="sem-impressao sticky top-0 z-20 border-b border-white/[0.06] bg-fundo/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:h-16 sm:px-6">
          <Marca compacta />
          <nav className="ml-2 flex items-center gap-1 sm:ml-4" aria-label="Navegação do aluno">
            <NavLink to="/" end className={link}><LineChart /><span>Meus resultados</span></NavLink>
            <NavLink to="/perfil" className={link} aria-label="Perfil"><UserRound /><span className="hidden sm:inline">Perfil</span></NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-2 text-sm text-tinta-suave md:flex"><Avatar nome={usuario?.nome ?? '?'} tamanho="sm" />{usuario?.nome}</span>
            <button onClick={async () => { await sair(true); navegar('/entrar') }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-tinta-fraca transition-colors hover:bg-white/[0.04] hover:text-tinta movel:min-h-10 movel:min-w-10 movel:justify-center">
              <LogOut className="size-4" /><span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>
      <main id="conteudo" className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-8 print:max-w-none print:p-0">
        <Suspense fallback={<Carregando />}><Outlet /></Suspense>
      </main>
    </div>
  )
}
