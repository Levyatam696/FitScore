import { beforeEach, describe, expect, it } from 'vitest'
import { ErroApi, ErroRede } from './api'
import { db, limparDadosLocais } from './db'
import { excluir, salvar } from './repo'
import { MotorSync, type RespostaPull, type Transporte } from './sync'
import type { Aluno, Avaliacao, Entidade, Instituicao, ResultadoMutacao } from './tipos'
import { novoId } from './uuid'

/** Servidor simulado em memória com o mesmo protocolo do backend (versões, idempotência, conflitos). */
class ServidorFalso implements Transporte {
  registros = new Map<string, Record<string, unknown>>()
  mutacoesVistas = new Map<string, ResultadoMutacao>()
  seq = 0
  offline = false
  perderResposta = false
  recebidas: Record<string, unknown>[] = []
  validar: (dados: Record<string, unknown> | null) => string | null = () => null

  async push(mutacoes: Record<string, unknown>[]): Promise<ResultadoMutacao[]> {
    if (this.offline) throw new ErroRede()
    const saida: ResultadoMutacao[] = []
    for (const m of mutacoes) {
      this.recebidas.push(m)
      const id = m.id as string, entidade = m.entidade as Entidade, chave = `${entidade}:${id}`
      const anterior = this.mutacoesVistas.get(m.mutacao_id as string)
      if (anterior) { saida.push({ ...anterior, status: 'duplicada' }); continue }
      const atual = this.registros.get(chave)
      const base = { mutacao_id: m.mutacao_id as string, entidade, id, erro: null }
      const erro = m.operacao === 'salvar' ? this.validar(m.dados as Record<string, unknown>) : null
      if (erro) { saida.push({ ...base, status: 'erro', versao: null, registro: null, erro }); continue }
      if (atual && !m.forcar && (atual.excluido_em || m.versao_base !== atual.versao)) {
        saida.push({ ...base, status: 'conflito', versao: atual.versao as number, registro: atual, erro: 'Versão desatualizada' })
        continue
      }
      let registro: Record<string, unknown> | null
      if (m.operacao === 'excluir') {
        registro = atual ? { ...atual, excluido_em: '2025-01-01T00:00:00Z', versao: (atual.versao as number) + 1, seq: ++this.seq } : null
      } else {
        registro = { ...(m.dados as object), id, versao: atual ? (atual.versao as number) + 1 : 1, seq: ++this.seq, excluido_em: null }
      }
      if (registro) this.registros.set(chave, registro)
      const r: ResultadoMutacao = { ...base, status: 'aplicada', versao: (registro?.versao as number) ?? null, registro }
      this.mutacoesVistas.set(m.mutacao_id as string, r)
      saida.push(r)
    }
    if (this.perderResposta) { this.perderResposta = false; throw new ErroRede() }
    return saida
  }

  async pull(desde: number): Promise<RespostaPull> {
    if (this.offline) throw new ErroRede()
    const todos = [...this.registros.entries()].filter(([, r]) => (r.seq as number) > desde)
    const de = (e: string) => todos.filter(([k]) => k.startsWith(`${e}:`)).map(([, r]) => r as never)
    const insts = [...this.registros.entries()].filter(([k]) => k.startsWith('instituicao:')).map(([, r]) => r.id as string)
    return { instituicoes: de('instituicao'), alunos: de('aluno'), avaliacoes: de('avaliacao'), eliminacoes: [],
      cursor: this.seq, mais: false, escopo_instituicoes: insts }
  }

  /** Simula outro dispositivo editando diretamente no servidor. */
  editarRemotamente(entidade: Entidade, id: string, mudar: (r: Record<string, unknown>) => Record<string, unknown>) {
    const chave = `${entidade}:${id}`
    const atual = this.registros.get(chave)!
    this.registros.set(chave, { ...mudar(structuredClone(atual)), versao: (atual.versao as number) + 1, seq: ++this.seq })
  }
}

const inst = (): Instituicao => ({ id: novoId(), versao: null, nome: 'Escola Offline', tipo: 'escola', rede: null, cidade: null, uf: null, observacoes: null })
const aluno = (instituicao_id: string): Aluno => ({
  id: novoId(), versao: null, instituicao_id, nome: 'Aluna Teste', sexo: 'F', data_nascimento: '2014-05-10', serie: null,
  turma: 'A', turno: null, matricula: null, possui_deficiencia: false, deficiencia_descricao: null, praticas_esportivas: [],
  observacoes: null, ativo: true,
})
const avaliacao = (aluno_id: string, resultados: Record<string, number> = {}): Avaliacao => ({
  id: novoId(), versao: null, aluno_id, data_avaliacao: '2025-03-10', horario: '08:00', temperatura_c: 24, local: null,
  observacoes: null, resultados, nao_realizados: {},
})

let servidor: ServidorFalso
let motor: MotorSync

async function criarTudoOffline() {
  const i = inst(), a = aluno(i.id), av = avaliacao(a.id, { estatura: 140 })
  await salvar('instituicao', i, 'Instituição')
  await salvar('aluno', a, 'Aluno')
  await salvar('avaliacao', av, 'Avaliação')
  return { i, a, av }
}

beforeEach(async () => {
  await limparDadosLocais()
  servidor = new ServidorFalso()
  motor = new MotorSync(servidor, { exigirSessao: false })
})

describe('operação offline e sincronização posterior (RF38)', () => {
  it('guarda tudo localmente sem conexão e envia em ordem quando a conexão volta', async () => {
    servidor.offline = true
    const { av } = await criarTudoOffline()
    await motor.sincronizar()
    expect(await db.fila.count()).toBe(3)
    expect(motor.obterEstado().ultimoErro).toMatch(/Sem conexão/)
    expect((await db.avaliacoes.get(av.id))?.pendente).toBe(true)

    servidor.offline = false
    await motor.sincronizar()
    expect(await db.fila.count()).toBe(0)
    expect(servidor.recebidas.map(m => m.entidade)).toEqual(['instituicao', 'aluno', 'avaliacao'])
    const local = await db.avaliacoes.get(av.id)
    expect(local?.pendente).toBe(false)
    expect(local?.base?.versao).toBe(1)
    expect(motor.obterEstado().ultimoErro).toBeNull()
  })

  it('várias edições antes de sincronizar viram uma única mutação', async () => {
    const { av } = await criarTudoOffline()
    await salvar('avaliacao', { ...av, resultados: { estatura: 140, abdominais: 20 } }, 'Avaliação')
    await salvar('avaliacao', { ...av, resultados: { estatura: 140, abdominais: 22 } }, 'Avaliação')
    expect(await db.fila.count()).toBe(3)
    await motor.sincronizar()
    expect(servidor.registros.get(`avaliacao:${av.id}`)?.resultados).toEqual({ estatura: 140, abdominais: 22 })
  })

  it('resposta perdida não duplica o registro (reenvio idempotente)', async () => {
    const { av } = await criarTudoOffline()
    servidor.perderResposta = true
    await motor.sincronizar()
    expect(await db.fila.count()).toBe(3) // não sabe se chegou
    await motor.sincronizar()
    expect(await db.fila.count()).toBe(0)
    expect(servidor.recebidas.filter(m => m.id === av.id)).toHaveLength(2)
    expect(servidor.registros.get(`avaliacao:${av.id}`)?.versao).toBe(1) // aplicada uma única vez
  })

  it('edição feita após um envio incerto é enviada depois, sobre a versão correta', async () => {
    const { av } = await criarTudoOffline()
    servidor.perderResposta = true
    await motor.sincronizar()
    await salvar('avaliacao', { ...av, resultados: { estatura: 140, abdominais: 30 } }, 'Avaliação')
    await motor.sincronizar()
    expect(await db.fila.count()).toBe(0)
    expect(servidor.registros.get(`avaliacao:${av.id}`)).toMatchObject({ versao: 2, resultados: { estatura: 140, abdominais: 30 } })
  })
})

describe('conflitos', () => {
  it('mescla automaticamente testes diferentes registrados em dois dispositivos', async () => {
    const { av } = await criarTudoOffline()
    await motor.sincronizar()
    servidor.editarRemotamente('avaliacao', av.id, r => ({ ...r, resultados: { ...(r.resultados as object), corrida_6min: 900 } }))
    await salvar('avaliacao', { ...av, versao: 1, resultados: { estatura: 140, abdominais: 25 } }, 'Avaliação')
    await motor.sincronizar()
    expect(await db.conflitos.count()).toBe(0)
    expect(servidor.registros.get(`avaliacao:${av.id}`)?.resultados).toEqual({ estatura: 140, corrida_6min: 900, abdominais: 25 })
    expect((await db.avaliacoes.get(av.id))?.dados.resultados).toEqual({ estatura: 140, corrida_6min: 900, abdominais: 25 })
  })

  it('conflito real fica pendente para o usuário e pode manter a versão local', async () => {
    const { av } = await criarTudoOffline()
    await motor.sincronizar()
    servidor.editarRemotamente('avaliacao', av.id, r => ({ ...r, resultados: { estatura: 145 } }))
    await salvar('avaliacao', { ...av, versao: 1, resultados: { estatura: 141 } }, 'Avaliação')
    await motor.sincronizar()
    const conf = await db.conflitos.toArray()
    expect(conf).toHaveLength(1)
    expect(conf[0].campos).toEqual(['resultados.estatura'])
    await motor.resolverConflito(conf[0].chave, 'minha')
    await motor.sincronizar()
    expect(servidor.registros.get(`avaliacao:${av.id}`)?.resultados).toEqual({ estatura: 141 })
    expect(await db.fila.count()).toBe(0)
  })

  it('conflito real pode ser resolvido aceitando a versão do servidor', async () => {
    const { av } = await criarTudoOffline()
    await motor.sincronizar()
    servidor.editarRemotamente('avaliacao', av.id, r => ({ ...r, resultados: { estatura: 145 } }))
    await salvar('avaliacao', { ...av, versao: 1, resultados: { estatura: 141 } }, 'Avaliação')
    await motor.sincronizar()
    await motor.resolverConflito(`avaliacao:${av.id}`, 'servidor')
    expect((await db.avaliacoes.get(av.id))?.dados.resultados).toEqual({ estatura: 145 })
    expect(await db.fila.count()).toBe(0)
  })
})

describe('erros, exclusões e recebimento', () => {
  it('erro de validação não trava a fila e pode ser descartado', async () => {
    servidor.validar = d => (d && d.nome === 'X' ? 'nome: muito curto' : null)
    const i = inst()
    await salvar('instituicao', i, 'Instituição boa')
    const ruim = { ...inst(), nome: 'X' }
    await salvar('instituicao', ruim, 'Instituição ruim')
    await motor.sincronizar()
    const fila = await db.fila.toArray()
    expect(fila).toHaveLength(1)
    expect(fila[0]).toMatchObject({ estado: 'erro', erro: 'nome: muito curto' })
    await motor.descartar(fila[0].ordem!)
    expect(await db.instituicoes.get(ruim.id)).toBeUndefined()
    expect(await db.instituicoes.get(i.id)).toBeDefined()
  })

  it('exclusão de registro nunca enviado não gera tráfego', async () => {
    const i = inst()
    await salvar('instituicao', i, 'Instituição')
    await excluir('instituicao', i.id, 'Instituição')
    expect(await db.fila.count()).toBe(0)
    await motor.sincronizar()
    expect(servidor.recebidas).toHaveLength(0)
  })

  it('exclusão de registro sincronizado é propagada', async () => {
    const { a } = await criarTudoOffline()
    await motor.sincronizar()
    await excluir('aluno', a.id, 'Aluno')
    await motor.sincronizar()
    expect(servidor.registros.get(`aluno:${a.id}`)?.excluido_em).toBeTruthy()
    expect(await db.alunos.get(a.id)).toBeUndefined()
  })

  it('recebe registros de outros dispositivos sem sobrescrever edições locais pendentes', async () => {
    const { av } = await criarTudoOffline()
    await motor.sincronizar()
    servidor.registros.set('instituicao:remota', { id: 'remota', nome: 'Outra Escola', versao: 1, seq: ++servidor.seq, excluido_em: null })
    servidor.editarRemotamente('avaliacao', av.id, r => ({ ...r, horario: '10:00' }))
    servidor.offline = true
    await salvar('avaliacao', { ...av, versao: 1, horario: '08:00', resultados: { estatura: 150 } }, 'Avaliação')
    servidor.offline = false
    await motor.aplicarPull(await servidor.pull(0))
    expect((await db.instituicoes.get('remota'))?.dados.nome).toBe('Outra Escola')
    expect((await db.avaliacoes.get(av.id))?.dados.resultados).toEqual({ estatura: 150 }) // local preservado
  })

  const pullVazio = (extra: Partial<RespostaPull>): RespostaPull => ({
    instituicoes: [], alunos: [], avaliacoes: [], eliminacoes: [], cursor: servidor.seq, mais: false, escopo_instituicoes: [], ...extra,
  })

  it('eliminação definitiva (LGPD) apaga a cópia local, a fila e as avaliações do aluno', async () => {
    const { i, a, av } = await criarTudoOffline()
    await motor.sincronizar()
    await salvar('avaliacao', { ...av, versao: 1, resultados: { estatura: 141 } }, 'Avaliação') // edição pendente
    await motor.aplicarPull(pullVazio({ eliminacoes: [{ entidade: 'aluno', id: a.id }, { entidade: 'avaliacao', id: av.id }], escopo_instituicoes: [i.id] }))
    expect(await db.alunos.get(a.id)).toBeUndefined()
    expect(await db.avaliacoes.get(av.id)).toBeUndefined()
    expect(await db.fila.count()).toBe(0)
    expect(await db.instituicoes.get(i.id)).toBeDefined()
  })

  it('perda de acesso a uma instituição remove do aparelho seus alunos e avaliações', async () => {
    const { i, a, av } = await criarTudoOffline()
    await motor.sincronizar()
    await motor.aplicarPull(pullVazio({ escopo_instituicoes: [] }))
    expect(await db.instituicoes.get(i.id)).toBeUndefined()
    expect(await db.alunos.get(a.id)).toBeUndefined()
    expect(await db.avaliacoes.get(av.id)).toBeUndefined()
  })
})

describe('sessão', () => {
  it('sem sessão válida não envia nada e preserva a fila', async () => {
    localStorage.removeItem('fitscore.sessao')
    const comSessao = new MotorSync(servidor) // exige sessão (padrão do app)
    await criarTudoOffline()
    await comSessao.sincronizar()
    expect(comSessao.obterEstado().precisaLogin).toBe(true)
    expect(servidor.recebidas).toHaveLength(0)
    expect(await db.fila.count()).toBe(3)
  })

  it('servidor respondendo 401 pede novo login e mantém os dados para enviar depois', async () => {
    const recusa: Transporte = {
      push: async () => { throw new ErroApi(401, 'Sessão expirada') },
      pull: async () => { throw new ErroApi(401, 'Sessão expirada') },
    }
    const m = new MotorSync(recusa, { exigirSessao: false })
    await criarTudoOffline()
    await m.sincronizar()
    expect(m.obterEstado()).toMatchObject({ precisaLogin: true })
    expect(await db.fila.count()).toBe(3)
    await motor.sincronizar() // depois de entrar de novo
    expect(await db.fila.count()).toBe(0)
  })
})
