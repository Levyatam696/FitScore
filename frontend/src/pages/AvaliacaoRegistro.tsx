import { clsx } from 'clsx'
import {
  ArrowLeft, Ban, Calculator, Check, ChevronLeft, ChevronRight, CircleDashed, CloudOff, ExternalLink, FileText, Info, ListChecks, Trash2, Undo2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import {
  Alerta, AreaTexto, Avatar, Botao, Campo, Carregando, Cartao, ChipDesempenho, ChipFaixa, ChipSaude, Confirmar, Dialogo, Selecao, Selo,
} from '../components/ui'
import { useReferencias } from '../contexto'
import { arredondar, hojeIso } from '../lib/calculos'
import { melhorTentativa, processarAvaliacao, ValorInvalido, validarValor } from '../lib/classificacao'
import { useAluno, useAvaliacao, useNaoSincronizados } from '../lib/dados'
import { data, lerNumero, numero, paraTexto, ROTULO_DESEMPENHO } from '../lib/formato'
import { classifica, etapasDeAplicacao, protocoloDaAvaliacao } from '../lib/referencia'
import { excluir, salvar } from '../lib/repo'
import type { Aluno, Avaliacao, AvaliacaoProcessada, ItemCatalogo, ItemProcessado, Referencia } from '../lib/tipos'

const MOTIVOS = ['Ausente', 'Recusou-se', 'Lesão ou condição de saúde', 'Falta de material ou condições', 'Outro']

type Etapa = 'contexto' | `dia${number}` | 'resumo'

/** Lê e valida o texto digitado de um item. */
function interpretar(ref: Referencia, item: string, texto: string): { valor: number | null; erro: string | null } {
  const n = lerNumero(texto)
  if (n === null) return { valor: null, erro: null }
  if (Number.isNaN(n)) return { valor: null, erro: 'Número inválido.' }
  try {
    return { valor: validarValor(ref, item, n), erro: null }
  } catch (e) {
    return { valor: null, erro: e instanceof ValorInvalido ? e.message : String(e) }
  }
}

export default function AvaliacaoRegistro() {
  const { id } = useParams()
  const av = useAvaliacao(id)
  const aluno = useAluno(av?.aluno_id)
  if (av === null) return <Cartao className="p-8 text-center text-tinta-suave">Avaliação não encontrada ou excluída. <Link className="text-marca-texto underline" to="/avaliacoes">Ver avaliações</Link></Cartao>
  if (!av || aluno === undefined) return <Carregando />
  if (aluno === null) return <Cartao className="p-8 text-center text-tinta-suave">A pessoa avaliada nesta avaliação não está disponível.</Cartao>
  return <Registro key={av.id} av={av} aluno={aluno} />
}

function Registro({ av, aluno }: { av: Avaliacao; aluno: Aluno }) {
  // Cada avaliação usa o seu protocolo (PROESP-Br, adultos, registro livre…) e só os itens escolhidos.
  const ref = protocoloDaAvaliacao(useReferencias(), av)
  const navegar = useNavigate()
  const [params, setParams] = useSearchParams()
  const naoSinc = useNaoSincronizados()
  const etapas = etapasDeAplicacao(ref, av.itens_selecionados)
  const ehProesp = !ref.tabela.ordem_aplicacao  // formato anterior: ordem de aplicação do manual PROESP-Br

  // Rascunho do que está sendo digitado (texto livre) e itens com edição não salva.
  const [textos, setTextos] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(av.resultados).map(([k, v]) => [k, paraTexto(v)])))
  const sujos = useRef(new Set<string>())
  const [confirmarExclusao, setConfirmarExclusao] = useState(false)

  // Atualizações vindas da sincronização: refletem nos campos que não estão sendo editados.
  useEffect(() => {
    setTextos(t => {
      const novo = { ...t }
      let mudou = false
      for (const codigo of Object.keys(ref.catalogo.itens)) {
        if (sujos.current.has(codigo)) continue
        const salvo = paraTexto(av.resultados[codigo])
        if ((novo[codigo] ?? '') !== salvo) { novo[codigo] = salvo; mudou = true }
      }
      return mudou ? novo : t
    })
  }, [av.resultados, ref])

  const etapaPadrao: Etapa = (() => {
    const p = processarAvaliacao(ref, { sexo: aluno.sexo, dataNascimento: aluno.data_nascimento, dataAvaliacao: av.data_avaliacao, valores: av.resultados, naoRealizados: av.nao_realizados, itensSelecionados: av.itens_selecionados })
    const dia = etapas.find(e => e.itens.some(c => p.itens[c]?.status === 'pendente'))
    return dia ? `dia${dia.dia}` : 'resumo'
  })()
  const etapa = (params.get('etapa') as Etapa | null) ?? etapaPadrao
  const irPara = (e: Etapa) => { setParams({ etapa: e }, { replace: true }); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  // Valores efetivos = salvos + rascunhos válidos (resultado em tempo real enquanto digita).
  const efetivos = useMemo(() => {
    const v: Record<string, number> = { ...av.resultados }
    for (const [c, t] of Object.entries(textos)) {
      const r = interpretar(ref, c, t)
      if (r.valor !== null) v[c] = r.valor
      else if (!t.trim()) delete v[c]
    }
    return v
  }, [av.resultados, textos, ref])

  const proc = useMemo(() => processarAvaliacao(ref, {
    sexo: aluno.sexo, dataNascimento: aluno.data_nascimento, dataAvaliacao: av.data_avaliacao, valores: efetivos, naoRealizados: av.nao_realizados,
    itensSelecionados: av.itens_selecionados,
  }), [ref, aluno, av.data_avaliacao, efetivos, av.nao_realizados, av.itens_selecionados])

  const rotulo = `Avaliação de ${aluno.nome} (${data(av.data_avaliacao)})`
  async function gravar(parcial: Partial<Avaliacao>) {
    try {
      await salvar('avaliacao', { ...av, ...parcial }, rotulo)
    } catch (e) {
      toast.error(`Não foi possível salvar: ${(e as Error).message}`)
    }
  }

  async function confirmarItem(codigo: string, explicito?: string) {
    sujos.current.delete(codigo)
    const t = explicito ?? textos[codigo] ?? ''
    const r = interpretar(ref, codigo, t)
    if (r.erro) return
    const atual = av.resultados[codigo] ?? null
    if (r.valor === atual) return
    const resultados = { ...av.resultados }
    if (r.valor === null) delete resultados[codigo]
    else resultados[codigo] = r.valor
    await gravar({ resultados })
  }

  async function marcarNaoRealizado(codigo: string, motivo: string | null) {
    sujos.current.delete(codigo)
    const resultados = { ...av.resultados }
    delete resultados[codigo]
    setTextos(t => ({ ...t, [codigo]: '' }))
    await gravar({ resultados, nao_realizados: { ...av.nao_realizados, [codigo]: motivo } })
  }

  async function desfazerNaoRealizado(codigo: string) {
    const nr = { ...av.nao_realizados }
    delete nr[codigo]
    await gravar({ nao_realizados: nr })
  }

  // Celular: a faixa de etapas rola de lado; mantém a etapa atual à vista (só na horizontal, sem mexer na página).
  const faixaEtapas = useRef<HTMLElement>(null)
  useEffect(() => {
    const faixa = faixaEtapas.current
    const ativa = faixa?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!faixa || !ativa || !window.matchMedia('screen and (width < 48rem)').matches) return
    faixa.scrollTo({ left: ativa.parentElement!.offsetLeft - 16, behavior: 'smooth' })
  }, [etapa])

  const ordem: Etapa[] = ['contexto', ...etapas.map(e => `dia${e.dia}` as Etapa), 'resumo']
  const indice = Math.max(0, ordem.indexOf(etapa))
  const diaAtual = etapas.find(e => `dia${e.dia}` === etapa)

  const statusEtapa = (e: Etapa): 'completa' | 'parcial' | 'vazia' => {
    if (e === 'contexto') return av.horario || av.temperatura_c != null || av.local ? 'completa' : 'vazia'
    if (e === 'resumo') return proc.resumo.completa ? 'completa' : 'vazia'
    const d = etapas.find(x => `dia${x.dia}` === e)!
    const feitos = d.itens.filter(c => proc.itens[c]?.status !== 'pendente').length
    return feitos === d.itens.length ? 'completa' : feitos ? 'parcial' : 'vazia'
  }

  return (
    <div className="animar-entrada">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Link to={`/alunos/${aluno.id}`} className="mb-2 inline-flex items-center gap-1 text-sm text-tinta-suave hover:text-tinta movel:-ml-1 movel:min-h-10 movel:pl-1 movel:pr-2"><ArrowLeft className="size-4" />{aluno.nome}</Link>
          <div className="flex items-center gap-3">
            <Avatar nome={aluno.nome} sexo={aluno.sexo} />
            <div className="min-w-0">
              <h1 className="truncate text-[22px] font-semibold tracking-tight sm:text-2xl movel:whitespace-normal movel:text-xl">Avaliação de {data(av.data_avaliacao)}</h1>
              <p className="flex flex-wrap items-center gap-2 text-sm text-tinta-suave">
                {aluno.sexo === 'F' ? 'Feminino' : 'Masculino'} · {proc.idade} anos na data
                <Selo tom="marca">{ref.tabela.titulo}</Selo>
                {naoSinc.has(`avaliacao:${av.id}`)
                  ? <Selo tom="aviso"><CloudOff className="size-3" />Salvo no aparelho</Selo>
                  : <Selo tom="sucesso"><Check className="size-3" />Sincronizado</Selo>}
              </p>
            </div>
          </div>
        </div>
        <div className="flex gap-2 movel:[&>*]:flex-1">
          <Botao variante="secundario" icone={<FileText className="size-4" />} onClick={() => navegar(`/avaliacoes/${av.id}/relatorio`)}>Relatório</Botao>
        </div>
      </div>

      {classifica(ref) && !proc.faixa_etaria_coberta && (
        <Alerta tom="aviso" className="mb-4" titulo="Sem tabela de referência para esta idade">
          O protocolo {ref.tabela.titulo} cobre {ref.tabela.faixa_etaria.min} a {ref.tabela.faixa_etaria.max} anos. Os valores serão guardados, mas não classificados.
        </Alerta>
      )}
      {!classifica(ref) && (
        <Alerta tom="info" className="mb-4" titulo="Protocolo sem classificação">
          Os resultados são registrados e acompanhados ao longo do tempo, sem comparação com tabelas de referência.
        </Alerta>
      )}

      {/* etapas */}
      <nav ref={faixaEtapas} aria-label="Etapas" className="sem-impressao -mx-4 mb-5 overflow-x-auto px-4 movel:snap-x movel:scroll-px-4 movel:[scrollbar-width:none]">
        <ol className="flex min-w-max gap-2">
          {ordem.map((e, i) => {
            const st = statusEtapa(e)
            const ativa = e === etapa
            const nome = e === 'contexto' ? 'Contexto' : e === 'resumo' ? 'Resumo' : etapas.find(x => `dia${x.dia}` === e)?.rotulo ?? `Dia ${e.slice(3)}`
            return (
              <li key={e} className="movel:snap-start">
                <button onClick={() => irPara(e)} aria-current={ativa ? 'step' : undefined}
                  className={clsx('flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium ring-1 ring-inset transition movel:min-h-11',
                    ativa ? 'bg-marca text-white ring-marca' : 'bg-superficie text-tinta-suave ring-borda hover:text-tinta')}>
                  <span className={clsx('grid size-5 place-items-center rounded-full text-[11px] font-bold',
                    ativa ? 'bg-superficie/20' : st === 'completa' ? 'bg-sucesso/15 text-sucesso' : st === 'parcial' ? 'bg-aviso/15 text-aviso' : 'bg-elevada text-tinta-fraca')}>
                    {st === 'completa' && !ativa ? <Check className="size-3" /> : i + 1}
                  </span>
                  {nome}
                </button>
              </li>
            )
          })}
        </ol>
      </nav>

      {etapa === 'contexto' && <Contexto av={av} aluno={aluno} gravar={gravar} />}

      {diaAtual && (
        <>
          <Cartao className="mb-4 flex items-start gap-3 p-4">
            <ListChecks className="mt-0.5 size-5 shrink-0 text-marca-texto" />
            <p className="text-sm text-tinta-suave">
              {ehProesp
                ? <><b className="text-tinta">Dia {diaAtual.dia} de {etapas.length}</b> da divisão sugerida pelo manual PROESP-Br (seção 9.1).</>
                : <><b className="text-tinta">{diaAtual.rotulo ?? `Etapa ${diaAtual.dia}`}</b> — {ref.catalogo.ordem_aplicacao.fonte}</>}
              {' '}Os itens podem ser registrados em qualquer ordem e em dias diferentes.
              {' '}<Link to="/orientacoes" className="font-medium text-marca-texto underline-offset-2 hover:underline">Ver orientações completas</Link>
            </p>
          </Cartao>
          <div className="space-y-4">
            {diaAtual.itens.map(codigo => (
              <ItemTeste key={codigo} ref_={ref} codigo={codigo} meta={ref.catalogo.itens[codigo]} proc={proc}
                texto={textos[codigo] ?? ''} naoRealizado={codigo in av.nao_realizados} motivo={av.nao_realizados[codigo] ?? null}
                aoDigitar={t => { sujos.current.add(codigo); setTextos(x => ({ ...x, [codigo]: t })) }}
                aoConfirmar={() => confirmarItem(codigo)}
                aoDefinir={t => { setTextos(x => ({ ...x, [codigo]: t })); void confirmarItem(codigo, t) }}
                aoNaoRealizar={m => marcarNaoRealizado(codigo, m)}
                aoDesfazer={() => desfazerNaoRealizado(codigo)} />
            ))}
            {diaAtual.dia === etapas[0].dia && <Indices proc={proc} ref_={ref} />}
          </div>
        </>
      )}

      {etapa === 'resumo' && <Resumo proc={proc} ref_={ref} irPara={irPara} etapas={etapas} />}

      <div className="mt-6 flex items-center justify-between gap-2">
        <Botao variante="secundario" icone={<ChevronLeft className="size-4" />} disabled={indice === 0} onClick={() => irPara(ordem[indice - 1])}>Anterior</Botao>
        {etapa === 'resumo'
          ? <Botao icone={<FileText className="size-4" />} onClick={() => navegar(`/avaliacoes/${av.id}/relatorio`)}>Ver relatório</Botao>
          : <Botao onClick={() => irPara(ordem[indice + 1])}>Próximo<ChevronRight className="size-4" /></Botao>}
      </div>

      {etapa === 'contexto' && (
        <div className="mt-10 border-t border-borda pt-6">
          <Botao variante="fantasma" className="text-perigo hover:bg-perigo/[0.08] hover:text-perigo" icone={<Trash2 className="size-4" />} onClick={() => setConfirmarExclusao(true)}>Excluir esta avaliação</Botao>
        </div>
      )}
      <Confirmar aberto={confirmarExclusao} aoFechar={() => setConfirmarExclusao(false)} perigo titulo="Excluir avaliação?" textoConfirmar="Excluir"
        mensagem="Todos os resultados registrados nesta avaliação deixarão de aparecer no histórico da pessoa avaliada."
        aoConfirmar={async () => { await excluir('avaliacao', av.id, rotulo); toast.success('Avaliação excluída.'); navegar(`/alunos/${aluno.id}`, { replace: true }) }} />
    </div>
  )
}

// ---------------------------------------------------------------- contexto (RF35, RF40)
function Contexto({ av, aluno, gravar }: { av: Avaliacao; aluno: Aluno; gravar: (p: Partial<Avaliacao>) => Promise<void> }) {
  const [f, setF] = useState({
    data_avaliacao: av.data_avaliacao, horario: av.horario ?? '', temperatura: paraTexto(av.temperatura_c),
    local: av.local ?? '', observacoes: av.observacoes ?? '',
  })
  const erroData = !f.data_avaliacao ? 'Informe a data.' : f.data_avaliacao > hojeIso() ? 'A data não pode ser futura.'
    : f.data_avaliacao < aluno.data_nascimento ? 'Anterior ao nascimento da pessoa avaliada.' : null
  const temp = lerNumero(f.temperatura)
  const erroTemp = temp !== null && (Number.isNaN(temp) || temp < -10 || temp > 50) ? 'Informe entre -10 e 50 °C.' : null
  const txt = (s: string) => (s.trim() ? s.trim() : null)

  const salvarCampo = async () => {
    if (erroData || erroTemp) return
    const novo: Partial<Avaliacao> = {
      data_avaliacao: f.data_avaliacao, horario: f.horario || null, temperatura_c: temp === null ? null : temp,
      local: txt(f.local), observacoes: txt(f.observacoes),
    }
    const mudou = (Object.keys(novo) as (keyof Avaliacao)[]).some(k => (novo[k] ?? null) !== (av[k] ?? null))
    if (mudou) await gravar(novo)
  }

  return (
    <Cartao className="p-5 sm:p-6">
      <h2 className="text-base font-semibold">Contexto da aplicação</h2>
      <p className="text-[13px] text-tinta-fraca">Horário e temperatura ajudam a interpretar os resultados (ex.: calor afeta a corrida de 6 minutos).</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <Campo rotulo="Data da avaliação" type="date" max={hojeIso()} value={f.data_avaliacao} erro={erroData}
          onChange={e => setF({ ...f, data_avaliacao: e.target.value })} onBlur={salvarCampo}
          dica="Mudar a data muda a idade usada nas tabelas." />
        <Campo rotulo="Horário de início" type="time" value={f.horario} onChange={e => setF({ ...f, horario: e.target.value })} onBlur={salvarCampo} />
        <Campo rotulo="Temperatura" inputMode="decimal" sufixo="°C" value={f.temperatura} erro={erroTemp}
          onChange={e => setF({ ...f, temperatura: e.target.value })} onBlur={salvarCampo} />
        <Campo className="sm:col-span-3" rotulo="Local" placeholder="Ex.: quadra coberta, pátio, campo" value={f.local} maxLength={160}
          onChange={e => setF({ ...f, local: e.target.value })} onBlur={salvarCampo} />
        <AreaTexto className="sm:col-span-3" rotulo="Observações" value={f.observacoes} maxLength={2000}
          onChange={e => setF({ ...f, observacoes: e.target.value })} onBlur={salvarCampo}
          placeholder="Condições do piso, clima, intercorrências…" />
      </div>
    </Cartao>
  )
}

// ---------------------------------------------------------------- item de teste
function ItemTeste({ ref_: ref, codigo, meta, proc, texto, naoRealizado, motivo, aoDefinir, aoDigitar, aoConfirmar, aoNaoRealizar, aoDesfazer }: {
  ref_: Referencia; codigo: string; meta: ItemCatalogo; proc: AvaliacaoProcessada; texto: string; naoRealizado: boolean; motivo: string | null
  aoDefinir: (t: string) => void; aoDigitar: (t: string) => void; aoConfirmar: () => void; aoNaoRealizar: (m: string | null) => void; aoDesfazer: () => void
}) {
  const { erro } = interpretar(ref, codigo, texto)
  const item = proc.itens[codigo]
  const [dialogoNR, setDialogoNR] = useState(false)
  const [ajuda, setAjuda] = useState<'tentativas' | 'voltas' | null>(null)
  const passo = meta.casas_decimais ? 1 / 10 ** meta.casas_decimais : 1

  return (
    <Cartao className={clsx('p-5 movel:p-4', naoRealizado && 'bg-elevada')}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 lg:max-w-[52%]">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">{meta.nome}</h3>
            {meta.capacidade && <Selo tom="marca">{meta.capacidade}</Selo>}
            {meta.sentido === 'menor_melhor' && <Selo tom="info">menor é melhor</Selo>}
          </div>
          <p className="mt-1 text-[13px] text-tinta-suave">{meta.anotacao}</p>
          <details className="group mt-2 text-[13px] text-tinta-suave">
            <summary className="flex cursor-pointer list-none items-center gap-1 font-medium text-marca-texto movel:-my-1.5 movel:min-h-10 movel:w-fit"><Info className="size-3.5" />Como aplicar</summary>
            <p className="mt-2 leading-relaxed">{meta.procedimento}</p>
            {meta.material && <p className="mt-1.5"><b>Material:</b> {meta.material}</p>}
            {meta.video && <a href={meta.video} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 font-medium text-marca-texto hover:underline">Vídeo do PROESP-Br<ExternalLink className="size-3" /></a>}
          </details>
        </div>

        <div className="w-full lg:w-[44%]">
          {naoRealizado ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-superficie p-3 ring-1 ring-borda movel:flex-wrap">
              <div className="flex items-center gap-2 text-sm">
                <Ban className="size-4 text-tinta-fraca" />
                <span><b>Não realizado</b>{motivo && <span className="text-tinta-suave"> — {motivo}</span>}</span>
              </div>
              <Botao variante="fantasma" tamanho="sm" icone={<Undo2 className="size-4" />} onClick={aoDesfazer}>Desfazer</Botao>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-2">
                <Campo className="flex-1" aria-label={`${meta.nome} (${meta.unidade})`} inputMode={meta.casas_decimais ? 'decimal' : 'numeric'}
                  placeholder={meta.casas_decimais ? `0,${'0'.repeat(meta.casas_decimais)}` : '0'} sufixo={meta.unidade}
                  value={texto} erro={erro} onChange={e => aoDigitar(e.target.value)} onBlur={aoConfirmar}
                  onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                  dica={meta.validacao && !erro ? `Aceito: ${numero(meta.validacao.min, 0)} a ${numero(meta.validacao.max, 0)} ${meta.unidade} · precisão ${numero(passo, meta.casas_decimais)}` : undefined} />
                {meta.tentativas && <Botao variante="secundario" className="h-11" aria-label="Registrar tentativas" title="Registrar tentativas" icone={<ListChecks className="size-4" />} onClick={() => setAjuda(ajuda === 'tentativas' ? null : 'tentativas')} />}
                {codigo === 'corrida_6min' && <Botao variante="secundario" className="h-11" aria-label="Calcular pela pista" title="Calcular pela pista" icone={<Calculator className="size-4" />} onClick={() => setAjuda(ajuda === 'voltas' ? null : 'voltas')} />}
              </div>
              {ajuda === 'tentativas' && <AjudaTentativas ref_={ref} codigo={codigo} meta={meta} aoUsar={v => { aoDefinir(paraTexto(v)); setAjuda(null) }} />}
              {ajuda === 'voltas' && <AjudaVoltas aoUsar={v => { aoDefinir(String(v)); setAjuda(null) }} />}
              <button type="button" onClick={() => setDialogoNR(true)} className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-tinta-fraca hover:text-tinta movel:mt-1 movel:min-h-10">
                <Ban className="size-3.5" />Marcar como não realizado
              </button>
            </>
          )}

          <Classificacao item={item} meta={meta} ref_={ref} />
        </div>
      </div>
      <DialogoNaoRealizado aberto={dialogoNR} aoFechar={() => setDialogoNR(false)} nome={meta.nome} aoConfirmar={m => { setDialogoNR(false); aoNaoRealizar(m) }} />
    </Cartao>
  )
}

function Classificacao({ item, meta, ref_ }: { item?: ItemProcessado; meta: ItemCatalogo; ref_: Referencia }) {
  if (!item || item.valor === null) return null
  const s = item.saude
  const d = item.desempenho
  const f = item.faixa
  if ([s, d, f].every(x => !x || x.status === 'nao_aplicavel')) return null
  const codigo = Object.keys(ref_.catalogo.itens).find(c => ref_.catalogo.itens[c] === meta)
  const criterioFaixa = codigo ? ref_.tabela.faixas[codigo] : undefined
  return (
    <div className="mt-3 rounded-xl bg-elevada p-3 ring-1 ring-borda" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <ChipSaude status={s?.status} />
        <ChipDesempenho status={d?.status} />
        <ChipFaixa faixa={f} />
      </div>
      {criterioFaixa && f?.status !== 'nao_aplicavel' && <p className="mt-1.5 text-xs text-tinta-fraca">Fonte: {criterioFaixa.fonte}.</p>}
      <p className="mt-1.5 text-xs text-tinta-fraca">
        {s?.corte !== undefined && <>Saúde: risco se {s.risco_quando === 'acima' ? 'acima de' : 'abaixo de'} {numero(s.corte, meta.casas_decimais)}. </>}
        {d?.cortes && d.status !== 'sem_referencia' && (
          <>Desempenho: {Object.entries(d.cortes).map(([k, v]) => `${ROTULO_DESEMPENHO[k as keyof typeof ROTULO_DESEMPENHO]} ${d.sentido === 'menor_melhor' ? '≤' : '≥'} ${numero(v, meta.casas_decimais)}`).join(' · ')}</>
        )}
        {(s?.motivo || d?.motivo) && <>{s?.motivo ?? d?.motivo}</>}
      </p>
    </div>
  )
}

function AjudaTentativas({ ref_: ref, codigo, meta, aoUsar }: { ref_: Referencia; codigo: string; meta: ItemCatalogo; aoUsar: (v: number) => void }) {
  const [t, setT] = useState<string[]>(Array.from({ length: meta.tentativas ?? 2 }, () => ''))
  const lidos = t.map(x => lerNumero(x))
  const validos = lidos.map(x => (x === null || Number.isNaN(x) ? null : x))
  const melhor = melhorTentativa(meta.sentido, validos)
  let erro: string | null = null
  if (melhor !== null) {
    try { validarValor(ref, codigo, melhor) } catch (e) { erro = (e as Error).message }
  }
  return (
    <div className="mt-2 rounded-xl bg-marca/10 p-3 ring-1 ring-marca/30">
      <p className="text-xs font-medium text-marca-texto">Tentativas — vale o {meta.regra_tentativas}</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {t.map((x, i) => (
          <Campo key={i} aria-label={`Tentativa ${i + 1}`} placeholder={`${i + 1}ª tentativa`} inputMode="decimal" sufixo={meta.unidade} value={x}
            erro={lidos[i] !== null && Number.isNaN(lidos[i]!) ? 'Inválido' : null}
            onChange={e => setT(t.map((y, j) => (j === i ? e.target.value : y)))} />
        ))}
      </div>
      {erro && <p className="mt-1.5 text-xs text-perigo">{erro}</p>}
      <Botao tamanho="sm" className="mt-2" disabled={melhor === null || !!erro} onClick={() => melhor !== null && aoUsar(melhor)}>
        Usar melhor: {melhor === null ? '—' : `${numero(melhor, meta.casas_decimais)} ${meta.unidade}`}
      </Botao>
    </div>
  )
}

function AjudaVoltas({ aoUsar }: { aoUsar: (v: number) => void }) {
  const [perimetro, setPerimetro] = useState(() => localStorage.getItem('fitscore.perimetro_pista') ?? '')
  const [voltas, setVoltas] = useState('')
  const [extra, setExtra] = useState('')
  const p = lerNumero(perimetro), v = lerNumero(voltas), x = lerNumero(extra) ?? 0
  // Os metros da última volta (incompleta) ficam entre 0 e o perímetro; uma volta inteira entra em "Voltas".
  const extraOk = !Number.isNaN(x) && x >= 0 && (p === null || Number.isNaN(p) || x < p)
  const ok = p !== null && v !== null && !Number.isNaN(p) && !Number.isNaN(v) && extraOk && p > 0 && v >= 0 && Number.isInteger(v)
  const total = ok ? arredondar(p! * v! + x, 0) : null
  return (
    <div className="mt-2 rounded-xl bg-marca/10 p-3 ring-1 ring-marca/30">
      <p className="text-xs font-medium text-marca-texto">Distância = voltas completas × perímetro + metros da última volta</p>
      <div className="mt-2 grid grid-cols-3 gap-2 movel:grid-cols-2 movel:[&>*:first-child]:col-span-2">
        <Campo rotulo={<span className="text-xs">Perímetro</span>} inputMode="decimal" sufixo="m" value={perimetro}
          onChange={e => { setPerimetro(e.target.value); localStorage.setItem('fitscore.perimetro_pista', e.target.value) }} />
        <Campo rotulo={<span className="text-xs">Voltas</span>} inputMode="numeric" value={voltas} onChange={e => setVoltas(e.target.value)} />
        <Campo rotulo={<span className="text-xs">Metros extras</span>} inputMode="decimal" sufixo="m" value={extra} onChange={e => setExtra(e.target.value)}
          erro={extraOk ? null : 'Entre 0 e o perímetro'} />
      </div>
      <Botao tamanho="sm" className="mt-2" disabled={total === null} onClick={() => total !== null && aoUsar(total)}>
        Usar {total === null ? '—' : `${numero(total, 0)} m`}
      </Botao>
    </div>
  )
}

function DialogoNaoRealizado({ aberto, aoFechar, nome, aoConfirmar }: { aberto: boolean; aoFechar: () => void; nome: string; aoConfirmar: (m: string | null) => void }) {
  const [motivo, setMotivo] = useState(MOTIVOS[0])
  const [outro, setOutro] = useState('')
  return (
    <Dialogo aberto={aberto} aoFechar={aoFechar} titulo={`${nome}: não realizado`} largura="max-w-md" acoes={<>
      <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
      <Botao onClick={() => aoConfirmar(motivo === 'Outro' ? (outro.trim() || 'Outro') : motivo)}>Confirmar</Botao>
    </>}>
      <p className="text-sm text-tinta-suave">O item fica registrado como não realizado e a avaliação pode ser concluída sem ele.</p>
      <Selecao className="mt-4" rotulo="Motivo" value={motivo} onChange={e => setMotivo(e.target.value)}>
        {MOTIVOS.map(m => <option key={m}>{m}</option>)}
      </Selecao>
      {motivo === 'Outro' && <Campo className="mt-3" rotulo="Descreva" value={outro} maxLength={300} onChange={e => setOutro(e.target.value)} />}
    </Dialogo>
  )
}

// ---------------------------------------------------------------- índices
function Indices({ proc, ref_ }: { proc: AvaliacaoProcessada; ref_: Referencia }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {Object.keys(ref_.catalogo.itens).filter(c => ref_.catalogo.itens[c].tipo === 'indice' && c in proc.itens).map(c => {
        const meta = ref_.catalogo.itens[c]
        const it = proc.itens[c]
        return (
          <Cartao key={c} className="p-5 movel:p-4">
            <div className="flex items-center gap-2">
              <Calculator className="size-4 text-marca-texto" />
              <h3 className="font-semibold">{meta.nome}</h3>
            </div>
            <p className="text-xs text-tinta-fraca">Calculado automaticamente: {meta.formula}</p>
            <p className="num mt-3 text-3xl font-semibold">{it.valor !== null ? numero(it.valor, meta.casas_decimais) : <CircleDashed className="size-7 text-tinta-fraca" />}<span className="ml-1 text-base font-normal text-tinta-fraca">{meta.unidade}</span></p>
            {it.status === 'indisponivel' && <p className="mt-1 text-xs text-tinta-fraca">{it.motivo}</p>}
            {it.status === 'pendente' && <p className="mt-1 text-xs text-tinta-fraca">Aguardando as medidas necessárias.</p>}
            <Classificacao item={it} meta={meta} ref_={ref_} />
          </Cartao>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- resumo
function Resumo({ proc, ref_, irPara, etapas }: { proc: AvaliacaoProcessada; ref_: Referencia; irPara: (e: Etapa) => void; etapas: ReturnType<typeof etapasDeAplicacao> }) {
  const pendentes = Object.entries(proc.itens).filter(([c, i]) => i.status === 'pendente' && ref_.catalogo.itens[c]?.tipo !== 'indice')
  const comSaude = Object.keys(ref_.tabela.saude.criterios).length > 0
  const comDesempenho = Object.keys(ref_.tabela.desempenho.criterios).length > 0
  const comFaixas = Object.keys(ref_.tabela.faixas).length > 0
  return (
    <div className="space-y-4">
      {proc.resumo.completa
        ? <Alerta tom="sucesso" titulo="Avaliação completa">Todos os itens foram registrados ou marcados como não realizados.</Alerta>
        : (
          <Alerta tom="info" titulo={`${proc.resumo.pendentes} itens ainda pendentes`}>
            {pendentes.map(([c]) => {
              const dia = etapas.find(e => e.itens.includes(c))
              return <button key={c} className="mr-2 underline underline-offset-2" onClick={() => dia && irPara(`dia${dia.dia}`)}>{ref_.catalogo.itens[c].nome}</button>
            })}
          </Alerta>
        )}
      <Cartao className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="tabela-movel w-full min-w-[560px] text-sm">
            <thead className="bg-elevada text-left text-xs uppercase tracking-wide text-tinta-fraca">
              <tr>
                <th className="px-4 py-2.5 font-medium">Item</th><th className="px-4 py-2.5 font-medium">Resultado</th>
                {comSaude && <th className="px-4 py-2.5 font-medium">Saúde</th>}
                {comDesempenho && <th className="px-4 py-2.5 font-medium">Desempenho</th>}
                {comFaixas && <th className="px-4 py-2.5 font-medium">Classificação</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-borda">
              {Object.entries(ref_.catalogo.itens).filter(([c]) => c in proc.itens).map(([c, m]) => {
                const it = proc.itens[c]
                return (
                  <tr key={c}>
                    <td className="px-4 py-2.5 font-medium">{m.nome}</td>
                    <td data-rotulo="Resultado" className="num px-4 py-2.5">
                      {it.valor !== null ? `${numero(it.valor, m.casas_decimais)} ${m.unidade}`
                        : <span className="text-tinta-fraca">{it.status === 'nao_realizado' ? `Não realizado${it.motivo ? ` (${it.motivo})` : ''}` : it.status === 'indisponivel' ? 'Indisponível' : 'Pendente'}</span>}
                    </td>
                    {comSaude && <td data-rotulo="Saúde" className="px-4 py-2.5"><ChipSaude status={it.saude?.status} /></td>}
                    {comDesempenho && <td data-rotulo="Desempenho" className="px-4 py-2.5"><ChipDesempenho status={it.desempenho?.status} /></td>}
                    {comFaixas && <td data-rotulo="Classificação" className="px-4 py-2.5"><ChipFaixa faixa={it.faixa} /></td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Cartao>
    </div>
  )
}
