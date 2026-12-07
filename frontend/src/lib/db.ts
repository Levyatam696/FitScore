/**
 * Banco local (IndexedDB via Dexie): cópia dos dados do usuário + fila de envio.
 * Tudo o que o avaliador registra é gravado aqui primeiro e sincronizado depois (RF38).
 */
import Dexie, { type Table } from 'dexie'
import type { Aluno, Avaliacao, Conflito, EntradaFila, Instituicao, Local } from './tipos'

export interface LocalInstituicao extends Local<Instituicao> { id: string; nome: string }
export interface LocalAluno extends Local<Aluno> { id: string; instituicao_id: string; nome: string }
export interface LocalAvaliacao extends Local<Avaliacao> { id: string; aluno_id: string; data_avaliacao: string }

export interface Meta { chave: string; valor: unknown }

export class FitScoreDB extends Dexie {
  instituicoes!: Table<LocalInstituicao, string>
  alunos!: Table<LocalAluno, string>
  avaliacoes!: Table<LocalAvaliacao, string>
  fila!: Table<EntradaFila, number>
  conflitos!: Table<Conflito, string>
  meta!: Table<Meta, string>

  constructor(nome = 'fitscore') {
    super(nome)
    this.version(1).stores({
      instituicoes: 'id, nome',
      alunos: 'id, instituicao_id, nome',
      avaliacoes: 'id, aluno_id, data_avaliacao',
      fila: '++ordem, mutacao_id, [entidade+id], estado',
      conflitos: 'chave',
      meta: 'chave',
    })
  }
}

export const db = new FitScoreDB()

export const TABELAS = { instituicao: 'instituicoes', aluno: 'alunos', avaliacao: 'avaliacoes' } as const

/** Apaga todos os dados locais (ao sair da conta ou trocar de usuário no mesmo aparelho). */
export async function limparDadosLocais(): Promise<void> {
  await db.transaction('rw', [db.instituicoes, db.alunos, db.avaliacoes, db.fila, db.conflitos, db.meta], async () => {
    await Promise.all([db.instituicoes.clear(), db.alunos.clear(), db.avaliacoes.clear(), db.fila.clear(), db.conflitos.clear()])
    for (const chave of ['cursor', 'usuario_id', 'ultima_sync']) await db.meta.delete(chave)
  })
}
