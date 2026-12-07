import { useCallback, useEffect, useState } from 'react'
import { Alerta, Botao, CabecalhoPagina, Carregando, Cartao, Selecao, Selo } from '../../components/ui'
import { api, ErroRede } from '../../lib/api'
import { dataHora } from '../../lib/formato'

interface Registro {
  id: number; momento: string; usuario_id: string | null; usuario_nome: string | null
  acao: string; entidade: string; entidade_id: string | null; detalhes: Record<string, unknown> | null
}
interface Pagina { pagina: number; mais: boolean; itens: Registro[] }

const ACOES: Record<string, string> = {
  login: 'Entrou', login_falha: 'Falha de login', login_bloqueado: 'Login bloqueado', criar: 'Criou', editar: 'Editou', excluir: 'Excluiu',
  eliminar_definitivo: 'Eliminou (LGPD)', trocar_senha: 'Trocou a senha', exportar_csv: 'Exportou CSV', exportar_pdf: 'Gerou PDF', backup: 'Backup',
}
const ENTIDADES: Record<string, string> = { aluno: 'Pessoa avaliada', avaliacao: 'Avaliação', instituicao: 'Instituição', usuario: 'Usuário', sistema: 'Sistema' }

export default function AdminAuditoria() {
  const [entidade, setEntidade] = useState('')
  const [pagina, setPagina] = useState(1)
  const [dados, setDados] = useState<Pagina | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(() => {
    setDados(null)
    const q = new URLSearchParams({ pagina: String(pagina), por_pagina: '50' })
    if (entidade) q.set('entidade', entidade)
    api.get<Pagina>(`/api/admin/auditoria?${q}`).then(d => { setDados(d); setErro(null) })
      .catch(e => setErro(e instanceof ErroRede ? 'A auditoria precisa de conexão com o servidor.' : (e as Error).message))
  }, [pagina, entidade])
  useEffect(carregar, [carregar])

  return (
    <div className="animar-entrada">
      <CabecalhoPagina titulo="Auditoria" subtitulo="Registro de acessos e alterações. Não contém dados pessoais das pessoas avaliadas, apenas identificadores."
        acoes={
          <Selecao aria-label="Tipo de registro" value={entidade} onChange={e => { setEntidade(e.target.value); setPagina(1) }} className="w-52">
            <option value="">Todos os tipos</option>
            {Object.entries(ENTIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Selecao>
        } />
      {erro && <Alerta tom="aviso" className="mb-4" acao={<Botao tamanho="sm" variante="secundario" onClick={carregar}>Tentar de novo</Botao>}>{erro}</Alerta>}
      {!dados && !erro && <Carregando />}
      {dados && (
        <Cartao className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="tabela-movel w-full min-w-[720px] text-sm">
              <thead className="bg-elevada text-left text-xs uppercase tracking-wide text-tinta-fraca">
                <tr><th className="px-4 py-2.5 font-medium">Quando</th><th className="px-4 py-2.5 font-medium">Usuário</th><th className="px-4 py-2.5 font-medium">Ação</th><th className="px-4 py-2.5 font-medium">Registro</th><th className="px-4 py-2.5 font-medium">Detalhes</th></tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {dados.itens.map(r => (
                  <tr key={r.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 text-tinta-suave">{dataHora(r.momento)}</td>
                    <td data-rotulo="Usuário" className="px-4 py-2.5">{r.usuario_nome ?? <span className="text-tinta-fraca">—</span>}</td>
                    <td data-rotulo="Ação" className="px-4 py-2.5"><Selo tom={r.acao.startsWith('login_') || r.acao === 'eliminar_definitivo' ? 'perigo' : r.acao === 'excluir' ? 'aviso' : 'neutro'}>{ACOES[r.acao] ?? r.acao}</Selo></td>
                    <td data-rotulo="Registro" className="px-4 py-2.5">{ENTIDADES[r.entidade] ?? r.entidade}{r.entidade_id && <span className="block font-mono text-[11px] text-tinta-fraca">{r.entidade_id.slice(0, 8)}…</span>}</td>
                    {/* celula-bloco: no celular o JSON (longo) ocupa a linha inteira, abaixo do rótulo; vazia, some. */}
                    <td data-rotulo="Detalhes" className="celula-bloco px-4 py-2.5 font-mono text-[12px] text-tinta-suave">{r.detalhes ? JSON.stringify(r.detalhes) : ''}</td>
                  </tr>
                ))}
                {!dados.itens.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-tinta-fraca">Nenhum registro.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-borda px-4 py-3 text-sm movel:gap-3">
            <span className="text-tinta-fraca">Página {dados.pagina}</span>
            <div className="flex gap-2">
              <Botao variante="secundario" tamanho="sm" disabled={pagina === 1} onClick={() => setPagina(p => p - 1)}>Anterior</Botao>
              <Botao variante="secundario" tamanho="sm" disabled={!dados.mais} onClick={() => setPagina(p => p + 1)}>Próxima</Botao>
            </div>
          </div>
        </Cartao>
      )}
    </div>
  )
}
