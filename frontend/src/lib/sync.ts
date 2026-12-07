/**
 * Motor de sincronização (RF38). Ver docs/sincronizacao.md.
 *
 * Ciclo: envia a fila (push) → recebe alterações (pull). É disparado ao abrir o
 * app, ao voltar a conexão, a cada 30 s, ao voltar para a aba e logo após cada
 * gravação local. Em falha de rede, tenta de novo com espera crescente.
 */
import { ErroApi, ErroRede, lerSessao, requisicao, tokenExpirado } from './api'
import { db, TABELAS } from './db'
import { mesclar } from './mesclagem'
import { dadosPara } from './repo'
import type { Entidade, EntradaFila, Local, RegistroBase, ResultadoMutacao } from './tipos'
import { novoId } from './uuid'

export interface Transporte {
  push(mutacoes: unknown[]): Promise<ResultadoMutacao[]>
  pull(desde: number): Promise<RespostaPull>
}

export interface RespostaPull {
  instituicoes: RegistroBase[]
  alunos: RegistroBase[]
  avaliacoes: RegistroBase[]
  eliminacoes: { entidade: Entidade; id: string }[]
  cursor: number
  mais: boolean
  escopo_instituicoes: string[]
}

export const transporteHttp: Transporte = {
  push: mutacoes => requisicao<ResultadoMutacao[]>('/api/sync/push', { method: 'POST', corpo: { mutacoes } }),
  pull: desde => requisicao<RespostaPull>(`/api/sync/pull?desde=${desde}&limite=500`),
}

export interface EstadoSync {
  online: boolean
  executando: boolean
  ultimaSync: string | null
  ultimoErro: string | null
  precisaLogin: boolean
}

type Linha = Local<RegistroBase & Record<string, unknown>> & { id: string }
const tab = (e: Entidade) => db[TABELAS[e]] as unknown as import('dexie').Table<Linha, string>

function indices(e: Entidade, d: Record<string, unknown>) {
  if (e === 'aluno') return { instituicao_id: d.instituicao_id, nome: d.nome }
  if (e === 'avaliacao') return { aluno_id: d.aluno_id, data_avaliacao: d.data_avaliacao }
  return { nome: d.nome }
}

async function gravarDoServidor(e: Entidade, registro: Record<string, unknown>): Promise<void> {
  if (registro.excluido_em) {
    await tab(e).delete(registro.id as string)
    return
  }
  await tab(e).put({ id: registro.id as string, ...indices(e, registro), dados: registro as never, base: registro as never, pendente: false })
}

export class MotorSync {
  private estado: EstadoSync = {
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    executando: false, ultimaSync: null, ultimoErro: null, precisaLogin: false,
  }
  private ouvintes = new Set<() => void>()
  private emAndamento: Promise<void> | null = null
  private espera = 0
  private temporizador: ReturnType<typeof setTimeout> | null = null
  private intervalo: ReturnType<typeof setInterval> | null = null
  private transporte: Transporte
  private exigirSessao: boolean

  constructor(transporte: Transporte = transporteHttp, opcoes: { exigirSessao?: boolean } = {}) {
    this.transporte = transporte
    this.exigirSessao = opcoes.exigirSessao ?? true
  }

  // ---------------------------------------------------------------- estado observável
  obterEstado = (): EstadoSync => this.estado
  inscrever = (fn: () => void): (() => void) => {
    this.ouvintes.add(fn)
    return () => this.ouvintes.delete(fn)
  }
  private definir(parcial: Partial<EstadoSync>) {
    this.estado = { ...this.estado, ...parcial }
    this.ouvintes.forEach(f => f())
  }

  // ---------------------------------------------------------------- gatilhos
  iniciar(): () => void {
    void db.meta.get('ultima_sync').then(m => m && this.definir({ ultimaSync: m.valor as string }))
    const online = () => { this.definir({ online: true }); this.espera = 0; void this.sincronizar() }
    const offline = () => this.definir({ online: false })
    const visivel = () => { if (document.visibilityState === 'visible') void this.sincronizar() }
    const alterou = () => this.agendar(800)
    const sessao = () => { this.definir({ precisaLogin: false }); this.agendar(200) }
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', visivel)
    window.addEventListener('fitscore:alteracao-local', alterou)
    window.addEventListener('fitscore:sessao', sessao)
    this.intervalo = setInterval(() => void this.sincronizar(), 30_000)
    void this.sincronizar()
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', visivel)
      window.removeEventListener('fitscore:alteracao-local', alterou)
      window.removeEventListener('fitscore:sessao', sessao)
      if (this.intervalo) clearInterval(this.intervalo)
      if (this.temporizador) clearTimeout(this.temporizador)
    }
  }

  private agendar(ms: number) {
    if (this.temporizador) clearTimeout(this.temporizador)
    this.temporizador = setTimeout(() => void this.sincronizar(), ms)
  }

  /** Executa um ciclo completo. Chamadas simultâneas reaproveitam o ciclo em andamento. */
  sincronizar(): Promise<void> {
    if (this.emAndamento) return this.emAndamento
    this.emAndamento = this.ciclo().finally(() => { this.emAndamento = null })
    return this.emAndamento
  }

  private async ciclo(): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.definir({ online: false })
      return
    }
    if (this.exigirSessao && tokenExpirado(lerSessao())) {
      this.definir({ precisaLogin: true })
      return
    }
    this.definir({ executando: true })
    try {
      await this.enviar()
      await this.receber()
      const agora = new Date().toISOString()
      await db.meta.put({ chave: 'ultima_sync', valor: agora })
      this.espera = 0
      this.definir({ ultimaSync: agora, ultimoErro: null, online: true, precisaLogin: false })
    } catch (erro) {
      if (erro instanceof ErroApi && erro.status === 401) {
        this.definir({ precisaLogin: true, ultimoErro: 'Sessão expirada: entre novamente para sincronizar.' })
      } else if (erro instanceof ErroRede) {
        this.definir({ ultimoErro: 'Sem conexão com o servidor. Os dados continuam salvos neste dispositivo.' })
        this.espera = Math.min(this.espera ? this.espera * 2 : 5_000, 120_000)
        this.agendar(this.espera)
      } else {
        this.definir({ ultimoErro: erro instanceof Error ? erro.message : 'Falha na sincronização.' })
      }
    } finally {
      this.definir({ executando: false })
    }
  }

  // ---------------------------------------------------------------- envio
  private async proximoLote(): Promise<EntradaFila[]> {
    const pendentes = await db.fila.where('estado').equals('pendente').sortBy('ordem')
    const bloqueados = new Set(
      (await db.fila.where('estado').anyOf('erro', 'conflito').toArray()).map(e => `${e.entidade}:${e.id}`),
    )
    const vistos = new Set<string>()
    const lote: EntradaFila[] = []
    for (const e of pendentes) {
      const chave = `${e.entidade}:${e.id}`
      if (vistos.has(chave) || bloqueados.has(chave)) continue // uma mutação por registro por rodada, em ordem
      vistos.add(chave)
      lote.push(e)
      if (lote.length >= 100) break
    }
    return lote
  }

  private async enviar(): Promise<void> {
    for (let rodada = 0; rodada < 50; rodada++) {
      const lote = await this.proximoLote()
      if (!lote.length) return
      const mutacoes = []
      for (const e of lote) {
        const local = await tab(e.entidade).get(e.id)
        mutacoes.push({
          mutacao_id: e.mutacao_id, entidade: e.entidade, operacao: e.operacao, id: e.id,
          versao_base: local?.base?.versao ?? null, dados: e.dados, forcar: e.forcar,
        })
        await db.fila.update(e.ordem!, { tentativas: e.tentativas + 1 })
      }
      const resultados = await this.transporte.push(mutacoes)
      const porId = new Map(resultados.map(r => [r.mutacao_id, r]))
      for (const e of lote) {
        const r = porId.get(e.mutacao_id)
        if (r) await this.aplicarResultado(e, r)
      }
    }
  }

  private async aplicarResultado(e: EntradaFila, r: ResultadoMutacao): Promise<void> {
    const t = tab(e.entidade)
    await db.transaction('rw', [t, db.fila, db.conflitos], async () => {
      const local = await t.get(e.id)
      if (r.status === 'aplicada' || r.status === 'duplicada') {
        await db.fila.delete(e.ordem!)
        const restantes = await db.fila.where('[entidade+id]').equals([e.entidade, e.id]).count()
        const registro = r.registro as (RegistroBase & Record<string, unknown>) | null
        if (!registro) {
          if (!restantes) await t.delete(e.id)
          return
        }
        if (restantes && local) {
          await t.put({ ...local, base: registro, dados: { ...local.dados, versao: registro.versao } })
        } else {
          await gravarDoServidor(e.entidade, registro)
        }
        return
      }
      if (r.status === 'erro') {
        await db.fila.update(e.ordem!, { estado: 'erro', erro: r.erro ?? 'Erro ao sincronizar.' })
        return
      }
      // conflito
      const servidor = (r.registro ?? {}) as RegistroBase & Record<string, unknown>
      if (!local) {
        await db.fila.delete(e.ordem!)
        return
      }
      if (e.operacao === 'salvar' && !servidor.excluido_em) {
        const { mesclado, conflitos } = mesclar(local.base, local.dados, servidor)
        if (!conflitos.length) {
          // mesclagem automática: refaz a mutação sobre a versão atual do servidor
          const dados = { ...mesclado, id: e.id, versao: servidor.versao } as RegistroBase & Record<string, unknown>
          await t.put({ ...local, ...indices(e.entidade, dados), dados, base: servidor, pendente: true })
          await db.fila.update(e.ordem!, {
            mutacao_id: novoId(), dados: dadosPara(e.entidade, dados), tentativas: 0, estado: 'pendente', erro: null,
          })
          return
        }
        await db.fila.update(e.ordem!, { estado: 'conflito', erro: r.erro })
        await db.conflitos.put({
          chave: `${e.entidade}:${e.id}`, entidade: e.entidade, id: e.id, rotulo: e.rotulo,
          local: local.dados, servidor, campos: conflitos, mensagem: r.erro ?? 'Conflito de edição.',
          criado_em: new Date().toISOString(),
        })
        return
      }
      if (e.operacao === 'excluir' && servidor.excluido_em) {
        await db.fila.delete(e.ordem!)
        await t.delete(e.id)
        return
      }
      await db.fila.update(e.ordem!, { estado: 'conflito', erro: r.erro })
      await db.conflitos.put({
        chave: `${e.entidade}:${e.id}`, entidade: e.entidade, id: e.id, rotulo: e.rotulo,
        local: local.dados, servidor, campos: [],
        mensagem: servidor.excluido_em ? 'Este registro foi excluído em outro dispositivo.' : (r.erro ?? 'O registro mudou no servidor.'),
        criado_em: new Date().toISOString(),
      })
    })
  }

  // ---------------------------------------------------------------- recebimento
  private async receber(): Promise<void> {
    let desde = Number((await db.meta.get('cursor'))?.valor ?? 0)
    for (let pagina = 0; pagina < 1000; pagina++) {
      const resp = await this.transporte.pull(desde)
      await this.aplicarPull(resp)
      desde = resp.cursor
      if (!resp.mais) return
    }
  }

  async aplicarPull(resp: RespostaPull): Promise<void> {
    await db.transaction('rw', [db.instituicoes, db.alunos, db.avaliacoes, db.fila, db.conflitos, db.meta], async () => {
      const pendentes = new Set((await db.fila.toArray()).map(e => `${e.entidade}:${e.id}`))
      const grupos: [Entidade, RegistroBase[]][] = [['instituicao', resp.instituicoes], ['aluno', resp.alunos], ['avaliacao', resp.avaliacoes]]
      for (const [entidade, lista] of grupos) {
        for (const registro of lista) {
          if (pendentes.has(`${entidade}:${registro.id}`)) continue // edição local aguardando envio: decide no push
          await gravarDoServidor(entidade, registro as RegistroBase & Record<string, unknown>)
        }
      }
      for (const el of resp.eliminacoes) {
        await tab(el.entidade).delete(el.id)
        const entradas = await db.fila.where('[entidade+id]').equals([el.entidade, el.id]).primaryKeys()
        await db.fila.bulkDelete(entradas)
        await db.conflitos.delete(`${el.entidade}:${el.id}`)
      }
      // Remove cópias locais de instituições às quais o usuário perdeu acesso.
      const escopo = new Set(resp.escopo_instituicoes)
      for (const i of await db.instituicoes.toArray()) {
        if (!escopo.has(i.id) && !pendentes.has(`instituicao:${i.id}`) && i.base) await db.instituicoes.delete(i.id)
      }
      const instLocais = new Set(await db.instituicoes.toCollection().primaryKeys())
      for (const a of await db.alunos.toArray()) {
        if (!instLocais.has(a.instituicao_id) && !pendentes.has(`aluno:${a.id}`)) await db.alunos.delete(a.id)
      }
      const alunosLocais = new Set(await db.alunos.toCollection().primaryKeys())
      for (const av of await db.avaliacoes.toArray()) {
        if (!alunosLocais.has(av.aluno_id) && !pendentes.has(`avaliacao:${av.id}`)) await db.avaliacoes.delete(av.id)
      }
      await db.meta.put({ chave: 'cursor', valor: resp.cursor })
    })
  }

  // ---------------------------------------------------------------- ações do usuário
  async resolverConflito(chave: string, escolha: 'minha' | 'servidor'): Promise<void> {
    const conf = await db.conflitos.get(chave)
    if (!conf) return
    const t = tab(conf.entidade)
    await db.transaction('rw', [t, db.fila, db.conflitos], async () => {
      const entradas = await db.fila.where('[entidade+id]').equals([conf.entidade, conf.id]).toArray()
      const servidor = conf.servidor as RegistroBase & Record<string, unknown>
      if (escolha === 'servidor') {
        await db.fila.bulkDelete(entradas.map(e => e.ordem!))
        await gravarDoServidor(conf.entidade, servidor)
      } else {
        const local = await t.get(conf.id)
        if (local) await t.put({ ...local, base: servidor.excluido_em ? local.base : servidor, pendente: true })
        for (const e of entradas) {
          await db.fila.update(e.ordem!, {
            estado: 'pendente', erro: null, tentativas: 0, mutacao_id: novoId(),
            forcar: Boolean(servidor.excluido_em), dados: e.operacao === 'salvar' ? dadosPara(conf.entidade, conf.local) : e.dados,
          })
        }
      }
      await db.conflitos.delete(chave)
    })
    void this.sincronizar()
  }

  /** Descarta uma alteração recusada pelo servidor, voltando à última versão sincronizada. */
  async descartar(ordem: number): Promise<void> {
    const e = await db.fila.get(ordem)
    if (!e) return
    const t = tab(e.entidade)
    await db.transaction('rw', [t, db.fila, db.conflitos], async () => {
      await db.fila.delete(ordem)
      await db.conflitos.delete(`${e.entidade}:${e.id}`)
      const restantes = await db.fila.where('[entidade+id]').equals([e.entidade, e.id]).count()
      if (restantes) return
      const local = await t.get(e.id)
      if (!local) return
      if (local.base) await gravarDoServidor(e.entidade, local.base as RegistroBase & Record<string, unknown>)
      else await t.delete(e.id)
    })
  }
}

export const motorSync = new MotorSync()
