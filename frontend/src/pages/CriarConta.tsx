import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { Logo } from '../components/Marca'
import { Alerta, Botao, Campo } from '../components/ui'
import { useSessao } from '../contexto'
import { ErroApi, ErroRede } from '../lib/api'
import { hojeIso, idadeEm } from '../lib/calculos'

/** LGPD art. 14 + ECA art. 2º: criança = até 12 anos incompletos → a conta é criada pelo responsável. */
const IDADE_CONSENTIMENTO = 12

export default function CriarConta() {
  const { sessao, cadastrarAluno } = useSessao()
  const navegar = useNavigate()
  const [matricula, setMatricula] = useState('')
  const [nascimento, setNascimento] = useState('')
  const [responsavel, setResponsavel] = useState('')
  const [consentimento, setConsentimento] = useState(false)
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [repetir, setRepetir] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  if (sessao) return <Navigate to="/" replace />

  const hoje = hojeIso()
  const idade = nascimento && nascimento <= hoje ? idadeEm(nascimento, hoje) : null
  const precisaResponsavel = idade !== null && idade < IDADE_CONSENTIMENTO
  const fraca = !!senha && (senha.length < 10 || !/[A-Za-z]/.test(senha) || !/\d/.test(senha))
  const completo = matricula.trim() && idade !== null && email.trim() && senha && repetir && !fraca && senha === repetir
    && (!precisaResponsavel || (responsavel.trim().length >= 3 && consentimento))

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    if (senha !== repetir) return setErro('As senhas não conferem.')
    setEnviando(true)
    try {
      await cadastrarAluno({
        matricula: matricula.trim(), data_nascimento: nascimento, email: email.trim(), senha,
        ...(precisaResponsavel ? { responsavel_nome: responsavel.trim(), consentimento_responsavel: consentimento } : {}),
      })
      navegar('/', { replace: true })
    } catch (err) {
      if (err instanceof ErroRede) setErro('Sem conexão com o servidor. Criar a conta precisa de internet.')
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
        <h1 className="text-2xl font-semibold tracking-tight">Criar conta de aluno</h1>
        <p className="mt-1 text-[15px] text-tinta-suave">
          Para consultar seus resultados das avaliações físicas. Use a matrícula e a data de nascimento que estão no cadastro da escola.
        </p>

        <form className="mt-8 space-y-4" onSubmit={enviar} noValidate>
          <Campo rotulo="Matrícula" value={matricula} onChange={e => setMatricula(e.target.value)} maxLength={40} autoComplete="off" required autoFocus />
          <Campo rotulo="Data de nascimento do aluno" type="date" max={hoje} value={nascimento} onChange={e => setNascimento(e.target.value)} required />

          {precisaResponsavel && (
            <div className="space-y-4 rounded-2xl bg-marca/10 p-4 ring-1 ring-marca/30">
              <p className="flex items-start gap-2 text-sm text-marca-texto">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                O aluno tem menos de 12 anos: a conta deve ser criada pelo pai, mãe ou responsável legal (LGPD, art. 14).
              </p>
              <Campo rotulo="Nome do responsável" value={responsavel} onChange={e => setResponsavel(e.target.value)} maxLength={120} autoComplete="name" />
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-marca" checked={consentimento} onChange={e => setConsentimento(e.target.checked)} />
                <span>
                  Sou pai, mãe ou responsável legal por este aluno e autorizo a criação desta conta e o uso do e-mail informado
                  para consultar os resultados das avaliações físicas dele.
                </span>
              </label>
            </div>
          )}

          <Campo rotulo="E-mail" type="email" autoComplete="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} required
            dica={precisaResponsavel ? 'Pode ser o e-mail do responsável. Ele será usado para entrar.' : 'Será usado para entrar.'} />
          <Campo rotulo="Senha" type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} required
            dica="Mínimo de 10 caracteres, com letras e números." erro={fraca ? 'Senha fraca.' : null} />
          <Campo rotulo="Repita a senha" type="password" autoComplete="new-password" value={repetir} onChange={e => setRepetir(e.target.value)} required
            erro={repetir && repetir !== senha ? 'As senhas não conferem.' : null} />
          {erro && <Alerta tom="perigo">{erro}</Alerta>}
          <Botao type="submit" tamanho="lg" className="w-full" carregando={enviando} disabled={!completo}>Criar conta</Botao>
        </form>
        <p className="mt-6 text-center text-xs leading-relaxed text-tinta-fraca">
          A conta de aluno só mostra os resultados do próprio aluno e não permite alterar nada. Não encontrou seu cadastro? Fale com o professor de Educação Física.
        </p>
        <p className="mt-3 text-center text-sm text-tinta-suave">
          É professor? <Link to="/criar-conta/professor" className="font-medium text-marca-texto underline-offset-2 hover:underline">Criar conta de professor</Link>
        </p>
      </div>
    </div>
  )
}
