/**
 * Worker do FitScore na Cloudflare.
 *
 * Os arquivos do app (frontend/dist) são servidos pelo Static Assets, com fallback de SPA (ver wrangler.jsonc).
 * Este código só roda para /api/*: repassa a requisição ao backend FastAPI, que continua sendo o mesmo servidor
 * Python (não roda na Cloudflare). Assim o navegador fala sempre com a mesma origem — o frontend chama `/api/...`
 * sem mudança, sem CORS, e a CSP `connect-src 'self'` continua valendo.
 */

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  /** Origem HTTPS do backend, sem barra no fim. Ex.: https://api.fitscore.exemplo.br */
  FITSCORE_API_ORIGIN?: string
}

function erroJson(status: number, detail: string): Response {
  // O frontend trata 502–504 como "sem conexão com o servidor" (os dados continuam salvos no aparelho).
  return new Response(JSON.stringify({ detail }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)

    const origem = env.FITSCORE_API_ORIGIN?.trim().replace(/\/+$/, '')
    if (!origem) return erroJson(503, 'Servidor do FitScore não configurado (FITSCORE_API_ORIGIN).')

    const destino = new URL(url.pathname + url.search, origem)
    const cabecalhos = new Headers(request.headers)
    // IP real do usuário: o backend usa a origem para limitar tentativas de login e registrar a auditoria.
    const ip = request.headers.get('CF-Connecting-IP')
    if (ip) cabecalhos.set('X-Forwarded-For', ip)
    cabecalhos.set('X-Forwarded-Proto', 'https')
    cabecalhos.set('X-Forwarded-Host', url.host)

    try {
      return await fetch(destino, {
        method: request.method,
        headers: cabecalhos,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        redirect: 'manual',
      })
    } catch {
      return erroJson(502, 'Não foi possível falar com o servidor do FitScore.')
    }
  },
}
