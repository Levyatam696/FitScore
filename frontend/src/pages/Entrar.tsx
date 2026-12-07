import { Activity, ArrowRight, ClipboardCheck, CloudOff, LineChart } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { Marca } from '../components/Marca'
import { Alerta, Botao, Campo } from '../components/ui'
import { useSessao } from '../contexto'
import { ErroApi, ErroRede } from '../lib/api'

export default function Entrar() {
  const { sessao, entrar } = useSessao()
  const navegar = useNavigate()
  const local = useLocation()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  if (sessao) return <Navigate to="/" replace />

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      await entrar(email.trim(), senha)
      navegar((local.state as { de?: string } | null)?.de ?? '/', { replace: true })
    } catch (err) {
      if (err instanceof ErroRede) setErro('Sem conexão com o servidor. O primeiro acesso em cada aparelho precisa de internet; depois disso o FitScore funciona offline.')
      else if (err instanceof ErroApi || err instanceof Error) setErro(err.message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="grid min-h-dvh bg-fundo lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden border-r border-white/[0.06] p-12 xl:p-16 lg:flex lg:flex-col">
        {/* textura técnica: grade fina que some nas bordas */}
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:linear-gradient(rgb(255_255_255/0.035)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.035)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_30%_40%,black,transparent_75%)]" />
        <div aria-hidden className="pointer-events-none absolute -left-40 top-1/3 size-[520px] rounded-full bg-marca/[0.13] blur-[120px]" />
        {/* linha de desempenho decorativa (sem dados) */}
        <svg aria-hidden viewBox="0 0 600 160" className="pointer-events-none absolute right-0 top-24 h-40 w-[78%] opacity-60" preserveAspectRatio="none">
          <defs>
            <linearGradient id="linha-hero" x1="0" x2="1"><stop offset="0" stopColor="#E10620" stopOpacity="0" /><stop offset=".35" stopColor="#E10620" stopOpacity=".9" /><stop offset="1" stopColor="#E10620" stopOpacity=".2" /></linearGradient>
          </defs>
          <path d="M0 120 C60 118 90 104 130 108 S200 132 240 112 290 60 330 70 400 104 440 82 520 30 600 22" fill="none" stroke="url(#linha-hero)" strokeWidth="2" />
        </svg>

        <div className="relative"><Marca /></div>

        <div className="relative mt-auto max-w-xl">
          <p className="sobrescrito text-marca-texto">Plataforma de avaliação física</p>
          <h1 className="mt-4 text-[44px] font-semibold leading-[1.05] tracking-[-0.035em] text-white xl:text-[52px]">
            Do registro ao relatório,<br />com <span className="text-marca">precisão</span>.
          </h1>
          <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-tinta-suave">
            Para escolas, academias, personal trainers, equipes, clínicas e uso individual: registre medidas e testes, veja as
            classificações do protocolo escolhido e acompanhe a evolução de cada pessoa — mesmo sem internet.
          </p>
          <ul className="mt-10 grid grid-cols-2 border-t border-white/[0.07]">
            {[
              [<ClipboardCheck key="a" />, 'Protocolos', 'PROESP-Br, adultos (OMS) e registro livre'],
              [<Activity key="b" />, 'Classificação automática', 'Com a fonte de cada critério citada'],
              [<LineChart key="c" />, 'Evolução', 'Histórico, gráficos e comparação'],
              [<CloudOff key="d" />, 'Offline', 'Registra sem internet e sincroniza depois'],
            ].map(([ic, t, d], i) => (
              <li key={i} className={`flex items-start gap-3 py-5 ${i % 2 === 0 ? 'pr-6' : 'border-l border-white/[0.07] pl-6'} ${i > 1 ? 'border-t border-white/[0.07]' : ''}`}>
                <span className="mt-0.5 text-marca [&>svg]:size-[18px]">{ic}</span>
                <span><span className="block text-[14px] font-semibold text-tinta">{t}</span><span className="mt-0.5 block text-[13px] leading-snug text-tinta-fraca">{d}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-10 text-xs leading-relaxed text-tinta-fraca">Critérios de cada protocolo com a fonte documentada — PROESP-Br 5ª ed. (UFRGS, 2021); OMS e Ashwell &amp; Gibson (2016) para adultos.</p>
      </section>

      <section className="relative flex items-center justify-center px-5 py-12 sm:px-8">
        <div aria-hidden className="pointer-events-none absolute right-0 top-0 size-80 rounded-full bg-marca/[0.06] blur-[100px] lg:hidden" />
        <div className="animar-entrada relative w-full max-w-[400px]">
          <div className="mb-10 lg:hidden"><Marca /></div>
          <h2 className="text-[28px] font-semibold tracking-[-0.03em]">Entrar</h2>
          <p className="mt-1.5 text-[15px] text-tinta-suave">Use seu e-mail e sua senha.</p>
          <form className="mt-8 space-y-4" onSubmit={enviar} noValidate>
            <Campo rotulo="E-mail" type="email" autoComplete="username" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus />
            <Campo rotulo="Senha" type="password" autoComplete="current-password" value={senha} onChange={e => setSenha(e.target.value)} required />
            {erro && <Alerta tom="perigo">{erro}</Alerta>}
            <Botao type="submit" tamanho="lg" className="w-full" carregando={enviando} disabled={!email || !senha}>Entrar</Botao>
          </form>

          <div className="mt-10">
            <p className="sobrescrito flex items-center gap-3 after:h-px after:flex-1 after:bg-white/[0.07]">Não tem conta?</p>
            <div className="mt-4 grid gap-2">
              <Link to="/criar-conta/profissional" className="group flex items-center justify-between rounded-[var(--radius-controle)] bg-superficie px-4 py-3 text-sm font-medium text-tinta shadow-cartao transition hover:bg-elevada">
                Uso individual ou profissional
                <ArrowRight className="size-4 text-tinta-fraca transition group-hover:translate-x-0.5 group-hover:text-marca" />
              </Link>
              <div className="grid grid-cols-2 gap-2">
                <Link to="/criar-conta/professor" className="rounded-[var(--radius-controle)] px-3 py-2.5 text-center text-sm font-medium text-tinta-suave ring-1 ring-inset ring-borda-forte transition hover:bg-white/[0.03] hover:text-tinta">Sou professor</Link>
                <Link to="/criar-conta" className="rounded-[var(--radius-controle)] px-3 py-2.5 text-center text-sm font-medium text-tinta-suave ring-1 ring-inset ring-borda-forte transition hover:bg-white/[0.03] hover:text-tinta">Sou aluno</Link>
              </div>
            </div>
          </div>
          <p className="mt-10 text-xs leading-relaxed text-tinta-fraca">
            Este sistema trata dados pessoais, inclusive de crianças e adolescentes. Cada organização só enxerga os próprios cadastros;
            contas de professor só funcionam depois da aprovação do administrador da instituição; alunos veem somente os próprios
            resultados. Os acessos são registrados para fins de auditoria (LGPD).
          </p>
        </div>
      </section>
    </div>
  )
}
