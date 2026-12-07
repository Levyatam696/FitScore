/** Cliente HTTP da API do FitScore. */
import type { Usuario } from './tipos'

const CHAVE_SESSAO = 'fitscore.sessao'

export interface Sessao {
  token: string
  expira_em: string
  usuario: Usuario
}

export class ErroApi extends Error {
  status: number
  corpo: unknown
  constructor(status: number, mensagem: string, corpo?: unknown) {
    super(mensagem)
    this.status = status
    this.corpo = corpo
  }
}

/** Falha de rede (sem internet ou servidor fora do ar). */
export class ErroRede extends Error {
  constructor() {
    super('Sem conexão com o servidor.')
  }
}

export function lerSessao(): Sessao | null {
  try {
    const bruto = localStorage.getItem(CHAVE_SESSAO)
    return bruto ? (JSON.parse(bruto) as Sessao) : null
  } catch {
    return null
  }
}

export function gravarSessao(s: Sessao | null): void {
  if (s) localStorage.setItem(CHAVE_SESSAO, JSON.stringify(s))
  else localStorage.removeItem(CHAVE_SESSAO)
  window.dispatchEvent(new CustomEvent('fitscore:sessao'))
}

export function tokenExpirado(s: Sessao | null): boolean {
  return !s || new Date(s.expira_em).getTime() <= Date.now()
}

type Opcoes = Omit<RequestInit, 'body'> & { corpo?: unknown; semToken?: boolean }

export async function requisicao<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  const { corpo, semToken, headers, ...resto } = opcoes
  const h = new Headers(headers)
  if (corpo !== undefined) h.set('Content-Type', 'application/json')
  const sessao = lerSessao()
  if (!semToken && sessao) h.set('Authorization', `Bearer ${sessao.token}`)
  let resp: Response
  try {
    resp = await fetch(caminho, { ...resto, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
  } catch {
    throw new ErroRede()
  }
  if (resp.status === 401 && !semToken) {
    window.dispatchEvent(new CustomEvent('fitscore:nao-autenticado'))
  }
  if (!resp.ok) {
    let dados: unknown = null
    try {
      dados = await resp.json()
    } catch {
      /* corpo vazio */
    }
    const detalhe = (dados as { detail?: unknown } | null)?.detail
    const msg = typeof detalhe === 'string' ? detalhe : resp.status >= 500 ? 'Erro no servidor. Tente novamente.' : `Erro ${resp.status}`
    if (resp.status >= 502 && resp.status <= 504) throw new ErroRede()
    throw new ErroApi(resp.status, msg, dados)
  }
  if (resp.status === 204) return undefined as T
  const tipo = resp.headers.get('content-type') ?? ''
  return (tipo.includes('application/json') ? await resp.json() : await resp.blob()) as T
}

export const api = {
  get: <T>(c: string) => requisicao<T>(c),
  post: <T>(c: string, corpo?: unknown) => requisicao<T>(c, { method: 'POST', corpo }),
  patch: <T>(c: string, corpo?: unknown) => requisicao<T>(c, { method: 'PATCH', corpo }),
  excluir: <T = void>(c: string) => requisicao<T>(c, { method: 'DELETE' }),
  baixar: async (caminho: string, nomeArquivo: string) => {
    const blob = await requisicao<Blob>(caminho)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nomeArquivo
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  },
}
