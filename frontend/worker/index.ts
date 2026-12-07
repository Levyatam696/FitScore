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
  /** Segredo compartilhado com o backend (FITSCORE_PROXY_SEGREDO). Cadastre como "Secret" no painel, nunca no repositório. */
  FITSCORE_PROXY_SEGREDO?: string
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
    cabecalhos.delete('Host') // o servidor na nuvem escolhe o app pelo próprio endereço, não pelo do Worker
    // IP real do usuário: o backend usa a origem para limitar tentativas de login e registrar a auditoria.
    const ip = request.headers.get('CF-Connecting-IP')
    if (ip) cabecalhos.set('X-Forwarded-For', ip)
    cabecalhos.set('X-Forwarded-Proto', 'https')
    cabecalhos.set('X-Forwarded-Host', url.host)
    // Prova ao backend que a requisição passou por este Worker (o valor vindo do navegador é descartado).
    cabecalhos.delete('X-FitScore-Proxy')
    const segredo = env.FITSCORE_PROXY_SEGREDO?.trim()
    if (segredo) cabecalhos.set('X-FitScore-Proxy', segredo)

    try {
      const resposta = await fetch(destino, {
        method: request.method,
        headers: cabecalhos,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        redirect: 'manual',
      })
      // 520–530: erros da própria Cloudflare ao alcançar a origem (ex.: o PC/túnel do servidor está desligado).
      if (resposta.status >= 520 && resposta.status <= 530) {
        return erroJson(503, 'O servidor do FitScore está desligado no momento.')
      }
      return resposta
    } catch {
      return erroJson(502, 'Não foi possível falar com o servidor do FitScore.')
    }
  },
}
