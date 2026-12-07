import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { Logo } from '../components/Marca'
import { Alerta, AreaTexto, Botao, Campo } from '../components/ui'
import { useSessao } from '../contexto'
import { ErroApi, ErroRede, requisicao } from '../lib/api'

/** Pedido de conta de professor: fica aguardando a aprovação do administrador, que escolhe as instituições. */
export default function CriarContaProfessor() {
  const { sessao } = useSessao()
  const navegar = useNavigate()
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [solicitacao, setSolicitacao] = useState('')
  const [senha, setSenha] = useState('')
  const [repetir, setRepetir] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState(false)

  if (sessao) return <Navigate to="/" replace />

  const fraca = !!senha && (senha.length < 10 || !/[A-Za-z]/.test(senha) || !/\d/.test(senha))
  const completo = nome.trim().length >= 3 && email.trim() && solicitacao.trim().length >= 3 && senha && !fraca && senha === repetir

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    if (senha !== repetir) return setErro('As senhas não conferem.')
    setEnviando(true)
    try {
      await requisicao('/api/auth/cadastro-professor', {
        method: 'POST', semToken: true, corpo: { nome: nome.trim(), email: email.trim(), senha, solicitacao: solicitacao.trim() },
      })
      setEnviado(true)
    } catch (err) {
      if (err instanceof ErroRede) setErro('Sem conexão com o servidor. O cadastro precisa de internet.')
      else if (err instanceof ErroApi || err instanceof Error) setErro(err.message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-start justify-center px-5 py-10 sm:items-center">
      <div className="w-full max-w-md">
        <Link to="/entrar" className="mb-6 inline-flex items-center gap-1 text-sm text-tinta-suave hover:text-tinta movel:-ml-1 movel:min-h-10 movel:pl-1 movel:pr-2"><ArrowLeft className="size-4" />Voltar para entrar</Link>
        <div className="mb-6 flex items-center gap-3">
          <Logo className="size-10" />
          <span className="text-xl font-bold tracking-tight">FitScore</span>
        </div>

        {enviado ? (
          <div className="animar-entrada">
            <CheckCircle2 className="size-10 text-sucesso" />
            <h1 className="mt-3 text-2xl font-semibold tracking-tight">Cadastro enviado</h1>
            <p className="mt-2 text-[15px] text-tinta-suave">
              O administrador da escola precisa aprovar o seu acesso e indicar as instituições em que você vai avaliar.
              Depois disso, é só entrar com <b>{email.trim()}</b> e a senha que você escolheu.
            </p>
            <Botao className="mt-6 w-full" tamanho="lg" onClick={() => navegar('/entrar')}>Ir para a tela de entrada</Botao>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Criar conta de professor</h1>
            <p className="mt-1 text-[15px] text-tinta-suave">
              Para registrar avaliações. Por segurança dos dados dos alunos, o acesso só é liberado depois que o administrador da escola aprovar.
            </p>
            <form className="mt-8 space-y-4" onSubmit={enviar} noValidate>
              <Campo rotulo="Nome completo" value={nome} onChange={e => setNome(e.target.value)} maxLength={120} autoComplete="name" required autoFocus />
              <Campo rotulo="E-mail" type="email" autoComplete="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} required />
              <AreaTexto rotulo="Escola e função" value={solicitacao} onChange={e => setSolicitacao(e.target.value)} maxLength={300} rows={2}
                dica="Ex.: Escola Municipal Exemplo — professor(a) de Educação Física. Ajuda o administrador a liberar as turmas certas." />
              <Campo rotulo="Senha" type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} required
                dica="Mínimo de 10 caracteres, com letras e números." erro={fraca ? 'Senha fraca.' : null} />
              <Campo rotulo="Repita a senha" type="password" autoComplete="new-password" value={repetir} onChange={e => setRepetir(e.target.value)} required
                erro={repetir && repetir !== senha ? 'As senhas não conferem.' : null} />
              {erro && <Alerta tom="perigo">{erro}</Alerta>}
              <Botao type="submit" tamanho="lg" className="w-full" carregando={enviando} disabled={!completo}>Enviar cadastro</Botao>
            </form>
            <p className="mt-6 text-center text-sm text-tinta-suave">
              É aluno? <Link to="/criar-conta" className="font-medium text-marca-texto underline-offset-2 hover:underline">Criar conta de aluno</Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}
