import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { Logo } from '../components/Marca'
import { Alerta, Botao, Campo, Selecao } from '../components/ui'
import { useSessao } from '../contexto'
import { ErroApi, ErroRede } from '../lib/api'
import { TIPOS_INSTITUICAO } from '../lib/formato'
import type { TipoInstituicao } from '../lib/tipos'

/**
 * Conta individual ou profissional (personal trainer, academia, assessoria, clínica…): cria o usuário avaliador
 * e uma organização própria, isolada das demais. Não precisa de aprovação porque não dá acesso a dados de ninguém.
 */
export default function CriarContaProfissional() {
  const { sessao, cadastrarProfissional } = useSessao()
  const navegar = useNavigate()
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [tipo, setTipo] = useState<TipoInstituicao>('pessoal')
  const [organizacao, setOrganizacao] = useState('')
  const [senha, setSenha] = useState('')
  const [repetir, setRepetir] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  if (sessao) return <Navigate to="/" replace />

  const pessoal = tipo === 'pessoal'
  const nomeOrganizacao = organizacao.trim() || (pessoal && nome.trim() ? `Avaliações de ${nome.trim()}` : '')
  const fraca = !!senha && (senha.length < 10 || !/[A-Za-z]/.test(senha) || !/\d/.test(senha))
  const completo = nome.trim().length >= 3 && email.trim() && nomeOrganizacao.length >= 2 && senha && !fraca && senha === repetir

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    if (senha !== repetir) return setErro('As senhas não conferem.')
    setEnviando(true)
    try {
      await cadastrarProfissional({ nome: nome.trim(), email: email.trim(), senha, organizacao_nome: nomeOrganizacao, organizacao_tipo: tipo })
      navegar('/', { replace: true })
    } catch (err) {
      if (err instanceof ErroRede) setErro('Sem conexão com o servidor. O cadastro precisa de internet.')
      else if (err instanceof ErroApi || err instanceof Error) setErro(err.message)
    } finally {
      setEnviando(false)
    }
  }

  const tipos = (Object.entries(TIPOS_INSTITUICAO) as [TipoInstituicao, string][]).filter(([t]) => t !== 'escola')

  return (
    <div className="flex min-h-dvh items-start justify-center px-5 py-10 sm:items-center">
      <div className="w-full max-w-md">
        <Link to="/entrar" className="mb-6 inline-flex items-center gap-1 text-sm text-tinta-suave hover:text-tinta movel:-ml-1 movel:min-h-10 movel:pl-1 movel:pr-2"><ArrowLeft className="size-4" />Voltar para entrar</Link>
        <div className="mb-6 flex items-center gap-3">
          <Logo className="size-10" />
          <span className="text-xl font-bold tracking-tight">FitScore</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Criar conta individual ou profissional</h1>
        <p className="mt-1 text-[15px] text-tinta-suave">
          Para quem avalia a si mesmo ou os próprios clientes e atletas. A conta recebe uma organização própria:
          os cadastros e avaliações dela ficam isolados das demais contas.
        </p>
        <form className="mt-8 space-y-4" onSubmit={enviar} noValidate>
          <Campo rotulo="Nome completo" value={nome} onChange={e => setNome(e.target.value)} maxLength={120} autoComplete="name" required autoFocus />
          <Campo rotulo="E-mail" type="email" autoComplete="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} required />
          <Selecao rotulo="Modo de uso" value={tipo} onChange={e => setTipo(e.target.value as TipoInstituicao)}>
            {tipos.map(([t, r]) => <option key={t} value={t}>{t === 'pessoal' ? 'Uso individual / profissional autônomo' : r}</option>)}
          </Selecao>
          <Campo rotulo={pessoal ? 'Nome do espaço de trabalho (opcional)' : 'Nome da organização'} value={organizacao}
            onChange={e => setOrganizacao(e.target.value)} maxLength={160} required={!pessoal}
            placeholder={pessoal && nome.trim() ? `Avaliações de ${nome.trim()}` : undefined} />
          <Campo rotulo="Senha" type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} required
            dica="Mínimo de 10 caracteres, com letras e números." erro={fraca ? 'Senha fraca.' : null} />
          <Campo rotulo="Repita a senha" type="password" autoComplete="new-password" value={repetir} onChange={e => setRepetir(e.target.value)} required
            erro={repetir && repetir !== senha ? 'As senhas não conferem.' : null} />
          {erro && <Alerta tom="perigo">{erro}</Alerta>}
          <Botao type="submit" tamanho="lg" className="w-full" carregando={enviando} disabled={!completo}>Criar conta</Botao>
        </form>
        <p className="mt-6 text-xs leading-relaxed text-tinta-fraca">
          Você será responsável pelos dados das pessoas que cadastrar (LGPD): registre apenas o necessário e obtenha o consentimento
          delas — ou dos responsáveis, no caso de menores de idade. Para entrar na equipe de uma escola ou instituição já cadastrada,
          use <Link to="/criar-conta/professor" className="text-marca-texto underline">conta de professor/avaliador</Link>, que depende de aprovação.
        </p>
      </div>
    </div>
  )
}
