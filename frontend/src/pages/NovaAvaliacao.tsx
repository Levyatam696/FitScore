import { ArrowLeft, ArrowRight, Check, Search, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Alerta, Avatar, Botao, CabecalhoPagina, Campo, Carregando, Cartao, Selecao } from '../components/ui'
import { useReferencias } from '../contexto'
import { agoraHHMM, hojeIso, idadeEm } from '../lib/calculos'
import { useAlunos, useAvaliacoesProcessadas, useInstituicoes } from '../lib/dados'
import { data } from '../lib/formato'
import { classifica, etapasDeAplicacao, protocolo as protocoloPorId, protocoloSugerido } from '../lib/referencia'
import { salvar } from '../lib/repo'
import type { Avaliacao } from '../lib/tipos'
import { novoId } from '../lib/uuid'

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function NovaAvaliacao() {
  const [params] = useSearchParams()
  const navegar = useNavigate()
  const refs = useReferencias()
  const alunos = useAlunos()
  const instituicoes = useInstituicoes()
  const avs = useAvaliacoesProcessadas()
  const [alunoId, setAlunoId] = useState(params.get('aluno') ?? '')
  const [busca, setBusca] = useState('')
  const [inst, setInst] = useState('')
  const [dataAv, setDataAv] = useState(hojeIso())
  const [criando, setCriando] = useState(false)
  // Protocolo escolhido pelo avaliador; vazio = o sugerido pela idade na data.
  const [protocoloEscolhido, setProtocoloEscolhido] = useState('')
  // Itens desmarcados (não farão parte da avaliação).
  const [desmarcados, setDesmarcados] = useState<Set<string>>(new Set())

  const aluno = alunos?.find(a => a.id === alunoId)
  const candidatos = useMemo(() => {
    const q = normalizar(busca.trim())
    return (alunos ?? []).filter(a => a.ativo && (!inst || a.instituicao_id === inst) &&
      (!q || normalizar(a.nome).includes(q) || normalizar(a.matricula ?? '').includes(q))).slice(0, 50)
  }, [alunos, busca, inst])

  if (!alunos || !avs || !instituicoes) return <Carregando />

  const doAluno = avs.filter(a => a.aluno.id === alunoId)
  const incompletas = doAluno.filter(a => a.processada && !a.processada.resumo.completa)
  const mesmaData = doAluno.find(a => a.avaliacao.data_avaliacao === dataAv)
  const idade = aluno && dataAv ? idadeEm(aluno.data_nascimento, dataAv) : null
  const ref = protocoloEscolhido ? protocoloPorId(refs, protocoloEscolhido) : protocoloSugerido(refs, idade)
  const faixa = ref.tabela.faixa_etaria
  const foraFaixa = idade !== null && classifica(ref) && (idade < faixa.min || idade > faixa.max)
  const dataInvalida = !dataAv || dataAv > hojeIso()
  const etapas = etapasDeAplicacao(ref)
  const selecionaveis = etapas.flatMap(e => e.itens)
  const selecionados = selecionaveis.filter(c => !desmarcados.has(c))
  const semItens = selecionados.length === 0
  const alternar = (c: string) => setDesmarcados(d => { const n = new Set(d); if (n.has(c)) n.delete(c); else n.add(c); return n })

  async function criar() {
    if (!aluno || dataInvalida || semItens) return
    setCriando(true)
    try {
      const av: Avaliacao = {
        id: novoId(), versao: null, aluno_id: aluno.id, data_avaliacao: dataAv, horario: dataAv === hojeIso() ? agoraHHMM() : null,
        temperatura_c: null, local: null, observacoes: null, resultados: {}, nao_realizados: {},
        protocolo: ref.tabela.id,
        itens_selecionados: selecionados.length === selecionaveis.length ? null : selecionados,
      }
      await salvar('avaliacao', av, `Avaliação de ${aluno.nome} (${data(dataAv)})`)
      navegar(`/avaliacoes/${av.id}?etapa=contexto`, { replace: true })
    } catch (e) {
      toast.error((e as Error).message)
      setCriando(false)
    }
  }

  return (
    <div className="animar-entrada mx-auto max-w-3xl">
      <CabecalhoPagina
        voltar={<Link to="/avaliacoes" className="mb-2 inline-flex items-center gap-1 text-sm text-tinta-suave hover:text-tinta movel:-ml-1 movel:min-h-10 movel:pl-1 movel:pr-2"><ArrowLeft className="size-4" />Avaliações</Link>}
        titulo="Nova avaliação" subtitulo="Escolha a pessoa avaliada, a data e o protocolo. Os testes podem ser registrados aos poucos, em mais de um encontro." />

      <Cartao className="p-5 sm:p-6">
        <h2 className="text-base font-semibold">1. Pessoa avaliada</h2>
        {aluno ? (
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-marca/10 p-3 ring-1 ring-marca/30">
            <Avatar nome={aluno.nome} sexo={aluno.sexo} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{aluno.nome}</p>
              <p className="text-[13px] text-tinta-suave">{aluno.sexo === 'F' ? 'Feminino' : 'Masculino'} · nascido(a) em {data(aluno.data_nascimento)}</p>
            </div>
            <Botao variante="fantasma" tamanho="sm" onClick={() => setAlunoId('')}>Trocar</Botao>
          </div>
        ) : (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-[1.5fr_1fr]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-tinta-fraca" />
                <Campo aria-label="Buscar pessoa" placeholder="Buscar por nome, matrícula ou código" value={busca} onChange={e => setBusca(e.target.value)} className="[&_input]:pl-10" autoFocus type="search" />
              </div>
              {instituicoes.length > 1 && (
                <Selecao aria-label="Instituição" value={inst} onChange={e => setInst(e.target.value)}>
                  <option value="">Todas as instituições e organizações</option>
                  {instituicoes.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
                </Selecao>
              )}
            </div>
            <ul className="mt-3 max-h-80 divide-y divide-borda overflow-y-auto rounded-xl ring-1 ring-borda movel:max-h-[55dvh] movel:overscroll-contain">
              {candidatos.map(a => (
                <li key={a.id}>
                  <button type="button" onClick={() => setAlunoId(a.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.04] movel:py-3">
                    <Avatar nome={a.nome} sexo={a.sexo} tamanho="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.nome}</span>
                      <span className="block text-xs text-tinta-fraca">{idadeEm(a.data_nascimento, hojeIso())} anos{(a.serie || a.turma) && ` · ${[a.serie, a.turma].filter(Boolean).join(' ')}`}</span>
                    </span>
                    <ArrowRight className="size-4 text-tinta-fraca" />
                  </button>
                </li>
              ))}
              {!candidatos.length && <li className="px-3 py-6 text-center text-sm text-tinta-fraca">Nenhuma pessoa encontrada.</li>}
            </ul>
            <Botao variante="suave" tamanho="sm" className="mt-3" icone={<UserPlus className="size-4" />} onClick={() => navegar('/alunos/novo')}>Cadastrar nova pessoa</Botao>
          </>
        )}
      </Cartao>

      <Cartao className="mt-5 p-5 sm:p-6">
        <h2 className="text-base font-semibold">2. Data da avaliação</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Data" type="date" max={hojeIso()} value={dataAv} onChange={e => setDataAv(e.target.value)}
            erro={dataAv > hojeIso() ? 'A data não pode ser futura.' : !dataAv ? 'Informe a data.' : null}
            dica={idade !== null ? `Idade na data: ${idade} anos (usada para sugerir o protocolo e nas tabelas de referência).` : 'Use a data em que a avaliação começou.'} />
        </div>
        <div className="mt-4 space-y-3">
          {incompletas.length > 0 && (
            <Alerta tom="info" titulo="Esta pessoa tem avaliação em andamento"
              acao={<Botao tamanho="sm" variante="secundario" onClick={() => navegar(`/avaliacoes/${incompletas[0].avaliacao.id}`)}>Continuar</Botao>}>
              Avaliação de {data(incompletas[0].avaliacao.data_avaliacao)} com {incompletas[0].processada!.resumo.pendentes} itens pendentes. Para registrar os testes dos outros dias, continue essa avaliação em vez de criar outra.
            </Alerta>
          )}
          {mesmaData && (
            <Alerta tom="aviso" titulo="Já existe avaliação nesta data"
              acao={<Botao tamanho="sm" variante="secundario" onClick={() => navegar(`/avaliacoes/${mesmaData.avaliacao.id}`)}>Abrir</Botao>}>
              Evite registros duplicados: abra a avaliação existente para completar ou corrigir.
            </Alerta>
          )}
        </div>
      </Cartao>

      <Cartao className="mt-5 p-5 sm:p-6">
        <h2 className="text-base font-semibold">3. Protocolo e itens</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Selecao rotulo="Protocolo de avaliação" value={ref.tabela.id} onChange={e => { setProtocoloEscolhido(e.target.value); setDesmarcados(new Set()) }}
            dica={protocoloEscolhido ? 'Escolhido por você.' : 'Sugerido pela idade na data da avaliação.'}>
            {Object.values(refs.protocolos).map(r => (
              <option key={r.tabela.id} value={r.tabela.id}>
                {r.tabela.titulo}{classifica(r) ? ` (${r.tabela.faixa_etaria.min}–${r.tabela.faixa_etaria.max} anos)` : ''}
              </option>
            ))}
          </Selecao>
        </div>
        {ref.tabela.descricao && <p className="mt-3 text-sm text-tinta-suave">{ref.tabela.descricao}</p>}
        <div className="mt-3 space-y-3">
          {foraFaixa && (
            <Alerta tom="aviso" titulo="Idade fora da faixa do protocolo">
              {ref.tabela.titulo} tem referências para {faixa.min} a {faixa.max} anos. Os valores serão registrados, mas não haverá classificação.
            </Alerta>
          )}
        </div>
        <fieldset className="mt-4">
          <legend className="text-sm font-medium">Itens desta avaliação <span className="font-normal text-tinta-fraca">({selecionados.length} de {selecionaveis.length}; o protocolo não muda depois de criada a avaliação, os itens sim)</span></legend>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            {etapas.map(e => (
              <div key={e.dia}>
                <p className="text-xs font-semibold uppercase tracking-wide text-tinta-fraca">{e.rotulo ?? `Dia ${e.dia}`}</p>
                <ul className="mt-1.5 space-y-1 movel:space-y-0">
                  {e.itens.map(c => (
                    <li key={c}>
                      <label className="flex items-center gap-2 text-sm movel:min-h-10 movel:gap-3 movel:text-[15px]">
                        <input type="checkbox" className="size-4 accent-marca movel:size-5 movel:shrink-0" checked={!desmarcados.has(c)} onChange={() => alternar(c)} />
                        {ref.catalogo.itens[c].nome}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {semItens && <p className="mt-2 text-sm text-perigo">Selecione ao menos um item.</p>}
        </fieldset>
      </Cartao>

      <div className="mt-6 flex justify-end gap-2 movel:[&>*]:flex-1">
        <Botao variante="secundario" onClick={() => navegar(-1)}>Cancelar</Botao>
        <Botao icone={<Check className="size-4" />} disabled={!aluno || dataInvalida || semItens} carregando={criando} onClick={criar}>
          {mesmaData ? 'Criar mesmo assim' : 'Iniciar avaliação'}
        </Botao>
      </div>
    </div>
  )
}
