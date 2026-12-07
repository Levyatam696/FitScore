/**
 * Gravação local-first: todo registro vai primeiro para o IndexedDB e entra na
 * fila de sincronização. Funciona igual com ou sem internet.
 */
import { db, TABELAS } from './db'
import type { Aluno, Avaliacao, Entidade, EntradaFila, Instituicao, Local, RegistroDe } from './tipos'
import { novoId } from './uuid'

const CAMPOS: Record<Entidade, string[]> = {
  instituicao: ['nome', 'tipo', 'rede', 'cidade', 'uf', 'observacoes'],
  aluno: ['instituicao_id', 'nome', 'sexo', 'data_nascimento', 'serie', 'turma', 'turno', 'matricula', 'possui_deficiencia',
    'deficiencia_descricao', 'praticas_esportivas', 'observacoes', 'ativo'],
  avaliacao: ['aluno_id', 'data_avaliacao', 'horario', 'temperatura_c', 'local', 'observacoes', 'resultados', 'nao_realizados'],
}

/** Apenas os campos que o servidor aceita para a entidade. */
export function dadosPara(entidade: Entidade, registro: Record<string, unknown>): Record<string, unknown> {
  const saida: Record<string, unknown> = {}
  for (const c of CAMPOS[entidade]) if (c in registro) saida[c] = registro[c]
  return saida
}

export function avisarAlteracao(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('fitscore:alteracao-local'))
}

function tabela(entidade: Entidade) {
  return db[TABELAS[entidade]] as unknown as import('dexie').Table<Local<RegistroDe<Entidade>> & { id: string }, string>
}

function indices(entidade: Entidade, dados: Record<string, unknown>): Record<string, unknown> {
  if (entidade === 'aluno') return { instituicao_id: dados.instituicao_id, nome: dados.nome }
  if (entidade === 'avaliacao') return { aluno_id: dados.aluno_id, data_avaliacao: dados.data_avaliacao }
  return { nome: dados.nome }
}

async function enfileirar(entidade: Entidade, operacao: EntradaFila['operacao'], id: string,
  dados: Record<string, unknown> | null, rotulo: string): Promise<void> {
  const existentes = await db.fila.where('[entidade+id]').equals([entidade, id]).sortBy('ordem')
  const ultima = existentes.at(-1)
  // Reaproveita a última entrada se o servidor certamente ainda não a aplicou.
  const reaproveitavel = ultima && ultima.operacao === operacao &&
    (ultima.tentativas === 0 || ultima.estado === 'erro' || ultima.estado === 'conflito')
  if (reaproveitavel) {
    await db.fila.update(ultima.ordem!, {
      dados, rotulo, erro: null,
      estado: ultima.estado === 'conflito' ? 'conflito' : 'pendente',
      tentativas: 0,
      mutacao_id: ultima.estado === 'erro' ? novoId() : ultima.mutacao_id,
    })
    if (ultima.estado === 'conflito') {
      const chave = `${entidade}:${id}`
      const conf = await db.conflitos.get(chave)
      if (conf && dados) await db.conflitos.put({ ...conf, local: dados })
    }
    return
  }
  await db.fila.add({
    mutacao_id: novoId(), entidade, operacao, id, dados, forcar: false,
    criado_em: new Date().toISOString(), tentativas: 0, estado: 'pendente', erro: null, rotulo,
  })
}

export async function salvar<E extends Entidade>(entidade: E, registro: RegistroDe<E>, rotulo: string): Promise<RegistroDe<E>> {
  const t = tabela(entidade)
  await db.transaction('rw', [t, db.fila, db.conflitos], async () => {
    const existente = await t.get(registro.id)
    const dados = { ...registro, excluido_em: null } as RegistroDe<E>
    await t.put({ id: registro.id, ...indices(entidade, dados as unknown as Record<string, unknown>), dados, base: existente?.base ?? null, pendente: true } as never)
    await enfileirar(entidade, 'salvar', registro.id, dadosPara(entidade, dados as unknown as Record<string, unknown>), rotulo)
  })
  avisarAlteracao()
  return registro
}

/** Exclusão: remove localmente e enfileira a exclusão no servidor (se o registro já existir lá). */
export async function excluir(entidade: Entidade, id: string, rotulo: string): Promise<void> {
  const t = tabela(entidade)
  const tabelas = [t, db.fila, db.conflitos, db.avaliacoes]
  await db.transaction('rw', tabelas, async () => {
    const existente = await t.get(id)
    if (!existente) return
    const entradas = await db.fila.where('[entidade+id]').equals([entidade, id]).toArray()
    const jaEnviado = existente.base !== null || entradas.some(e => e.tentativas > 0)
    for (const e of entradas) if (e.tentativas === 0 || e.estado !== 'pendente') await db.fila.delete(e.ordem!)
    await db.conflitos.delete(`${entidade}:${id}`)
    if (jaEnviado) {
      await t.put({ ...existente, dados: { ...existente.dados, excluido_em: new Date().toISOString() }, pendente: true })
      await enfileirar(entidade, 'excluir', id, null, rotulo)
    } else {
      await t.delete(id)
    }
    if (entidade === 'aluno') {
      // o servidor exclui as avaliações junto; localmente escondemos já
      for (const av of await db.avaliacoes.where('aluno_id').equals(id).toArray()) {
        await db.avaliacoes.put({ ...av, dados: { ...av.dados, excluido_em: new Date().toISOString() } })
      }
    }
  })
  avisarAlteracao()
}

// ---------------------------------------------------------------- leitura
const ativo = <T extends { excluido_em?: string | null }>(r: { dados: T }) => !r.dados.excluido_em

export async function listarInstituicoes(): Promise<Instituicao[]> {
  return (await db.instituicoes.orderBy('nome').toArray()).filter(ativo).map(r => r.dados)
}

export async function listarAlunos(): Promise<Aluno[]> {
  return (await db.alunos.orderBy('nome').toArray()).filter(ativo).map(r => r.dados)
}

export async function listarAvaliacoes(alunoId?: string): Promise<Avaliacao[]> {
  const linhas = alunoId ? await db.avaliacoes.where('aluno_id').equals(alunoId).toArray() : await db.avaliacoes.toArray()
  return linhas.filter(ativo).map(r => r.dados).sort((a, b) =>
    b.data_avaliacao.localeCompare(a.data_avaliacao) || (b.criado_em ?? '').localeCompare(a.criado_em ?? ''))
}
