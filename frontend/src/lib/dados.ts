/** Hooks de leitura reativa do banco local (atualizam a tela sozinhos quando os dados mudam). */
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { useReferencias } from '../contexto'
import { processarAvaliacao } from './classificacao'
import { protocoloDaAvaliacao } from './referencia'
import { db } from './db'
import { listarAlunos, listarAvaliacoes, listarInstituicoes } from './repo'
import type { Aluno, Avaliacao, AvaliacaoProcessada, Instituicao, Referencias } from './tipos'

export const useInstituicoes = () => useLiveQuery(listarInstituicoes, [])
export const useAlunos = () => useLiveQuery(listarAlunos, [])
export const useAvaliacoes = (alunoId?: string) => useLiveQuery(() => listarAvaliacoes(alunoId), [alunoId])

export function useAluno(id: string | undefined) {
  return useLiveQuery(async () => {
    if (!id) return null
    const r = await db.alunos.get(id)
    return r && !r.dados.excluido_em ? r.dados : null
  }, [id])
}

export function useInstituicao(id: string | undefined) {
  return useLiveQuery(async () => (id ? (await db.instituicoes.get(id))?.dados ?? null : null), [id])
}

export function useAvaliacao(id: string | undefined) {
  return useLiveQuery(async () => {
    if (!id) return null
    const r = await db.avaliacoes.get(id)
    return r && !r.dados.excluido_em ? r.dados : null
  }, [id])
}

/** Conjunto "entidade:id" de registros com alterações ainda não enviadas ao servidor. */
export function useNaoSincronizados() {
  return useLiveQuery(async () => new Set((await db.fila.toArray()).map(f => `${f.entidade}:${f.id}`)), [], new Set<string>())
}

export function useMapa<T extends { id: string }>(lista: T[] | undefined) {
  return useMemo(() => new Map((lista ?? []).map(x => [x.id, x])), [lista])
}

export interface AvaliacaoComContexto {
  avaliacao: Avaliacao
  aluno: Aluno
  instituicao?: Instituicao
  processada: AvaliacaoProcessada | null
}

// Cada alteração no IndexedDB (inclusive as trazidas pela sincronização) devolve listas novas; sem cache, todas as
// avaliações seriam reclassificadas a cada vez (~30 µs cada: 5 mil avaliações ≈ 150 ms no desktop, mais no celular).
// O cache guarda o resultado por avaliação e só reprocessa quando muda algo que entra no cálculo. Fica preso ao
// objeto das referências: tabela nova → cache novo.
const cacheProcessamento = new WeakMap<Referencias, Map<string, { chave: string; processada: AvaliacaoProcessada | null }>>()

/** Classifica a avaliação com o protocolo dela (o gravado pelo servidor ou, antes de sincronizar, o escolhido). */
export function processarAvaliacaoDe(refs: Referencias, av: Avaliacao, aluno: Aluno): AvaliacaoProcessada {
  return processarAvaliacao(protocoloDaAvaliacao(refs, av), {
    sexo: aluno.sexo, dataNascimento: aluno.data_nascimento, dataAvaliacao: av.data_avaliacao,
    valores: av.resultados, naoRealizados: av.nao_realizados, itensSelecionados: av.itens_selecionados,
  })
}

function processarComCache(refs: Referencias, av: Avaliacao, aluno: Aluno): AvaliacaoProcessada | null {
  let porId = cacheProcessamento.get(refs)
  if (!porId) cacheProcessamento.set(refs, porId = new Map())
  const chave = JSON.stringify([aluno.sexo, aluno.data_nascimento, av.data_avaliacao, av.resultados, av.nao_realizados,
    av.tabela_referencia ?? av.protocolo, av.itens_selecionados])
  const guardado = porId.get(av.id)
  if (guardado?.chave === chave) return guardado.processada
  let processada: AvaliacaoProcessada | null = null
  try {
    processada = processarAvaliacaoDe(refs, av, aluno)
  } catch (e) {
    // Registro que não pode ser classificado (ex.: valor fora dos limites vindo de versão antiga): a lista mostra
    // a avaliação sem classificação em vez de quebrar a tela; o motivo fica no console para diagnóstico.
    console.warn(`Avaliação ${av.id} não pôde ser classificada:`, e)
  }
  porId.set(av.id, { chave, processada })
  return processada
}

/** Avaliações já processadas (classificadas) com aluno e instituição. */
export function useAvaliacoesProcessadas(alunoId?: string): AvaliacaoComContexto[] | undefined {
  const refs = useReferencias()
  const avaliacoes = useAvaliacoes(alunoId)
  const alunos = useMapa(useAlunos())
  const insts = useMapa(useInstituicoes())
  return useMemo(() => {
    if (!avaliacoes) return undefined
    const saida: AvaliacaoComContexto[] = []
    for (const av of avaliacoes) {
      const aluno = alunos.get(av.aluno_id)
      if (!aluno) continue
      saida.push({ avaliacao: av, aluno, instituicao: insts.get(aluno.instituicao_id), processada: processarComCache(refs, av, aluno) })
    }
    return saida
  }, [refs, avaliacoes, alunos, insts])
}
