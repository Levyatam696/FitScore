import { ClipboardList, FileDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Abas, Alerta, Avatar, Botao, CabecalhoPagina, Carregando, Cartao, ChipDesempenho, ChipFaixa, ChipSaude, Selo, Vazio } from '../components/ui'
import { useReferencias } from '../contexto'
import { classifica, protocolo } from '../lib/referencia'
import { api, ErroRede } from '../lib/api'
import { hojeIso, idadeEm } from '../lib/calculos'
import { data, numero, plural } from '../lib/formato'
import type { MeusDados } from '../lib/tipos'
import { Comparar, Evolucao, type AvaliacaoResumida } from './AlunoDetalhe'

type Aba = 'avaliacoes' | 'evolucao' | 'comparar'

/** Área do aluno: consulta (somente leitura) das próprias avaliações, sempre com os dados atuais do servidor. */
export default function MeusResultados() {
  const [dados, setDados] = useState<MeusDados | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aba, setAba] = useState<Aba>('avaliacoes')

  useEffect(() => {
    let vivo = true
    api.get<MeusDados>('/api/meus-dados')
      .then(d => vivo && setDados(d))
      .catch(e => vivo && setErro(e instanceof ErroRede
        ? 'Sem conexão com o servidor. Seus resultados ficam guardados no servidor da escola; conecte-se à internet para consultá-los.'
        : (e as Error).message))
    return () => { vivo = false }
  }, [])

  if (erro) return <Alerta tom="perigo" titulo="Não foi possível carregar seus resultados">{erro}</Alerta>
  if (!dados) return <Carregando />

  const { aluno } = dados
  const resumidas: AvaliacaoResumida[] = dados.avaliacoes.map(a => ({ avaliacao: a, processada: a.processado }))

  return (
    <div className="animar-entrada">
      <CabecalhoPagina
        titulo={
          <span className="flex items-center gap-3">
            <Avatar nome={aluno.nome} sexo={aluno.sexo} tamanho="lg" />
            <span className="min-w-0">
              <span className="block truncate movel:whitespace-normal">{aluno.nome}</span>
              <span className="mt-0.5 block text-[14px] font-normal tracking-normal text-tinta-suave">
                {idadeEm(aluno.data_nascimento, hojeIso())} anos · {aluno.sexo === 'F' ? 'Feminino' : 'Masculino'}
                {(aluno.serie || aluno.turma) && ` · ${[aluno.serie, aluno.turma].filter(Boolean).join(' ')}`}
                {aluno.instituicao && ` · ${aluno.instituicao}`}
              </span>
            </span>
          </span>
        }
      />
      <Alerta tom="info" className="mb-5">
        Os resultados são registrados pelo professor de Educação Física. Esta área é só para consulta; se algum dado estiver
        errado, fale com ele.
      </Alerta>

      <Abas<Aba> ativa={aba} aoMudar={setAba} abas={[
        { id: 'avaliacoes', rotulo: 'Minhas avaliações', contador: dados.avaliacoes.length },
        { id: 'evolucao', rotulo: 'Evolução' },
        { id: 'comparar', rotulo: 'Comparar' },
      ]} />

      <div className="mt-5">
        {aba === 'avaliacoes' && <ListaAvaliacoes dados={dados} />}
        {aba === 'evolucao' && <Evolucao avs={resumidas} />}
        {aba === 'comparar' && <Comparar avs={resumidas} />}
      </div>
    </div>
  )
}

function ListaAvaliacoes({ dados }: { dados: MeusDados }) {
  const refs = useReferencias()
  const [baixando, setBaixando] = useState<string | null>(null)
  if (!dados.avaliacoes.length) {
    return <Cartao><Vazio icone={<ClipboardList className="size-6" />} titulo="Nenhuma avaliação ainda"
      descricao="Quando o professor registrar uma avaliação sua, ela aparece aqui com as classificações." /></Cartao>
  }

  async function baixar(id: string, dataAvaliacao: string) {
    setBaixando(id)
    try {
      await api.baixar(`/api/meus-dados/avaliacoes/${id}/relatorio.pdf`, `relatorio-avaliacao-${dataAvaliacao}.pdf`)
    } catch (e) {
      toast.error(e instanceof ErroRede ? 'Baixar o relatório precisa de conexão com o servidor.' : (e as Error).message)
    } finally {
      setBaixando(null)
    }
  }

  return (
    <div className="space-y-5">
      {dados.avaliacoes.map(a => {
        const p = a.processado
        const r = p.resumo
        const ref = protocolo(refs, p.tabela)
        const comSaude = Object.keys(ref.tabela.saude.criterios).length > 0
        const comDesempenho = Object.keys(ref.tabela.desempenho.criterios).length > 0
        const comFaixas = Object.keys(ref.tabela.faixas).length > 0
        return (
          <Cartao key={a.id} className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 p-5 movel:p-4">
              <div>
                <p className="text-base font-semibold">{data(a.data_avaliacao)}</p>
                <p className="text-[13px] text-tinta-fraca">{p.idade} anos na data{a.local ? ` · ${a.local}` : ''} · {ref.tabela.titulo}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {r.completa ? <Selo tom="sucesso">Completa</Selo> : <Selo tom="aviso">{r.registrados + r.nao_realizados}/{r.total_itens} itens</Selo>}
                <Botao variante="secundario" tamanho="sm" icone={<FileDown className="size-4" />} carregando={baixando === a.id}
                  disabled={r.registrados === 0} onClick={() => baixar(a.id, a.data_avaliacao)}>Relatório PDF</Botao>
              </div>
            </div>
            {classifica(ref) && !p.faixa_etaria_coberta && (
              <Alerta tom="aviso" className="mx-5 mb-4">A idade nesta data está fora da faixa das tabelas de referência; os valores aparecem sem classificação.</Alerta>
            )}
            <div className="overflow-x-auto border-t border-borda">
              <table className="tabela-movel w-full min-w-[520px] text-sm">
                <thead className="bg-elevada text-left text-xs uppercase tracking-wide text-tinta-fraca">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Item</th>
                    <th className="px-4 py-2.5 font-medium">Resultado</th>
                    {comSaude && <th className="px-4 py-2.5 font-medium">Saúde</th>}
                    {comDesempenho && <th className="px-4 py-2.5 font-medium">Desempenho</th>}
                    {comFaixas && <th className="px-4 py-2.5 font-medium">Classificação</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {Object.entries(ref.catalogo.itens).filter(([c]) => c in p.itens).map(([c, m]) => {
                    const it = p.itens[c]
                    return (
                      <tr key={c}>
                        <td className="px-4 py-2.5 font-medium">{m.nome}</td>
                        <td data-rotulo="Resultado" className="num px-4 py-2.5">
                          {it?.valor != null ? `${numero(it.valor, m.casas_decimais)} ${m.unidade}`
                            : <span className="text-tinta-fraca">{it?.status === 'nao_realizado' ? 'Não realizado' : '—'}</span>}
                        </td>
                        {comSaude && <td data-rotulo="Saúde" className="px-4 py-2.5"><ChipSaude status={it?.saude?.status} /></td>}
                        {comDesempenho && <td data-rotulo="Desempenho" className="px-4 py-2.5"><ChipDesempenho status={it?.desempenho?.status} /></td>}
                        {comFaixas && <td data-rotulo="Classificação" className="px-4 py-2.5"><ChipFaixa faixa={it?.faixa} /></td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {comSaude && <p className="border-t border-borda px-5 py-3 text-[13px] text-tinta-suave">
              {r.saude_risco ? `${plural(r.saude_risco, 'critério', 'critérios')} de saúde na zona de risco`
                : r.saude_saudavel ? 'Todos os critérios de saúde avaliados na zona saudável' : 'Sem critérios de saúde registrados'}
            </p>}
          </Cartao>
        )
      })}
    </div>
  )
}
