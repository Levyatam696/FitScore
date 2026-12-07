import { ChevronRight, ClipboardList, CloudOff, Download, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Avatar, Botao, CabecalhoPagina, Campo, Carregando, Cartao, ChipSaude, Selecao, Selo, Vazio } from '../components/ui'
import { useEstadoSync } from '../contexto'
import { api, ErroRede } from '../lib/api'
import { useAvaliacoesProcessadas, useInstituicoes, useNaoSincronizados } from '../lib/dados'
import { data, plural } from '../lib/formato'

export default function Avaliacoes() {
  const navegar = useNavigate()
  const [params, setParams] = useSearchParams()
  const avs = useAvaliacoesProcessadas()
  const instituicoes = useInstituicoes()
  const naoSinc = useNaoSincronizados()
  const { online } = useEstadoSync()

  const inst = params.get('inst') ?? ''
  const situacao = params.get('situacao') ?? ''
  const de = params.get('de') ?? ''
  const ate = params.get('ate') ?? ''
  const turma = params.get('turma') ?? ''
  // Série/turma registradas na data da avaliação; antes da 1ª sincronização, as atuais do aluno.
  const turmaDe = (a: NonNullable<typeof avs>[number]) => [a.avaliacao.serie_na_avaliacao ?? a.aluno.serie,
    a.avaliacao.turma_na_avaliacao ?? a.aluno.turma].filter(Boolean).join(' ')
  const turmas = useMemo(() => [...new Set((avs ?? []).filter(a => !inst || a.aluno.instituicao_id === inst)
    .map(turmaDe).filter(Boolean))].sort(), [avs, inst])
  const definir = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }

  const filtradas = useMemo(() => (avs ?? []).filter(a =>
    (!inst || a.aluno.instituicao_id === inst) &&
    (!turma || turmaDe(a) === turma) &&
    (!de || a.avaliacao.data_avaliacao >= de) &&
    (!ate || a.avaliacao.data_avaliacao <= ate) &&
    (!situacao ||
      (situacao === 'andamento' && a.processada && !a.processada.resumo.completa) ||
      (situacao === 'completa' && a.processada?.resumo.completa) ||
      (situacao === 'risco' && (a.processada?.resumo.saude_risco ?? 0) > 0))), [avs, inst, turma, de, ate, situacao])

  async function exportar() {
    const q = new URLSearchParams()
    if (inst) q.set('instituicao_id', inst)
    if (turma) q.set('turma', turma)
    if (situacao) q.set('situacao', situacao)
    if (de) q.set('de', de)
    if (ate) q.set('ate', ate)
    try {
      await api.baixar(`/api/exportacao/avaliacoes.csv?${q}`, `fitscore-avaliacoes-${new Date().toISOString().slice(0, 10)}.csv`)
    } catch (e) {
      toast.error(e instanceof ErroRede ? 'A exportação precisa de conexão com o servidor.' : (e as Error).message)
    }
  }

  if (!avs || !instituicoes) return <Carregando />

  return (
    <div className="animar-entrada">
      <CabecalhoPagina titulo="Avaliações" subtitulo={plural(filtradas.length, 'avaliação', 'avaliações')}
        acoes={<>
          <Botao variante="secundario" icone={<Download className="size-4" />} onClick={exportar} disabled={!online}
            title={online ? 'Planilha CSV com os dados já sincronizados' : 'Disponível com internet'}>Exportar CSV</Botao>
          <Botao icone={<Plus className="size-4" />} onClick={() => navegar('/avaliacoes/nova')}>Nova avaliação</Botao>
        </>} />
      <Cartao>
        {/* Celular: um filtro por linha (datas e textos longos não cabem em meia largura). */}
        <div className="grid gap-3 border-b border-borda p-4 sm:grid-cols-2 lg:grid-cols-5 movel:grid-cols-1 movel:gap-2.5">
          <Selecao aria-label="Instituição" value={inst} onChange={e => definir('inst', e.target.value)}>
            <option value="">Todas as organizações</option>
            {instituicoes.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
          </Selecao>
          <Selecao aria-label="Série/turma" value={turma} onChange={e => definir('turma', e.target.value)}>
            <option value="">Todas as turmas</option>
            {turmas.map(t => <option key={t}>{t}</option>)}
          </Selecao>
          <Selecao aria-label="Situação" value={situacao} onChange={e => definir('situacao', e.target.value)}>
            <option value="">Todas as situações</option>
            <option value="andamento">Em andamento</option>
            <option value="completa">Completas</option>
            <option value="risco">Com critério em zona de risco</option>
          </Selecao>
          <Campo aria-label="De" type="date" value={de} onChange={e => definir('de', e.target.value)} title="A partir de" />
          <Campo aria-label="Até" type="date" value={ate} onChange={e => definir('ate', e.target.value)} title="Até" />
        </div>
        {filtradas.length ? (
          <ul className="divide-y divide-borda">
            {filtradas.map(a => {
              const r = a.processada?.resumo
              return (
                <li key={a.avaliacao.id}>
                  {/* Celular: grade avatar | nome e data | seta; os selos descem para baixo do nome, que fica com a largura toda. */}
                  <Link to={`/avaliacoes/${a.avaliacao.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-white/[0.04] sm:gap-4 movel:grid movel:grid-cols-[auto_minmax(0,1fr)_auto] movel:gap-x-3 movel:gap-y-1.5">
                    <span className="contents movel:row-span-2 movel:block movel:self-start"><Avatar nome={a.aluno.nome} sexo={a.aluno.sexo} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[15px] font-medium">{a.aluno.nome}</span>
                        {naoSinc.has(`avaliacao:${a.avaliacao.id}`) && <CloudOff className="size-3.5 shrink-0 text-aviso" aria-label="Não sincronizada" />}
                      </span>
                      <span className="block truncate text-[13px] text-tinta-fraca">
                        {data(a.avaliacao.data_avaliacao)}{a.processada && ` · ${a.processada.idade} anos`}{a.instituicao && ` · ${a.instituicao.nome}`}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1 movel:col-start-2 movel:row-start-2 movel:flex-row movel:flex-wrap movel:items-center movel:empty:hidden">
                      {r && (r.completa ? <Selo tom="sucesso">Completa</Selo> : <Selo tom="aviso">{r.registrados + r.nao_realizados}/{r.total_itens}</Selo>)}
                      {r && (r.saude_risco ? <ChipSaude status="risco" compacto /> : null)}
                    </span>
                    <ChevronRight className="size-4 text-tinta-fraca movel:col-start-3 movel:row-span-2 movel:row-start-1 movel:self-center" />
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : (
          <Vazio icone={<ClipboardList className="size-6" />} titulo={avs.length ? 'Nenhuma avaliação com esses filtros' : 'Nenhuma avaliação registrada'}
            acao={!avs.length && <Botao icone={<Plus className="size-4" />} onClick={() => navegar('/avaliacoes/nova')}>Nova avaliação</Botao>} />
        )}
      </Cartao>
    </div>
  )
}
