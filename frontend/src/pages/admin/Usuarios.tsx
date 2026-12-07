import { Pencil, Plus, UserCheck, UserCog } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Alerta, Avatar, Botao, CabecalhoPagina, Campo, Carregando, Cartao, Confirmar, Dialogo, Interruptor, Selecao, Selo, Vazio } from '../../components/ui'
import { useSessao } from '../../contexto'
import { api, ErroRede } from '../../lib/api'
import { useInstituicoes } from '../../lib/dados'
import { dataHora, ROTULO_PAPEL } from '../../lib/formato'
import type { Papel, Usuario } from '../../lib/tipos'

export default function AdminUsuarios() {
  const [usuarios, setUsuarios] = useState<Usuario[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [editando, setEditando] = useState<Usuario | 'novo' | null>(null)
  const insts = useInstituicoes()
  const { usuario: eu } = useSessao()

  const carregar = useCallback(() => {
    api.get<Usuario[]>('/api/usuarios').then(u => { setUsuarios(u); setErro(null) })
      .catch(e => setErro(e instanceof ErroRede ? 'A gestão de usuários precisa de conexão com o servidor.' : (e as Error).message))
  }, [])
  useEffect(carregar, [carregar])

  const nomeInst = (id: string) => insts?.find(i => i.id === id)?.nome ?? 'Instituição'

  return (
    <div className="animar-entrada">
      <CabecalhoPagina titulo="Usuários" subtitulo="Quem pode acessar o FitScore e quais instituições cada avaliador enxerga. Professores que se cadastram sozinhos aparecem no topo, aguardando aprovação. Contas de aluno são criadas pelos próprios alunos (ou responsáveis) e só veem os próprios resultados."
        acoes={<Botao icone={<Plus className="size-4" />} onClick={() => setEditando('novo')} disabled={!usuarios}>Novo usuário</Botao>} />
      {erro && <Alerta tom="aviso" className="mb-4" acao={<Botao tamanho="sm" variante="secundario" onClick={carregar}>Tentar de novo</Botao>}>{erro}</Alerta>}
      {!usuarios && !erro && <Carregando />}
      {usuarios && (
        <Cartao>
          {usuarios.length ? (
            <ul className="divide-y divide-borda">
              {usuarios.map(u => (
                <li key={u.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar nome={u.nome} />
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {u.nome}
                        <Selo tom={u.papel === 'admin' ? 'marca' : u.papel === 'aluno' ? 'info' : 'neutro'}>{ROTULO_PAPEL[u.papel]}</Selo>
                        {u.aguardando_aprovacao ? <Selo tom="aviso">Aguardando aprovação</Selo> : !u.ativo && <Selo tom="perigo">Inativo</Selo>}
                        {u.id === eu?.id && <Selo tom="info">Você</Selo>}
                      </p>
                      <p className="truncate text-[13px] text-tinta-fraca movel:whitespace-normal movel:break-words">
                        {u.email} · {u.aguardando_aprovacao
                          ? `pedido em ${u.criado_em ? dataHora(u.criado_em) : '—'}`
                          : `último acesso: ${(u.ultimo_acesso ?? u.ultimo_login) ? dataHora((u.ultimo_acesso ?? u.ultimo_login)!) : 'nunca'}`}
                      </p>
                      {u.aguardando_aprovacao && u.solicitacao && <p className="text-[13px] text-tinta-suave">“{u.solicitacao}”</p>}
                      {u.papel === 'avaliador' && !u.aguardando_aprovacao && (
                        <p className="truncate text-[13px] text-tinta-suave">{u.instituicoes.length ? u.instituicoes.map(nomeInst).join(', ') : 'Sem instituições vinculadas'}</p>
                      )}
                    </div>
                  </div>
                  {u.aguardando_aprovacao
                    ? <Botao tamanho="sm" icone={<UserCheck className="size-3.5" />} onClick={() => setEditando(u)}>Analisar pedido</Botao>
                    : <Botao variante="secundario" tamanho="sm" icone={<Pencil className="size-3.5" />} onClick={() => setEditando(u)}>Editar</Botao>}
                </li>
              ))}
            </ul>
          ) : <Vazio icone={<UserCog className="size-6" />} titulo="Nenhum usuário" />}
        </Cartao>
      )}
      {editando && <FormUsuario usuario={editando === 'novo' ? null : editando} ehEu={editando !== 'novo' && editando.id === eu?.id}
        aoFechar={() => setEditando(null)} aoSalvar={() => { setEditando(null); carregar() }} />}
    </div>
  )
}

function FormUsuario({ usuario, ehEu, aoFechar, aoSalvar }: { usuario: Usuario | null; ehEu: boolean; aoFechar: () => void; aoSalvar: () => void }) {
  const insts = useInstituicoes()
  const [nome, setNome] = useState(usuario?.nome ?? '')
  const [email, setEmail] = useState(usuario?.email ?? '')
  const [papel, setPapel] = useState<Papel>(usuario?.papel ?? 'avaliador')
  const [ativo, setAtivo] = useState(usuario?.ativo ?? true)
  const [vinculos, setVinculos] = useState<string[]>(usuario?.instituicoes ?? [])
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const senhaFraca = senha && (senha.length < 10 || !/[A-Za-z]/.test(senha) || !/\d/.test(senha))
  const contaAluno = usuario?.papel === 'aluno' // papel e instituições fixos: a conta vê só o próprio aluno
  const pedido = !!usuario?.aguardando_aprovacao // professor que se cadastrou: aprovar (ativar) ou recusar
  const [recusando, setRecusando] = useState(false)

  async function recusar() {
    setEnviando(true)
    try {
      await api.excluir(`/api/usuarios/${usuario!.id}`)
      toast.success('Pedido recusado. Os dados do cadastro foram apagados.')
      aoSalvar()
    } catch (e) {
      setErro(e instanceof ErroRede ? 'Sem conexão com o servidor.' : (e as Error).message)
    } finally {
      setEnviando(false)
      setRecusando(false)
    }
  }

  async function salvar(aprovar = false) {
    setErro(null)
    if (nome.trim().length < 3) return setErro('Informe o nome (mínimo 3 letras).')
    if (!usuario && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setErro('Informe um e-mail válido.')
    if (!usuario && !senha) return setErro('Defina uma senha inicial.')
    if (senhaFraca) return setErro('A senha precisa de pelo menos 10 caracteres, com letras e números.')
    setEnviando(true)
    try {
      if (usuario) {
        await api.patch(`/api/usuarios/${usuario.id}`, {
          nome: nome.trim(), ativo: pedido ? aprovar : ativo, ...(contaAluno ? {} : { papel, instituicoes: vinculos }),
          ...(senha ? { nova_senha: senha } : {}),
        })
      } else {
        await api.post('/api/usuarios', { nome: nome.trim(), email: email.trim(), senha, papel, instituicoes: vinculos })
      }
      toast.success(aprovar ? `Acesso de ${nome.trim()} aprovado. Já é possível entrar com o e-mail e a senha cadastrados.`
        : usuario ? 'Usuário atualizado.' : 'Usuário criado. Informe a senha inicial à pessoa por um canal seguro.')
      aoSalvar()
    } catch (e) {
      setErro(e instanceof ErroRede ? 'Sem conexão com o servidor.' : (e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <>
    <Dialogo aberto aoFechar={aoFechar} titulo={pedido ? 'Pedido de cadastro de professor' : usuario ? 'Editar usuário' : 'Novo usuário'} acoes={pedido ? <>
      <Botao variante="secundario" onClick={aoFechar}>Decidir depois</Botao>
      <Botao variante="perigo" onClick={() => setRecusando(true)} disabled={enviando}>Recusar</Botao>
      <Botao onClick={() => salvar(true)} carregando={enviando}>Aprovar acesso</Botao>
    </> : <>
      <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
      <Botao onClick={() => salvar()} carregando={enviando}>Salvar</Botao>
    </>}>
      <div className="space-y-4">
        {pedido && (
          <Alerta tom="aviso" titulo="Confira antes de aprovar">
            Esta pessoa se cadastrou sozinha{usuario?.solicitacao ? <> e informou: “{usuario.solicitacao}”</> : ''}. Ao aprovar, ela passa a ver
            e registrar os alunos das instituições marcadas abaixo. Confirme a identidade dela com a escola.
          </Alerta>
        )}
        <Campo rotulo="Nome" value={nome} onChange={e => setNome(e.target.value)} maxLength={120} autoFocus />
        <Campo rotulo="E-mail" type="email" value={email} onChange={e => setEmail(e.target.value)} disabled={!!usuario}
          dica={usuario ? 'O e-mail não pode ser alterado.' : undefined} autoComplete="off" />
        {contaAluno ? (
          <Alerta tom="info">Conta de aluno: vê somente os próprios resultados. Aqui é possível redefinir a senha ou desativar a conta.</Alerta>
        ) : (
          <Selecao rotulo="Papel" value={papel} onChange={e => setPapel(e.target.value as Papel)} disabled={ehEu}>
            <option value="avaliador">Avaliador — acessa só as instituições vinculadas</option>
            <option value="admin">Administrador — acesso total e gestão</option>
          </Selecao>
        )}
        {papel === 'avaliador' && (
          <fieldset>
            <legend className="rotulo">Instituições</legend>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl p-2 ring-1 ring-borda movel:max-h-60 movel:space-y-0 movel:overscroll-contain">
              {insts?.length ? insts.map(i => (
                <label key={i.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-white/[0.04] movel:min-h-11 movel:gap-3 movel:text-[15px]">
                  <input type="checkbox" className="size-4 accent-marca movel:size-5 movel:shrink-0" checked={vinculos.includes(i.id)}
                    onChange={e => setVinculos(e.target.checked ? [...vinculos, i.id] : vinculos.filter(v => v !== i.id))} />
                  {i.nome}
                </label>
              )) : <p className="px-2 py-1.5 text-sm text-tinta-fraca">Nenhuma instituição sincronizada.</p>}
            </div>
          </fieldset>
        )}
        {!pedido && (
          <Campo rotulo={usuario ? 'Redefinir senha (opcional)' : 'Senha inicial'} type="password" autoComplete="new-password" value={senha}
            onChange={e => setSenha(e.target.value)} erro={senhaFraca ? 'Mínimo de 10 caracteres, com letras e números.' : null}
            dica={usuario ? 'Ao redefinir, as sessões abertas dessa pessoa são encerradas.' : 'Mínimo de 10 caracteres, com letras e números.'} />
        )}
        {usuario && !ehEu && !pedido && <Interruptor marcado={ativo} aoMudar={setAtivo} rotulo="Conta ativa" descricao="Contas inativas não conseguem entrar; as sessões abertas são encerradas." />}
        {erro && <Alerta tom="perigo">{erro}</Alerta>}
      </div>
    </Dialogo>
    <Confirmar aberto={recusando} aoFechar={() => setRecusando(false)} aoConfirmar={recusar} carregando={enviando} perigo
      titulo="Recusar o pedido?" textoConfirmar="Recusar e apagar"
      mensagem={<>O cadastro de <b>{usuario?.nome}</b> será apagado. Se for engano, a pessoa pode se cadastrar de novo.</>} />
    </>
  )
}
