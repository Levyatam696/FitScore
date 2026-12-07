import { Activity, ArrowRight, CalendarCheck, ClipboardList, CloudUpload, HeartPulse, Plus, Ruler, Timer, TrendingUp, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { COR, DicaGrafico, EIXO, Sparkline } from '../components/graficos'
import {
  Avatar, Botao, CabecalhoPagina, Cartao, Carregando, ChipFaixa, ChipSaude, Estatistica, Selecao, Tendencia, TituloSecao, Vazio,
} from '../components/ui'
import { useContagensFila, useReferencia, useReferencias, useSessao } from '../contexto'
import { useAlunos, useAvaliacoesProcessadas, useInstituicoes, type AvaliacaoComContexto } from '../lib/dados'
import { data, ESTILO_DESEMPENHO, ESTILO_NIVEL, ESTILO_SAUDE, ORDEM_DESEMPENHO, plural, ROTULO_DESEMPENHO } from '../lib/formato'
import type { CategoriaDesempenho, NivelFaixa } from '../lib/tipos'

function BarraEmpilhada({ partes, total, alta }: { partes: { valor: number; cor: string; rotulo: string }[]; total: number; alta?: boolean }) {
  return (
    <div className={`flex w-full gap-[2px] overflow-hidden rounded-full bg-white/[0.05] ${alta ? 'h-2.5' : 'h-2'}`} role="img"
      aria-label={partes.map(p => `${p.rotulo}: ${p.valor}`).join(', ')}>
      {partes.map(p => p.valor > 0 && (
        <div key={p.rotulo} className="h-full transition-[width] duration-700 ease-suave first:rounded-l-full last:rounded-r-full"
          style={{ width: `${(p.valor / total) * 100}%`, background: p.cor }} title={`${p.rotulo}: ${p.valor}`} />
      ))}
    </div>
  )
}

function Legenda({ itens }: { itens: { cor: string; rotulo: string }[] }) {
  return (
    <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-tinta-fraca">
      {itens.map(i => <span key={i.rotulo} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: i.cor }} />{i.rotulo}</span>)}
    </div>
  )
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const isoDia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const diasAtras = (n: number) => isoDia(new Date(Date.now() - n * 86400_000))

export default function Painel() {
  const { usuario } = useSessao()
  const ref = useReferencia()
  const refs = useReferencias()
  const navegar = useNavigate()
  const instituicoes = useInstituicoes()
  const alunos = useAlunos()
  const todas = useAvaliacoesProcessadas()
  const fila = useContagensFila()
  const [inst, setInst] = useState('')

  const avs = useMemo(() => (todas ?? []).filter(a => !inst || a.aluno.instituicao_id === inst), [todas, inst])
  // "Pessoas ativas": cadastro ativo (inativos, ex.: transferidos, ficam fora, como na lista de pessoas).
  const alunosFiltrados = (alunos ?? []).filter(a => a.ativo !== false && (!inst || a.instituicao_id === inst))

  // Avaliações de cada pessoa, da mais recente para a mais antiga (a lista já vem nessa ordem).
  const porPessoa = useMemo(() => {
    const m = new Map<string, AvaliacaoComContexto[]>()
    for (const a of avs) if (a.processada) m.set(a.aluno.id, [...(m.get(a.aluno.id) ?? []), a])
    return m
  }, [avs])
  const ultimaPorAluno = useMemo(() => [...porPessoa.values()].map(l => l[0]), [porPessoa])

  const emAndamento = avs.filter(a => a.processada && !a.processada.resumo.completa)
  const limite30 = diasAtras(30)
  const limite60 = diasAtras(60)
  const recentes30 = avs.filter(a => a.avaliacao.data_avaliacao >= limite30).length
  const anteriores30 = avs.filter(a => a.avaliacao.data_avaliacao >= limite60 && a.avaliacao.data_avaliacao < limite30).length

  // Avaliações por semana (últimas 12) e por mês (últimos 12), pela data da avaliação.
  const semanas = useMemo(() => Array.from({ length: 12 }, (_, i) => {
    const fim = diasAtras((11 - i) * 7), ini = diasAtras((12 - i) * 7)
    return avs.filter(a => a.avaliacao.data_avaliacao > ini && a.avaliacao.data_avaliacao <= fim).length
  }), [avs])
  const meses = useMemo(() => {
    const hoje = new Date()
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - 11 + i, 1)
      const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const doMes = avs.filter(a => a.avaliacao.data_avaliacao.startsWith(chave))
      return {
        chave, rotulo: `${MESES[d.getMonth()]}${d.getMonth() === 0 || i === 0 ? ` ${String(d.getFullYear()).slice(2)}` : ''}`,
        completo: `${MESES[d.getMonth()]} de ${d.getFullYear()}`,
        total: doMes.length, pessoas: new Set(doMes.map(a => a.aluno.id)).size,
      }
    })
  }, [avs])

  // Evolução: duas avaliações mais recentes de cada pessoa, testes com sentido definido (mesma regra da aba Comparar).
  const evolucao = useMemo(() => {
    const porItem = new Map<string, { melhorou: number; manteve: number; piorou: number }>()
    let pessoas = 0
    for (const lista of porPessoa.values()) {
      if (lista.length < 2) continue
      const [b, a] = [lista[0].processada!, lista[1].processada!]
      let comparou = false
      for (const [codigo, meta] of Object.entries(refs.catalogo.itens)) {
        if (meta.sentido !== 'maior_melhor' && meta.sentido !== 'menor_melhor') continue
        const va = a.itens[codigo]?.valor, vb = b.itens[codigo]?.valor
        if (va == null || vb == null) continue
        comparou = true
        const d = Math.round((vb - va) * 10 ** meta.casas_decimais) / 10 ** meta.casas_decimais
        const c = porItem.get(codigo) ?? { melhorou: 0, manteve: 0, piorou: 0 }
        if (d === 0) c.manteve++
        else if ((d > 0) === (meta.sentido === 'maior_melhor')) c.melhorou++
        else c.piorou++
        porItem.set(codigo, c)
      }
      if (comparou) pessoas++
    }
    const itens = [...porItem.entries()].map(([codigo, c]) => ({ codigo, nome: refs.catalogo.itens[codigo].nome, ...c, total: c.melhorou + c.manteve + c.piorou }))
      .sort((x, y) => y.total - x.total || x.nome.localeCompare(y.nome))
    const soma = itens.reduce((s, i) => ({ melhorou: s.melhorou + i.melhorou, manteve: s.manteve + i.manteve, piorou: s.piorou + i.piorou }), { melhorou: 0, manteve: 0, piorou: 0 })
    return { pessoas, itens, ...soma, total: soma.melhorou + soma.manteve + soma.piorou }
  }, [porPessoa, refs])

  const saude = Object.entries(ref.tabela.saude.criterios).map(([codigo, crit]) => {
    let saudavel = 0, risco = 0
    for (const a of ultimaPorAluno) {
      const s = a.processada!.itens[codigo]?.saude?.status
      if (s === 'saudavel') saudavel++
      if (s === 'risco') risco++
    }
    return { codigo, nome: crit.nome, saudavel, risco }
  })
  const temSaude = saude.some(s => s.saudavel + s.risco > 0)

  const desempenho = Object.keys(ref.tabela.desempenho.criterios).map(codigo => {
    const cont = Object.fromEntries(ORDEM_DESEMPENHO.map(c => [c, 0])) as Record<CategoriaDesempenho, number>
    for (const a of ultimaPorAluno) {
      const s = a.processada!.itens[codigo]?.desempenho?.status
      if (s && s in cont) cont[s as CategoriaDesempenho]++
    }
    return { codigo, nome: ref.catalogo.itens[codigo].nome, cont, total: Object.values(cont).reduce((x, y) => x + y, 0) }
  })
  const temDesempenho = desempenho.some(d => d.total > 0)

  // Faixas (protocolos de adultos): distribuição da avaliação mais recente de cada pessoa, por item.
  const faixas = useMemo(() => {
    const m = new Map<string, Map<string, { rotulo: string; nivel: NivelFaixa; n: number }>>()
    for (const a of ultimaPorAluno) {
      for (const [codigo, it] of Object.entries(a.processada!.itens)) {
        const f = it.faixa
        if (!f || !f.nivel || f.status === 'nao_aplicavel' || f.status === 'sem_referencia') continue
        const porFaixa = m.get(codigo) ?? new Map()
        const atual = porFaixa.get(f.status) ?? { rotulo: f.rotulo ?? f.status, nivel: f.nivel, n: 0 }
        atual.n++
        porFaixa.set(f.status, atual)
        m.set(codigo, porFaixa)
      }
    }
    const ordem: NivelFaixa[] = ['adequado', 'atencao', 'alerta', 'neutro']
    return [...m.entries()].map(([codigo, f]) => {
      const partes = [...f.values()].sort((x, y) => ordem.indexOf(x.nivel) - ordem.indexOf(y.nivel))
      return { codigo, nome: refs.catalogo.itens[codigo]?.nome ?? codigo, partes, total: partes.reduce((s, p) => s + p.n, 0) }
    })
  }, [ultimaPorAluno, refs])

  if (!todas || !alunos || !instituicoes) return <Carregando />
  const primeiroNome = usuario?.nome.split(' ')[0]
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
  const totalMeses = meses.reduce((s, m) => s + m.total, 0)
  const pctMelhora = evolucao.total ? Math.round((evolucao.melhorou / evolucao.total) * 100) : 0

  return (
    <div className="animar-entrada">
      <CabecalhoPagina
        titulo={`Olá, ${primeiroNome}`}
        subtitulo={<span className="first-letter:uppercase">{hoje}</span>}
        acoes={instituicoes.length > 1 && (
          <Selecao aria-label="Filtrar por instituição" value={inst} onChange={e => setInst(e.target.value)} className="w-full sm:w-64">
            <option value="">Todas as organizações</option>
            {instituicoes.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
          </Selecao>
        )}
      />

      {!instituicoes.length ? (
        <Cartao>
          <Vazio icone={<ClipboardList className="size-6" />} titulo="Vamos começar"
            descricao="Cadastre a escola, academia, equipe, clínica ou projeto onde as avaliações acontecem. Depois, cadastre as pessoas avaliadas e registre a primeira avaliação."
            acao={<Botao icone={<Plus className="size-4" />} onClick={() => navegar('/instituicoes?nova=1')}>Cadastrar instituição</Botao>} />
        </Cartao>
      ) : (
        <div className="space-y-4 sm:space-y-5">
          {/* Indicadores */}
          <div className="escalonar grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Estatistica rotulo="Pessoas ativas" valor={alunosFiltrados.length} icone={<Users />}
              detalhe={alunosFiltrados.length
                ? `${plural(ultimaPorAluno.length, 'com avaliação', 'com avaliação')} · ${Math.round((Math.min(ultimaPorAluno.length, alunosFiltrados.length) / alunosFiltrados.length) * 100)}% do total`
                : 'nenhum cadastro ativo'} />
            <Estatistica rotulo="Avaliações · 30 dias" valor={recentes30} icone={<CalendarCheck />}
              tendencia={(recentes30 || anteriores30) ? <Tendencia delta={recentes30 - anteriores30} melhorQuando="neutro" /> : undefined}
              detalhe={`${anteriores30.toLocaleString('pt-BR')} nos 30 dias anteriores · ${avs.length.toLocaleString('pt-BR')} no total`}
              grafico={semanas.some(Boolean) ? <Sparkline rotulo="Avaliações por semana, últimas 12 semanas" dados={semanas} /> : undefined} />
            <Estatistica rotulo="Em andamento" valor={emAndamento.length} icone={<Timer />} detalhe="avaliações com itens ainda não registrados" />
            <Estatistica rotulo="Sincronização" valor={fila.total} tom={fila.erros || fila.conflitos ? 'alerta' : 'marca'} icone={<CloudUpload />}
              detalhe={fila.erros || fila.conflitos ? `${fila.erros + fila.conflitos} precisam de atenção` : fila.total ? 'alterações serão enviadas automaticamente' : 'tudo enviado ao servidor'} />
          </div>

          {/* Atividade + evolução */}
          <div className="escalonar grid gap-4 sm:gap-5 xl:grid-cols-[1.55fr_1fr]">
            <Cartao className="p-5 sm:p-6 movel:p-4">
              <TituloSecao icone={<Activity />} titulo="Atividade de avaliação"
                descricao="Avaliações por mês, pela data de aplicação — últimos 12 meses (em vermelho, o mês atual)"
                acao={<div className="text-right"><p className="numero-destaque text-2xl leading-none">{totalMeses.toLocaleString('pt-BR')}</p><p className="mt-1 text-[11px] text-tinta-fraca">no período</p></div>} />
              <div className="mt-5 h-56 sm:h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={meses} margin={{ top: 8, right: 4, bottom: 0, left: -18 }} barCategoryGap="22%">
                    <CartesianGrid stroke={COR.grade} vertical={false} />
                    <XAxis dataKey="rotulo" tick={EIXO} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={8} dy={6} />
                    <YAxis tick={EIXO} tickLine={false} axisLine={false} allowDecimals={false} width={44} />
                    <Tooltip cursor={{ fill: 'rgb(255 255 255 / 0.03)' }} content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const m = payload[0].payload as (typeof meses)[number]
                      return (
                        <DicaGrafico titulo={m.completo}>
                          <p><span className="num font-semibold">{m.total}</span> {m.total === 1 ? 'avaliação' : 'avaliações'}</p>
                          <p className="text-tinta-fraca">{plural(m.pessoas, 'pessoa avaliada', 'pessoas avaliadas')}</p>
                        </DicaGrafico>
                      )
                    }} />
                    <Bar dataKey="total" radius={[5, 5, 1, 1]} maxBarSize={38} animationDuration={700}>
                      {meses.map((m, i) => <Cell key={m.chave} fill={i === meses.length - 1 ? COR.marca : m.total ? '#3a3a3a' : '#1f1f1f'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Cartao>

            <Cartao className="flex flex-col p-5 sm:p-6 movel:p-4">
              <TituloSecao icone={<TrendingUp />} titulo="Evolução entre avaliações"
                descricao="Duas avaliações mais recentes de cada pessoa, nos testes em que maior ou menor é melhor" />
              {evolucao.total ? (
                <>
                  <div className="mt-5 flex items-end gap-3">
                    <p className="numero-destaque text-[40px] leading-none">{pctMelhora}<span className="text-2xl text-tinta-fraca">%</span></p>
                    <p className="pb-1 text-[13px] leading-snug text-tinta-suave">dos resultados melhoraram<br /><span className="text-tinta-fraca">{plural(evolucao.pessoas, 'pessoa comparada', 'pessoas comparadas')}</span></p>
                  </div>
                  <div className="mt-4">
                    <BarraEmpilhada alta total={evolucao.total} partes={[
                      { valor: evolucao.melhorou, cor: 'var(--color-sucesso)', rotulo: 'Melhorou' },
                      { valor: evolucao.manteve, cor: '#3a3a3a', rotulo: 'Manteve' },
                      { valor: evolucao.piorou, cor: 'var(--color-perigo)', rotulo: 'Piorou' },
                    ]} />
                    <div className="num mt-2 flex justify-between text-xs text-tinta-fraca">
                      <span><b className="text-sucesso">{evolucao.melhorou}</b> melhoraram</span>
                      <span><b className="text-tinta-suave">{evolucao.manteve}</b> iguais</span>
                      <span><b className="text-perigo">{evolucao.piorou}</b> pioraram</span>
                    </div>
                  </div>
                  <ul className="mt-5 space-y-2.5 border-t border-borda pt-4">
                    {evolucao.itens.slice(0, 5).map(i => (
                      <li key={i.codigo} className="grid grid-cols-[1fr_88px] items-center gap-3 text-[13px]">
                        <span className="truncate text-tinta-suave" title={i.nome}>{i.nome}</span>
                        <BarraEmpilhada total={i.total} partes={[
                          { valor: i.melhorou, cor: 'var(--color-sucesso)', rotulo: 'Melhorou' },
                          { valor: i.manteve, cor: '#3a3a3a', rotulo: 'Manteve' },
                          { valor: i.piorou, cor: 'var(--color-perigo)', rotulo: 'Piorou' },
                        ]} />
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
                  <TrendingUp className="size-6 text-tinta-fraca" />
                  <p className="mt-3 max-w-60 text-sm text-tinta-fraca">A evolução aparece quando uma pessoa tiver pelo menos duas avaliações com os mesmos testes.</p>
                </div>
              )}
            </Cartao>
          </div>

          {/* Classificações + listas */}
          <div className="escalonar grid items-start gap-4 sm:gap-5 xl:grid-cols-[1.55fr_1fr]">
            <div className="space-y-4 sm:space-y-5">
              {(temSaude || !faixas.length) && (
                <Cartao className="p-5 sm:p-6 movel:p-4">
                  <TituloSecao icone={<HeartPulse />} titulo="Saúde — avaliação mais recente de cada pessoa"
                    descricao="Critérios de aptidão física relacionada à saúde do PROESP-Br (6 a 17 anos)" />
                  {temSaude ? (
                    <ul className="mt-5 space-y-4">
                      {saude.map(s => {
                        const total = s.saudavel + s.risco
                        return (
                          <li key={s.codigo}>
                            <div className="mb-2 flex items-baseline justify-between gap-3 text-[13.5px] movel:flex-wrap movel:gap-y-0.5">
                              <span className="font-medium text-tinta">{s.nome}</span>
                              <span className="num shrink-0 text-xs text-tinta-fraca">
                                {total ? <><b className="font-semibold text-perigo">{s.risco}</b> em risco · <b className="font-semibold text-tinta-suave">{Math.round((s.saudavel / total) * 100)}%</b> saudáveis</> : 'sem dados'}
                              </span>
                            </div>
                            <BarraEmpilhada total={Math.max(total, 1)} partes={[
                              { valor: s.saudavel, cor: ESTILO_SAUDE.saudavel.cor, rotulo: 'Zona saudável' },
                              { valor: s.risco, cor: ESTILO_SAUDE.risco.cor, rotulo: 'Zona de risco' },
                            ]} />
                          </li>
                        )
                      })}
                    </ul>
                  ) : <p className="mt-6 text-sm text-tinta-fraca">As classificações aparecerão aqui após as primeiras avaliações pelo PROESP-Br.</p>}
                  {temSaude && <Legenda itens={[{ cor: ESTILO_SAUDE.saudavel.cor, rotulo: 'Zona saudável' }, { cor: ESTILO_SAUDE.risco.cor, rotulo: 'Zona de risco' }]} />}
                </Cartao>
              )}

              {faixas.length > 0 && (
                <Cartao className="p-5 sm:p-6 movel:p-4">
                  <TituloSecao icone={<Ruler />} titulo="Indicadores antropométricos — adultos"
                    descricao="Avaliação mais recente de cada pessoa, pelas faixas do protocolo (triagem, não diagnóstico)" />
                  <ul className="mt-5 space-y-4">
                    {faixas.map(f => (
                      <li key={f.codigo}>
                        <div className="mb-2 flex items-baseline justify-between gap-3 text-[13.5px] movel:flex-wrap movel:gap-y-0.5">
                          <span className="font-medium text-tinta">{f.nome}</span>
                          <span className="num shrink-0 text-xs text-tinta-fraca">{plural(f.total, 'pessoa', 'pessoas')}</span>
                        </div>
                        <BarraEmpilhada total={f.total} partes={f.partes.map(p => ({ valor: p.n, cor: ESTILO_NIVEL[p.nivel].cor, rotulo: p.rotulo }))} />
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {f.partes.map(p => (
                            <span key={p.rotulo} className="inline-flex max-w-full items-center gap-1.5 text-xs">
                              <ChipFaixa faixa={{ status: p.rotulo, rotulo: p.rotulo, nivel: p.nivel }} />
                              <span className="num text-tinta-fraca">{p.n}</span>
                            </span>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </Cartao>
              )}
            </div>

            <div className="space-y-4 sm:space-y-5">
            <Cartao className="flex flex-col p-5 sm:p-6 movel:p-4">
              <TituloSecao icone={<Timer />} titulo="Continuar avaliações" descricao="Avaliações com itens ainda não registrados"
                acao={emAndamento.length > 6 ? <Link to="/avaliacoes" className="text-[13px] font-medium text-marca-texto hover:underline movel:-my-2.5 movel:inline-flex movel:min-h-10 movel:items-center">Ver todas</Link> : undefined} />
              {emAndamento.length ? (
                <ul className="-mx-2 mt-4 space-y-0.5">
                  {emAndamento.slice(0, 6).map(a => {
                    const r = a.processada!.resumo
                    const feitos = r.registrados + r.nao_realizados
                    const pct = Math.round((feitos / r.total_itens) * 100)
                    return (
                      <li key={a.avaliacao.id}>
                        <Link to={`/avaliacoes/${a.avaliacao.id}`} className="group flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-white/[0.03]">
                          <Avatar nome={a.aluno.nome} tamanho="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-tinta">{a.aluno.nome}</span>
                            <span className="mt-1.5 flex items-center gap-2.5">
                              <span className="h-1 w-24 overflow-hidden rounded-full bg-white/[0.07]">
                                <span className="block h-full rounded-full bg-marca transition-[width] duration-700 ease-suave" style={{ width: `${pct}%` }} />
                              </span>
                              <span className="num text-xs text-tinta-fraca">{feitos}/{r.total_itens} · {data(a.avaliacao.data_avaliacao)}</span>
                            </span>
                          </span>
                          <ArrowRight className="size-4 text-tinta-fraca transition group-hover:translate-x-0.5 group-hover:text-marca" />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-sm text-tinta-fraca">
                  Nenhuma avaliação em andamento.
                  <Botao variante="suave" tamanho="sm" className="mt-4" icone={<Plus className="size-4" />} onClick={() => navegar('/avaliacoes/nova')}>Nova avaliação</Botao>
                </div>
              )}
            </Cartao>

            <Cartao className="p-5 sm:p-6 movel:p-4">
              <TituloSecao icone={<ClipboardList />} titulo="Avaliações recentes"
                acao={avs.length ? <Link to="/avaliacoes" className="text-[13px] font-medium text-marca-texto hover:underline movel:-my-2.5 movel:inline-flex movel:min-h-10 movel:items-center">Ver todas</Link> : undefined} />
              {avs.length ? (
                <ul className="-mx-2 mt-3">
                  {avs.slice(0, 6).map(a => (
                    <li key={a.avaliacao.id}>
                      <Link to={`/avaliacoes/${a.avaliacao.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-white/[0.03]">
                        <Avatar nome={a.aluno.nome} tamanho="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-tinta">{a.aluno.nome}</span>
                          <span className="num block text-xs text-tinta-fraca">{data(a.avaliacao.data_avaliacao)} · {a.processada?.idade} anos</span>
                        </span>
                        {a.processada && (a.processada.resumo.saude_risco
                          ? <ChipSaude status="risco" compacto />
                          : a.processada.resumo.saude_saudavel ? <ChipSaude status="saudavel" compacto /> : null)}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-4 text-sm text-tinta-fraca">Nenhuma avaliação registrada ainda.</p>}
            </Cartao>
            </div>
          </div>

          {temDesempenho && (
            <div className="escalonar">
              <Cartao className="p-5 sm:p-6 movel:p-4">
                <TituloSecao icone={<Activity />} titulo="Desempenho motor — distribuição por teste"
                  descricao="Avaliação mais recente de cada pessoa, por categoria de percentil (PROESP-Br)" />
                <ul className="mt-5 grid gap-x-10 gap-y-4 lg:grid-cols-2">
                  {desempenho.filter(d => d.total).map(d => (
                    <li key={d.codigo}>
                      <div className="mb-2 flex justify-between gap-3 text-[13.5px]">
                        <span className="font-medium text-tinta">{d.nome}</span>
                        <span className="num shrink-0 text-xs text-tinta-fraca">{plural(d.total, 'pessoa', 'pessoas')}</span>
                      </div>
                      <BarraEmpilhada total={d.total} partes={ORDEM_DESEMPENHO.map(c => ({ valor: d.cont[c], cor: ESTILO_DESEMPENHO[c].cor, rotulo: ROTULO_DESEMPENHO[c] }))} />
                    </li>
                  ))}
                </ul>
                <Legenda itens={ORDEM_DESEMPENHO.map(c => ({ cor: ESTILO_DESEMPENHO[c].cor, rotulo: ROTULO_DESEMPENHO[c] }))} />
              </Cartao>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
