import { ArrowDownRight, ArrowLeft, ArrowUpRight, ClipboardList, CloudOff, FileText, Minus, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { COR, DicaGrafico, EIXO, GradienteArea } from '../components/graficos'
import { toast } from 'sonner'
import {
  Abas, Alerta, Avatar, Botao, CabecalhoPagina, Carregando, Cartao, ChipDesempenho, ChipFaixa, ChipSaude, Confirmar, Selecao, Selo, Vazio,
} from '../components/ui'
import { useReferencias, useSessao } from '../contexto'
import { api, ErroRede } from '../lib/api'
import { hojeIso, idadeEm } from '../lib/calculos'
import { useAluno, useAvaliacoesProcessadas, useInstituicao, useNaoSincronizados, type AvaliacaoComContexto } from '../lib/dados'
import { data, dataCurta, ehEscolar, ESTILO_DESEMPENHO, ESTILO_NIVEL, ESTILO_SAUDE, numero, plural, rotuloStatus } from '../lib/formato'
import { db } from '../lib/db'
import { avisarAlteracao, excluir } from '../lib/repo'
import { protocolo } from '../lib/referencia'
import type { Aluno, AvaliacaoProcessada, Catalogo, ItemProcessado } from '../lib/tipos'

type Aba = 'historico' | 'evolucao' | 'comparar' | 'dados'

/** Após a eliminação no servidor: apaga as cópias locais sem enfileirar nada. */
async function removerLocalmente(alunoId: string) {
  await db.transaction('rw', [db.alunos, db.avaliacoes, db.fila, db.conflitos], async () => {
    const avIds = (await db.avaliacoes.where('aluno_id').equals(alunoId).toArray()).map(a => a.id)
    await db.avaliacoes.bulkDelete(avIds)
    await db.alunos.delete(alunoId)
    for (const f of await db.fila.toArray()) {
      if ((f.entidade === 'aluno' && f.id === alunoId) || (f.entidade === 'avaliacao' && avIds.includes(f.id))) await db.fila.delete(f.ordem!)
    }
    await db.conflitos.delete(`aluno:${alunoId}`)
    for (const a of avIds) await db.conflitos.delete(`avaliacao:${a}`)
  })
  avisarAlteracao()
}

export default function AlunoDetalhe() {
  const { id } = useParams()
  const aluno = useAluno(id)
  const inst = useInstituicao(aluno?.instituicao_id)
  const avs = useAvaliacoesProcessadas(id)
  const [aba, setAba] = useState<Aba>('historico')
  const [confirmar, setConfirmar] = useState<'excluir' | 'eliminar' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const { ehAdmin } = useSessao()
  const navegar = useNavigate()
  const naoSinc = useNaoSincronizados()

  if (aluno === null) return <Cartao className="p-8 text-center text-tinta-suave">Pessoa não encontrada ou excluída. <Link className="text-marca-texto underline" to="/alunos">Ver pessoas avaliadas</Link></Cartao>
  if (!aluno || !avs) return <Carregando />

  async function excluirAluno() {
    setOcupado(true)
    try {
      await excluir('aluno', aluno!.id, aluno!.nome)
      toast.success('Cadastro excluído.')
      navegar('/alunos', { replace: true })
    } finally {
      setOcupado(false)
    }
  }

  async function eliminar() {
    setOcupado(true)
    try {
      await api.excluir(`/api/alunos/${aluno!.id}/definitivo`)
      await removerLocalmente(aluno!.id)
      toast.success('Dados eliminados definitivamente.')
      navegar('/alunos', { replace: true })
    } catch (e) {
      toast.error(e instanceof ErroRede ? 'A eliminação definitiva precisa de conexão com o servidor.' : (e as Error).message)
    } finally {
      setOcupado(false)
      setConfirmar(null)
    }
  }

  const idade = idadeEm(aluno.data_nascimento, hojeIso())

  return (
    <div className="animar-entrada">
      <CabecalhoPagina
        voltar={<Link to="/alunos" className="mb-2 inline-flex items-center gap-1 text-sm text-tinta-suave hover:text-tinta movel:-ml-1 movel:min-h-10 movel:pl-1 movel:pr-2"><ArrowLeft className="size-4" />Pessoas avaliadas</Link>}
        titulo={
          <span className="flex items-center gap-3">
            <Avatar nome={aluno.nome} sexo={aluno.sexo} tamanho="lg" />
            <span className="min-w-0">
              <span className="block truncate movel:whitespace-normal">{aluno.nome}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[14px] font-normal tracking-normal text-tinta-suave">
                {idade} anos · {aluno.sexo === 'F' ? 'Feminino' : 'Masculino'}
                {(aluno.serie || aluno.turma) && ` · ${[aluno.serie, aluno.turma].filter(Boolean).join(' ')}`}
                {inst && ` · ${inst.nome}`}
                {!aluno.ativo && <Selo>Inativo</Selo>}
                {naoSinc.has(`aluno:${aluno.id}`) && <Selo tom="aviso"><CloudOff className="size-3" />Não sincronizado</Selo>}
              </span>
            </span>
          </span>
        }
        acoes={<>
          <Botao variante="secundario" icone={<Pencil className="size-4" />} onClick={() => navegar(`/alunos/${aluno.id}/editar`)}>Editar</Botao>
          <Botao icone={<Plus className="size-4" />} onClick={() => navegar(`/avaliacoes/nova?aluno=${aluno.id}`)}>Nova avaliação</Botao>
        </>}
      />

      <Abas<Aba> ativa={aba} aoMudar={setAba} abas={[
        { id: 'historico', rotulo: 'Histórico', contador: avs.length },
        { id: 'evolucao', rotulo: 'Evolução' },
        { id: 'comparar', rotulo: 'Comparar' },
        { id: 'dados', rotulo: 'Cadastro' },
      ]} />

      <div className="mt-5">
        {aba === 'historico' && <Historico aluno={aluno} avs={avs} />}
        {aba === 'evolucao' && <Evolucao avs={avs} />}
        {aba === 'comparar' && <Comparar avs={avs} />}
        {aba === 'dados' && (
          <div className="space-y-5">
            <DadosCadastro aluno={aluno} instituicao={inst?.nome} escolar={ehEscolar(inst?.tipo)} />
            <Cartao className="p-5">
              <h3 className="font-semibold">Exclusão</h3>
              <p className="mt-1 text-sm text-tinta-suave">
                <b>Excluir</b> remove a pessoa e as avaliações das listas (o servidor guarda um registro técnico da exclusão).
                {ehAdmin && <> <b>Eliminar definitivamente</b> apaga todos os dados pessoais e avaliações do servidor — use para atender pedido do titular (LGPD, art. 18).</>}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Botao variante="secundario" icone={<Trash2 className="size-4" />} onClick={() => setConfirmar('excluir')}>Excluir cadastro</Botao>
                {ehAdmin && <Botao variante="perigo" icone={<Trash2 className="size-4" />} onClick={() => setConfirmar('eliminar')}>Eliminar definitivamente</Botao>}
              </div>
            </Cartao>
          </div>
        )}
      </div>

      <Confirmar aberto={confirmar === 'excluir'} aoFechar={() => setConfirmar(null)} aoConfirmar={excluirAluno} carregando={ocupado} perigo
        titulo="Excluir cadastro?" textoConfirmar="Excluir"
        mensagem={<>O cadastro de <b>{aluno.nome}</b> e {plural(avs.length, 'avaliação', 'avaliações')} deixarão de aparecer no sistema.</>} />
      <Confirmar aberto={confirmar === 'eliminar'} aoFechar={() => setConfirmar(null)} aoConfirmar={eliminar} carregando={ocupado} perigo
        titulo="Eliminar definitivamente?" textoConfirmar="Eliminar para sempre"
        mensagem={<>Todos os dados de <b>{aluno.nome}</b> serão apagados do servidor, sem possibilidade de recuperação. Esta ação fica registrada na auditoria.</>} />
    </div>
  )
}

// ---------------------------------------------------------------- histórico
const DESTAQUES = ['imc', 'rce', 'corrida_6min', 'rcq', 'massa_corporal', 'perimetro_cintura']
const SIGLA: Record<string, string> = { imc: 'IMC', rce: 'RCE', rcq: 'RCQ', corrida_6min: '6 min', massa_corporal: 'Massa', perimetro_cintura: 'Cintura' }

function Historico({ aluno, avs }: { aluno: Aluno; avs: AvaliacaoComContexto[] }) {
  const navegar = useNavigate()
  const refs = useReferencias()
  if (!avs.length) {
    return <Cartao><Vazio icone={<ClipboardList className="size-6" />} titulo="Nenhuma avaliação ainda"
      acao={<Botao icone={<Plus className="size-4" />} onClick={() => navegar(`/avaliacoes/nova?aluno=${aluno.id}`)}>Registrar avaliação</Botao>} /></Cartao>
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {avs.map(a => {
        const p = a.processada
        const r = p?.resumo
        return (
          <Cartao key={a.avaliacao.id} className="p-5 movel:p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold">{data(a.avaliacao.data_avaliacao)}</p>
                <p className="text-[13px] text-tinta-fraca">{p ? `${p.idade} anos na data` : ''}{a.avaliacao.local ? ` · ${a.avaliacao.local}` : ''}</p>
                {p && <p className="text-[12px] text-tinta-fraca">{protocolo(refs, p.tabela).tabela.titulo}</p>}
              </div>
              {r && (r.completa ? <Selo tom="sucesso">Completa</Selo> : <Selo tom="aviso">{r.registrados + r.nao_realizados}/{r.total_itens} itens</Selo>)}
            </div>
            {p && (
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                {DESTAQUES.filter(c => c in p.itens).slice(0, 3).map(c => (
                  <div key={c} className="min-w-0 rounded-xl bg-elevada p-2.5">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-tinta-fraca">{SIGLA[c]}</p>
                    <p className="num mt-0.5 font-semibold">{numero(p.itens[c]?.valor, refs.catalogo.itens[c]?.casas_decimais ?? 1)}</p>
                    <div className="mt-1 flex justify-center"><ChipSaude status={p.itens[c]?.saude?.status} compacto /><ChipFaixa faixa={p.itens[c]?.faixa} compacto /></div>
                  </div>
                ))}
              </div>
            )}
            {r && (r.saude_risco || r.saude_saudavel || Object.keys(protocolo(refs, p!.tabela).tabela.saude.criterios).length > 0) && (
              <p className="mt-3 text-[13px] text-tinta-suave">{r.saude_risco ? `${plural(r.saude_risco, 'critério', 'critérios')} de saúde na zona de risco` : r.saude_saudavel ? 'Todos os critérios avaliados na zona saudável' : 'Sem critérios de saúde registrados'}</p>
            )}
            <div className="mt-4 flex gap-2 movel:[&>*]:flex-1">
              <Botao variante="secundario" tamanho="sm" onClick={() => navegar(`/avaliacoes/${a.avaliacao.id}`)}>{r?.completa ? 'Ver / editar' : 'Continuar'}</Botao>
              <Botao variante="fantasma" tamanho="sm" icone={<FileText className="size-4" />} onClick={() => navegar(`/avaliacoes/${a.avaliacao.id}/relatorio`)}>Relatório</Botao>
            </div>
          </Cartao>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- evolução
function corPonto(item: ItemProcessado | undefined): string {
  const s = item?.saude?.status
  if (s === 'saudavel' || s === 'risco') return ESTILO_SAUDE[s].cor
  if (item?.faixa?.nivel) return ESTILO_NIVEL[item.faixa.nivel].cor
  const d = item?.desempenho?.status
  if (d && d in ESTILO_DESEMPENHO) return ESTILO_DESEMPENHO[d as keyof typeof ESTILO_DESEMPENHO].cor
  return COR.marca
}

/** Itens do catálogo que aparecem em alguma das avaliações (cada uma pode ter protocolo e itens diferentes). */
export function itensGraficaveis(catalogo: Catalogo, avs: AvaliacaoResumida[]) {
  const presentes = new Set(avs.flatMap(a => Object.keys(a.processada?.itens ?? {})))
  return Object.entries(catalogo.itens).filter(([c]) => presentes.has(c))
    .map(([codigo, m]) => ({ codigo, nome: m.nome, unidade: m.unidade, casas: m.casas_decimais, sentido: m.sentido }))
}

/** O que Evolução e Comparar usam de cada avaliação (mais recente primeiro) — também na área do aluno. */
export interface AvaliacaoResumida { avaliacao: { id: string; data_avaliacao: string }; processada: AvaliacaoProcessada | null }

export function Evolucao({ avs }: { avs: AvaliacaoResumida[] }) {
  const refs = useReferencias()
  const itens = itensGraficaveis(refs.catalogo, avs)
  const [escolhido, setItem] = useState('imc')
  const item = itens.some(i => i.codigo === escolhido) ? escolhido : itens[0]?.codigo ?? 'imc'
  const meta = itens.find(i => i.codigo === item) ?? { codigo: item, nome: refs.catalogo.itens[item]?.nome ?? item, unidade: '', casas: 1, sentido: undefined }
  const pontos = useMemo(() => [...avs].reverse().filter(a => a.processada?.itens[item]?.valor != null).map(a => {
    const it = a.processada!.itens[item]
    return {
      data: a.avaliacao.data_avaliacao, rotulo: dataCurta(a.avaliacao.data_avaliacao), valor: it.valor, idade: a.processada!.idade,
      corte: it.saude?.corte ?? null, item: it,
    }
  }), [avs, item])

  return (
    <Cartao className="p-5 sm:p-6 movel:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-base font-semibold">Evolução de {meta.nome}</h3>
          <p className="text-[13px] text-tinta-fraca">
            {meta.sentido === 'menor_melhor' ? 'Neste teste, valores menores são melhores. ' : meta.sentido === 'maior_melhor' ? 'Neste teste, valores maiores são melhores. ' : ''}
            Cada ponto tem a cor da classificação naquela data (a idade muda a referência).
          </p>
        </div>
        <Selecao aria-label="Item" value={item} onChange={e => setItem(e.target.value)} className="sm:w-72">
          {itens.map(i => <option key={i.codigo} value={i.codigo}>{i.nome}</option>)}
        </Selecao>
      </div>
      {pontos.length ? (
        <>
          {/* Celular: o gráfico usa a largura do cartão inteira (sem o recuo lateral) e fica um pouco mais baixo. */}
          <div className="mt-6 h-72 movel:-mx-2 movel:mt-4 movel:h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={pontos} margin={{ top: 12, right: 18, bottom: 0, left: 0 }}>
                <GradienteArea id="area-evolucao" opacidade={0.18} />
                <CartesianGrid stroke={COR.grade} vertical={false} />
                <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} dy={8} padding={{ left: 16, right: 16 }} />
                <YAxis tick={EIXO} tickLine={false} axisLine={false} width={48} domain={['auto', 'auto']}
                  reversed={meta.sentido === 'menor_melhor'} tickFormatter={v => numero(v, Number.isInteger(v) ? 0 : Math.min(Math.max(meta.casas, 1), 2))} />
                <Tooltip cursor={{ stroke: '#3a3a3a', strokeDasharray: '3 3' }} content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const p = payload[0].payload as (typeof pontos)[number]
                  return (
                    <DicaGrafico titulo={`${data(p.data)} · ${p.idade} anos`}>
                      <p className="num text-base font-semibold">{numero(p.valor, meta.casas)} <span className="text-[13px] font-normal text-tinta-fraca">{meta.unidade}</span></p>
                      {p.corte !== null && <p className="text-tinta-fraca">Ponto de corte: {numero(p.corte, meta.casas)}</p>}
                      <div className="mt-1.5 flex flex-wrap gap-1"><ChipSaude status={p.item.saude?.status} /><ChipDesempenho status={p.item.desempenho?.status} /><ChipFaixa faixa={p.item.faixa} /></div>
                    </DicaGrafico>
                  )
                }} />
                <Area type="monotone" dataKey="valor" stroke="none" fill="url(#area-evolucao)" isAnimationActive animationDuration={700} activeDot={false} tooltipType="none" />
                {pontos.some(p => p.corte !== null) && (
                  <Line type="stepAfter" dataKey="corte" stroke="#8a8a8f" strokeDasharray="4 4" strokeWidth={1.25} dot={false} activeDot={false} name="Ponto de corte (saúde)" isAnimationActive={false} />
                )}
                <Line type="monotone" dataKey="valor" stroke={COR.marca} strokeWidth={2.5} isAnimationActive animationDuration={700}
                  activeDot={{ r: 7, fill: COR.marca, stroke: COR.superficie, strokeWidth: 3 }}
                  dot={(props: { cx?: number; cy?: number; index?: number }) => (
                    <circle key={props.index} cx={props.cx} cy={props.cy} r={5} style={{ fill: corPonto(pontos[props.index ?? 0]?.item) }} stroke={COR.superficie} strokeWidth={2.5} />
                  )} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {pontos.some(p => p.corte !== null) && (
            <p className="mt-3 flex items-center gap-2 text-xs text-tinta-fraca"><span className="inline-block w-6 border-t-2 border-dashed border-[#8a8a8f]" />Ponto de corte de saúde para a idade em cada data</p>
          )}
        </>
      ) : <p className="mt-8 py-10 text-center text-sm text-tinta-fraca">Ainda não há valores registrados para este item.</p>}
    </Cartao>
  )
}

// ---------------------------------------------------------------- comparação
function Variacao({ a, b, casas, sentido }: { a: number | null | undefined; b: number | null | undefined; casas: number; sentido?: string }) {
  if (a == null || b == null) return <span className="text-tinta-fraca">—</span>
  const d = Math.round((b - a) * 10 ** casas) / 10 ** casas
  if (d === 0) return <span className="inline-flex items-center gap-1 text-tinta-suave"><Minus className="size-3.5" />0</span>
  const melhor = sentido === 'maior_melhor' ? d > 0 : sentido === 'menor_melhor' ? d < 0 : null
  const cor = melhor === null ? 'text-tinta-suave' : melhor ? 'text-sucesso' : 'text-perigo'
  const Icone = d > 0 ? ArrowUpRight : ArrowDownRight
  return <span className={`num inline-flex items-center gap-0.5 font-medium ${cor}`}><Icone className="size-3.5" />{d > 0 ? '+' : ''}{numero(d, casas)}</span>
}

export function Comparar({ avs }: { avs: AvaliacaoResumida[] }) {
  const refs = useReferencias()
  const [idA, setIdA] = useState(avs[1]?.avaliacao.id ?? '')
  const [idB, setIdB] = useState(avs[0]?.avaliacao.id ?? '')
  if (avs.length < 2) return <Alerta tom="info">A comparação fica disponível a partir da segunda avaliação.</Alerta>
  const A = avs.find(a => a.avaliacao.id === idA)
  const B = avs.find(a => a.avaliacao.id === idB)
  const opcoes = avs.map(a => <option key={a.avaliacao.id} value={a.avaliacao.id}>{data(a.avaliacao.data_avaliacao)} ({a.processada?.idade} anos)</option>)

  return (
    <Cartao className="overflow-hidden">
      <div className="grid gap-3 border-b border-borda p-4 sm:grid-cols-2">
        <Selecao rotulo="Avaliação anterior" value={idA} onChange={e => setIdA(e.target.value)}>{opcoes}</Selecao>
        <Selecao rotulo="Avaliação posterior" value={idB} onChange={e => setIdB(e.target.value)}>{opcoes}</Selecao>
      </div>
      {A && B && A.avaliacao.data_avaliacao > B.avaliacao.data_avaliacao && (
        <Alerta tom="aviso" className="m-4">A avaliação "anterior" é mais recente que a "posterior": a variação está invertida.</Alerta>
      )}
      <div className="overflow-x-auto">
        <table className="tabela-movel w-full min-w-[640px] text-sm">
          <thead className="bg-elevada text-left text-xs uppercase tracking-wide text-tinta-fraca">
            <tr>
              <th className="px-4 py-2.5 font-medium">Item</th>
              <th className="px-4 py-2.5 font-medium">{A ? data(A.avaliacao.data_avaliacao) : '—'}</th>
              <th className="px-4 py-2.5 font-medium">{B ? data(B.avaliacao.data_avaliacao) : '—'}</th>
              <th className="px-4 py-2.5 font-medium">Variação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {Object.entries(refs.catalogo.itens).filter(([c]) => (A?.processada && c in A.processada.itens) || (B?.processada && c in B.processada.itens)).map(([c, m]) => {
              const ia = A?.processada?.itens[c]
              const ib = B?.processada?.itens[c]
              const celula = (it: ItemProcessado | undefined, rotulo: string) => (
                <td data-rotulo={rotulo} className="px-4 py-2.5 align-top">
                  <span className="num">{it?.valor != null ? `${numero(it.valor, m.casas_decimais)} ${m.unidade}` : <span className="text-tinta-fraca">{it?.status === 'nao_realizado' ? 'Não realizado' : '—'}</span>}</span>
                  <span className="mt-1 flex flex-wrap gap-1 movel:justify-end"><ChipSaude status={it?.saude?.status} compacto /><ChipDesempenho status={it?.desempenho?.status} /><ChipFaixa faixa={it?.faixa} compacto /></span>
                </td>
              )
              return (
                <tr key={c}>
                  <td className="px-4 py-2.5 align-top font-medium">{m.nome}</td>
                  {celula(ia, A ? data(A.avaliacao.data_avaliacao) : '—')}
                  {celula(ib, B ? data(B.avaliacao.data_avaliacao) : '—')}
                  <td data-rotulo="Variação" className="px-4 py-2.5 align-top"><Variacao a={ia?.valor} b={ib?.valor} casas={m.casas_decimais} sentido={m.sentido} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-borda px-4 py-3 text-xs text-tinta-fraca">
        Verde = melhora, vermelho = piora, conforme o sentido de cada teste. Medidas corporais aparecem sem cor, pois mudam com o crescimento.
        As classificações usam a idade da pessoa em cada data e o protocolo de cada avaliação ({rotuloStatus('saudavel')}/{rotuloStatus('risco')}, categorias de desempenho ou faixas).
      </p>
    </Cartao>
  )
}

// ---------------------------------------------------------------- cadastro
function DadosCadastro({ aluno, instituicao, escolar }: { aluno: Aluno; instituicao?: string; escolar: boolean }) {
  const linhas: [string, React.ReactNode][] = [
    ['Data de nascimento', data(aluno.data_nascimento)],
    ['Sexo', aluno.sexo === 'F' ? 'Feminino' : 'Masculino'],
    [escolar ? 'Instituição' : 'Organização', instituicao ?? '—'],
    ...(escolar
      ? [
          ['Série / turma', [aluno.serie, aluno.turma].filter(Boolean).join(' ') || '—'],
          ['Turno', ({ manha: 'Manhã', tarde: 'Tarde', noite: 'Noite', integral: 'Integral' } as Record<string, string>)[aluno.turno ?? ''] ?? '—'],
          ['Matrícula', aluno.matricula ?? '—'],
        ] as [string, React.ReactNode][]
      : [
          ['Grupo', aluno.turma ?? '—'],
          ['Código / identificação', aluno.matricula ?? '—'],
        ] as [string, React.ReactNode][]),
    ['Deficiência', aluno.possui_deficiencia ? (aluno.deficiencia_descricao || 'Sim (sem descrição)') : 'Não'],
    ['Observações', aluno.observacoes ?? '—'],
  ]
  return (
    <Cartao className="p-5 sm:p-6">
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {linhas.map(([k, v]) => (
          <div key={k}><dt className="text-[13px] text-tinta-fraca">{k}</dt><dd className="mt-0.5 whitespace-pre-line text-[15px]">{v}</dd></div>
        ))}
      </dl>
      <h3 className="mt-6 text-sm font-semibold">Prática esportiva</h3>
      {aluno.praticas_esportivas.length ? (
        <ul className="mt-2 space-y-1.5 text-sm">
          {aluno.praticas_esportivas.map((p, i) => (
            <li key={i} className="rounded-lg bg-elevada px-3 py-2">
              <b>{p.modalidade}</b>
              {[p.frequencia_semanal && `${p.frequencia_semanal}×/semana`, p.duracao_minutos && `${p.duracao_minutos} min/sessão`,
                p.tempo_pratica_meses != null && `há ${p.tempo_pratica_meses} meses`].filter(Boolean).map(t => ` · ${t}`)}
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-sm text-tinta-fraca">Nenhuma informada.</p>}
    </Cartao>
  )
}
