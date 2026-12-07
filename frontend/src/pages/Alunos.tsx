import { ChevronRight, CloudOff, Plus, Search, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Avatar, Botao, CabecalhoPagina, Campo, Carregando, Cartao, ChipSaude, Selecao, Selo, Vazio } from '../components/ui'
import { idadeEm, hojeIso } from '../lib/calculos'
import { useAlunos, useAvaliacoesProcessadas, useInstituicoes, useMapa, useNaoSincronizados } from '../lib/dados'
import { data, plural } from '../lib/formato'

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function Alunos() {
  const navegar = useNavigate()
  const [params, setParams] = useSearchParams()
  const alunos = useAlunos()
  const instituicoes = useInstituicoes()
  const mapaInst = useMapa(instituicoes)
  const avs = useAvaliacoesProcessadas()
  const naoSinc = useNaoSincronizados()

  const busca = params.get('q') ?? ''
  const inst = params.get('inst') ?? ''
  const turma = params.get('turma') ?? ''
  const sexo = params.get('sexo') ?? ''
  const [mostrarInativos, setMostrarInativos] = useState(false)

  const definir = (chave: string, valor: string) => {
    const p = new URLSearchParams(params)
    if (valor) p.set(chave, valor)
    else p.delete(chave)
    setParams(p, { replace: true })
  }

  const ultima = useMemo(() => {
    const m = new Map<string, NonNullable<typeof avs>[number]>()
    for (const a of avs ?? []) if (!m.has(a.aluno.id)) m.set(a.aluno.id, a)
    return m
  }, [avs])

  const turmas = useMemo(() => [...new Set((alunos ?? []).filter(a => !inst || a.instituicao_id === inst)
    .map(a => [a.serie, a.turma].filter(Boolean).join(' ')).filter(Boolean))].sort(), [alunos, inst])

  const filtrados = useMemo(() => {
    const q = normalizar(busca.trim())
    return (alunos ?? []).filter(a =>
      (mostrarInativos || a.ativo) &&
      (!inst || a.instituicao_id === inst) &&
      (!sexo || a.sexo === sexo) &&
      (!turma || [a.serie, a.turma].filter(Boolean).join(' ') === turma) &&
      (!q || normalizar(a.nome).includes(q) || normalizar(a.matricula ?? '').includes(q)))
  }, [alunos, busca, inst, sexo, turma, mostrarInativos])

  if (!alunos || !instituicoes) return <Carregando />
  const hoje = hojeIso()

  return (
    <div className="animar-entrada">
      <CabecalhoPagina titulo="Pessoas avaliadas" subtitulo={plural(filtrados.length, 'cadastro encontrado', 'cadastros encontrados')}
        acoes={<Botao icone={<Plus className="size-4" />} onClick={() => navegar('/alunos/novo' + (inst ? `?inst=${inst}` : ''))} disabled={!instituicoes.length}>Novo cadastro</Botao>} />

      {!instituicoes.length ? (
        <Cartao><Vazio icone={<Users className="size-6" />} titulo="Cadastre uma instituição ou organização primeiro"
          descricao="Toda pessoa avaliada pertence a uma escola, academia, equipe, clínica, projeto ou ao seu espaço de trabalho individual."
          acao={<Botao onClick={() => navegar('/instituicoes?nova=1')}>Cadastrar instituição</Botao>} /></Cartao>
      ) : (
        <Cartao>
          {/* Celular: um filtro por linha (as opções são textos longos). */}
          <div className="grid gap-3 border-b border-borda p-4 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_0.8fr] movel:grid-cols-1 movel:gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-tinta-fraca" />
              <Campo aria-label="Buscar por nome ou matrícula" placeholder="Buscar por nome ou matrícula" value={busca}
                onChange={e => definir('q', e.target.value)} className="[&_input]:pl-10" type="search" />
            </div>
            <Selecao aria-label="Instituição" value={inst} onChange={e => { definir('inst', e.target.value) }}>
              <option value="">Todas as organizações</option>
              {instituicoes.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
            </Selecao>
            <Selecao aria-label="Série/turma" value={turma} onChange={e => definir('turma', e.target.value)}>
              <option value="">Todas as turmas</option>
              {turmas.map(t => <option key={t}>{t}</option>)}
            </Selecao>
            <Selecao aria-label="Sexo" value={sexo} onChange={e => definir('sexo', e.target.value)}>
              <option value="">Ambos os sexos</option>
              <option value="F">Feminino</option>
              <option value="M">Masculino</option>
            </Selecao>
          </div>
          <div className="flex items-center justify-end border-b border-borda px-4 py-2 text-[13px] text-tinta-suave">
            <label className="flex cursor-pointer items-center gap-2 movel:min-h-10 movel:gap-2.5">
              <input type="checkbox" className="size-4 accent-marca movel:size-5" checked={mostrarInativos} onChange={e => setMostrarInativos(e.target.checked)} />
              Mostrar alunos inativos
            </label>
          </div>

          {filtrados.length ? (
            <ul className="divide-y divide-borda">
              {filtrados.map(a => {
                const u = ultima.get(a.id)
                const idade = idadeEm(a.data_nascimento, hoje)
                return (
                  <li key={a.id}>
                    <Link to={`/alunos/${a.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-white/[0.04] sm:gap-4">
                      <Avatar nome={a.nome} sexo={a.sexo} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-medium">{a.nome}</span>
                          {!a.ativo && <Selo>Inativo</Selo>}
                          {naoSinc.has(`aluno:${a.id}`) && <CloudOff className="size-3.5 shrink-0 text-aviso" aria-label="Não sincronizado" />}
                        </span>
                        <span className="block truncate text-[13px] text-tinta-fraca">
                          {idade} anos · {a.sexo === 'F' ? 'Feminino' : 'Masculino'}
                          {(a.serie || a.turma) && ` · ${[a.serie, a.turma].filter(Boolean).join(' ')}`}
                          {!inst && instituicoes.length > 1 && ` · ${mapaInst.get(a.instituicao_id)?.nome ?? ''}`}
                        </span>
                      </span>
                      <span className="hidden text-right sm:block">
                        <span className="block text-[13px] text-tinta-suave">{u ? `Última: ${data(u.avaliacao.data_avaliacao)}` : 'Sem avaliações'}</span>
                        {u?.processada && (
                          <span className="mt-0.5 flex justify-end gap-1">
                            {u.processada.resumo.saude_risco ? <ChipSaude status="risco" compacto /> : u.processada.resumo.saude_saudavel ? <ChipSaude status="saudavel" compacto /> : null}
                            {!u.processada.resumo.completa && <Selo tom="aviso">Em andamento</Selo>}
                          </span>
                        )}
                      </span>
                      <ChevronRight className="size-4 text-tinta-fraca" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          ) : (
            <Vazio icone={<Users className="size-6" />} titulo={alunos.length ? 'Nenhum cadastro com esses filtros' : 'Nenhuma pessoa cadastrada'}
              descricao={alunos.length ? 'Ajuste a busca ou os filtros.' : 'Cadastre as pessoas avaliadas para registrar avaliações.'}
              acao={!alunos.length && <Botao icone={<Plus className="size-4" />} onClick={() => navegar('/alunos/novo')}>Novo cadastro</Botao>} />
          )}
        </Cartao>
      )}
    </div>
  )
}
