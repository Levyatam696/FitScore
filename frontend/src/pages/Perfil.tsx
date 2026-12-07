import { KeyRound, LogOut, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Alerta, Avatar, Botao, CabecalhoPagina, Campo, Cartao, Confirmar, Selo } from '../components/ui'
import { useSessao } from '../contexto'
import { api, ErroRede } from '../lib/api'
import { useInstituicoes } from '../lib/dados'
import { dataHora, ROTULO_PAPEL } from '../lib/formato'

export default function Perfil() {
  const { usuario, entrar, sair } = useSessao()
  const navegar = useNavigate()
  const insts = useInstituicoes()
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [repetir, setRepetir] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [pendentesSair, setPendentesSair] = useState<number | null>(null)

  if (!usuario) return null
  const fraca = nova && (nova.length < 10 || !/[A-Za-z]/.test(nova) || !/\d/.test(nova))

  async function trocar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    if (fraca) return setErro('A nova senha precisa de pelo menos 10 caracteres, com letras e números.')
    if (nova !== repetir) return setErro('As senhas não conferem.')
    setEnviando(true)
    try {
      await api.post('/api/auth/trocar-senha', { senha_atual: atual, nova_senha: nova })
      await entrar(usuario!.email, nova) // a troca encerra as sessões; entra de novo neste aparelho
      setAtual(''); setNova(''); setRepetir('')
      toast.success('Senha alterada. As sessões em outros aparelhos foram encerradas.')
    } catch (err) {
      setErro(err instanceof ErroRede ? 'Trocar a senha precisa de conexão com o servidor.' : (err as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  async function fazerLogout(forcar = false) {
    const r = await sair(forcar)
    if (r?.pendentes) setPendentesSair(r.pendentes)
    else navegar('/entrar', { replace: true })
  }

  return (
    <div className="animar-entrada mx-auto max-w-2xl">
      <CabecalhoPagina titulo="Meu perfil" />
      <Cartao className="flex items-center gap-4 p-5">
        <Avatar nome={usuario.nome} tamanho="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">{usuario.nome}</p>
          <p className="truncate text-sm text-tinta-suave">{usuario.email}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <Selo tom={usuario.papel === 'admin' ? 'marca' : 'neutro'}>{ROTULO_PAPEL[usuario.papel]}</Selo>
            {usuario.ultimo_login && <Selo>Último acesso: {dataHora(usuario.ultimo_login)}</Selo>}
          </div>
        </div>
      </Cartao>

      {usuario.papel === 'avaliador' && (
        <Cartao className="mt-5 p-5">
          <h2 className="font-semibold">Instituições com acesso</h2>
          <p className="mt-1 text-sm text-tinta-suave">{insts?.length ? insts.map(i => i.nome).join(', ') : 'Nenhuma ainda. Ao cadastrar uma instituição, você passa a ter acesso a ela.'}</p>
        </Cartao>
      )}

      <Cartao className="mt-5 p-5">
        <div className="flex items-center gap-2"><KeyRound className="size-5 text-marca-texto" /><h2 className="font-semibold">Trocar senha</h2></div>
        <form className="mt-4 space-y-4" onSubmit={trocar} noValidate>
          <Campo rotulo="Senha atual" type="password" autoComplete="current-password" value={atual} onChange={e => setAtual(e.target.value)} />
          <Campo rotulo="Nova senha" type="password" autoComplete="new-password" value={nova} onChange={e => setNova(e.target.value)}
            dica="Mínimo de 10 caracteres, com letras e números." erro={fraca ? 'Senha fraca.' : null} />
          <Campo rotulo="Repita a nova senha" type="password" autoComplete="new-password" value={repetir} onChange={e => setRepetir(e.target.value)}
            erro={repetir && repetir !== nova ? 'As senhas não conferem.' : null} />
          {erro && <Alerta tom="perigo">{erro}</Alerta>}
          <Botao type="submit" carregando={enviando} disabled={!atual || !nova || !repetir}>Alterar senha</Botao>
        </form>
      </Cartao>

      <Cartao className="mt-5 p-5">
        <div className="flex items-center gap-2"><ShieldCheck className="size-5 text-marca-texto" /><h2 className="font-semibold">Privacidade neste aparelho</h2></div>
        <p className="mt-2 text-sm text-tinta-suave">
          {usuario.papel === 'aluno'
            ? 'Seus resultados são consultados direto no servidor da escola; este aparelho guarda apenas a sessão. Em aparelhos compartilhados, sempre saia ao terminar.'
            : 'Para funcionar sem internet, o FitScore guarda neste navegador os dados dos alunos das suas instituições. Ao sair, esses dados são apagados do aparelho (depois de enviados ao servidor). Em aparelhos compartilhados, sempre saia ao terminar.'}
        </p>
        <Botao variante="secundario" className="mt-4" icone={<LogOut className="size-4" />} onClick={() => fazerLogout()}>Sair e limpar dados do aparelho</Botao>
      </Cartao>

      <Confirmar aberto={pendentesSair !== null} aoFechar={() => setPendentesSair(null)} perigo textoConfirmar="Sair e perder alterações"
        titulo="Há alterações não enviadas"
        mensagem={<>{pendentesSair} alteração(ões) ainda não chegaram ao servidor. Se sair agora, elas serão <b>perdidas</b>. Conecte-se à internet e sincronize antes de sair.</>}
        aoConfirmar={() => fazerLogout(true)} />
    </div>
  )
}
