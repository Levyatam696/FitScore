import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { api, gravarSessao, lerSessao, requisicao, type Sessao } from './lib/api'
import { db, limparDadosLocais } from './lib/db'
import { atualizarReferencia, protocoloPadrao, REFERENCIAS_EMBUTIDAS, referenciaLocal } from './lib/referencia'
import { motorSync } from './lib/sync'
import type { Referencia, Referencias, Usuario } from './lib/tipos'

// ---------------------------------------------------------------- sessão
type RespostaLogin = { access_token: string; expira_em: string; usuario: Usuario }

/** Criação de conta de aluno (vínculo por matrícula + data de nascimento; responsável se < 12 anos). */
export interface CadastroAluno {
  matricula: string
  data_nascimento: string
  email: string
  senha: string
  responsavel_nome?: string
  consentimento_responsavel?: boolean
}

/** Conta de uso individual/profissional: cria a conta e uma organização própria (sem aprovação). */
export interface CadastroProfissional {
  nome: string
  email: string
  senha: string
  organizacao_nome: string
  organizacao_tipo: string
}

interface CtxSessao {
  sessao: Sessao | null
  usuario: Usuario | null
  entrar: (email: string, senha: string) => Promise<void>
  cadastrarAluno: (dados: CadastroAluno) => Promise<void>
  cadastrarProfissional: (dados: CadastroProfissional) => Promise<void>
  sair: (forcar?: boolean) => Promise<{ pendentes: number } | null>
  ehAdmin: boolean
  ehAluno: boolean
}
const SessaoCtx = createContext<CtxSessao | null>(null)

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>(() => lerSessao())

  useEffect(() => {
    const atualizar = () => setSessao(lerSessao())
    window.addEventListener('fitscore:sessao', atualizar)
    window.addEventListener('storage', atualizar)
    return () => {
      window.removeEventListener('fitscore:sessao', atualizar)
      window.removeEventListener('storage', atualizar)
    }
  }, [])

  // Atualiza perfil/permissões quando houver conexão (papel ou instituições podem ter mudado).
  useEffect(() => {
    if (!sessao || !navigator.onLine) return
    requisicao<Usuario>('/api/auth/me').then(u => {
      const atual = lerSessao()
      if (atual && JSON.stringify(atual.usuario) !== JSON.stringify(u)) gravarSessao({ ...atual, usuario: u })
    }).catch(() => { /* offline ou sessão expirada: segue com os dados locais */ })
  }, [sessao?.token]) // eslint-disable-line react-hooks/exhaustive-deps

  const iniciarSessao = useCallback(async (r: RespostaLogin) => {
    const anterior = (await db.meta.get('usuario_id'))?.valor
    if (anterior && anterior !== r.usuario.id) {
      const pendentes = await db.fila.count()
      if (pendentes) throw new Error(`Este aparelho tem ${pendentes} alteração(ões) de outro usuário ainda não sincronizada(s). Peça para essa pessoa entrar e sincronizar antes.`)
      await limparDadosLocais()
    }
    await db.meta.put({ chave: 'usuario_id', valor: r.usuario.id })
    gravarSessao({ token: r.access_token, expira_em: r.expira_em, usuario: r.usuario })
  }, [])

  const entrar = useCallback(async (email: string, senha: string) => {
    await iniciarSessao(await requisicao<RespostaLogin>('/api/auth/login', { method: 'POST', corpo: { email, senha }, semToken: true }))
  }, [iniciarSessao])

  const cadastrarAluno = useCallback(async (dados: CadastroAluno) => {
    await iniciarSessao(await requisicao<RespostaLogin>('/api/auth/cadastro-aluno', { method: 'POST', corpo: dados, semToken: true }))
  }, [iniciarSessao])

  const cadastrarProfissional = useCallback(async (dados: CadastroProfissional) => {
    await iniciarSessao(await requisicao<RespostaLogin>('/api/auth/cadastro-profissional', { method: 'POST', corpo: dados, semToken: true }))
  }, [iniciarSessao])

  const sair = useCallback(async (forcar = false) => {
    let pendentes = await db.fila.count()
    if (pendentes && navigator.onLine) {
      await motorSync.sincronizar()
      pendentes = await db.fila.count()
    }
    if (pendentes && !forcar) return { pendentes }
    await limparDadosLocais() // aparelho compartilhado: não deixa dados de alunos para trás
    gravarSessao(null)
    return null
  }, [])

  const valor = useMemo<CtxSessao>(() => ({
    sessao, usuario: sessao?.usuario ?? null, entrar, cadastrarAluno, cadastrarProfissional, sair,
    ehAdmin: sessao?.usuario.papel === 'admin', ehAluno: sessao?.usuario.papel === 'aluno',
  }), [sessao, entrar, cadastrarAluno, cadastrarProfissional, sair])
  return <SessaoCtx.Provider value={valor}>{children}</SessaoCtx.Provider>
}

export function useSessao(): CtxSessao {
  const c = useContext(SessaoCtx)
  if (!c) throw new Error('useSessao fora do ProvedorSessao')
  return c
}

// ---------------------------------------------------------------- referência (protocolos)
const RefCtx = createContext<Referencias>(REFERENCIAS_EMBUTIDAS)

export function ProvedorReferencia({ children }: { children: ReactNode }) {
  const [ref, setRef] = useState<Referencias>(REFERENCIAS_EMBUTIDAS)
  useEffect(() => {
    let vivo = true
    referenciaLocal().then(r => vivo && setRef(r))
    const buscar = () => atualizarReferencia().then(r => { if (r && vivo) setRef(r) }).catch(() => undefined)
    buscar()
    window.addEventListener('online', buscar)
    return () => { vivo = false; window.removeEventListener('online', buscar) }
  }, [])
  return <RefCtx.Provider value={ref}>{children}</RefCtx.Provider>
}

/** Todos os protocolos. Para classificar uma avaliação use ``protocoloDaAvaliacao``. */
export const useReferencias = () => useContext(RefCtx)
/** Protocolo padrão (PROESP-Br): painéis e telas que tratam das tabelas escolares. */
export const useReferencia = (): Referencia => protocoloPadrao(useContext(RefCtx))

// ---------------------------------------------------------------- sincronização
export function useEstadoSync() {
  return useSyncExternalStore(motorSync.inscrever, motorSync.obterEstado)
}

export function useContagensFila() {
  return useLiveQuery(async () => {
    const fila = await db.fila.toArray()
    return {
      pendentes: fila.filter(f => f.estado === 'pendente').length,
      erros: fila.filter(f => f.estado === 'erro').length,
      conflitos: await db.conflitos.count(),
      total: fila.length,
    }
  }, [], { pendentes: 0, erros: 0, conflitos: 0, total: 0 })
}

export { api }
