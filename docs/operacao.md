# Operação e produção

> O projeto **não foi publicado**. Este guia descreve o que é necessário para colocá-lo em uso real.

## Checklist para produção

- [ ] **HTTPS obrigatório** (certificado válido). Sem HTTPS, senhas trafegam abertas e o navegador não ativa o
      service worker (modo offline) fora de `localhost`.
- [ ] `FITSCORE_AMBIENTE=producao` — exige chave, desliga `/api/docs` e CORS, ativa HSTS.
- [ ] `FITSCORE_SECRET_KEY` com 32+ caracteres aleatórios, guardada fora do repositório
      (`python -c "import secrets; print(secrets.token_urlsafe(48))"`). Trocar a chave encerra todas as sessões.
- [ ] Banco: SQLite serve bem para **uma escola / um servidor**. Para vários servidores ou muitos usuários
      simultâneos, use PostgreSQL (abaixo).
- [ ] Backups automáticos ativos **e** cópia periódica para fora do servidor, criptografada; testar restauração
      (`app.cli restaurar`, abaixo).
- [ ] Criar o administrador com `python -m app.cli criar-admin` (não deixar `FITSCORE_ADMIN_SENHA` no ambiente).
- [ ] **Não** rodar `app.cli demo` no banco de produção.
- [ ] Rodar `scripts\testes.ps1` antes de cada atualização.
- [ ] Responsabilidades LGPD da instituição ([seguranca-e-lgpd.md](seguranca-e-lgpd.md)).

## Execução

```bash
cd frontend && npm ci && npm run build          # gera frontend/dist
cd ../backend && pip install -r requirements.txt
uvicorn app.main:get_app --factory --host 127.0.0.1 --port 8000 --proxy-headers
```

Coloque um proxy reverso com HTTPS (Caddy, Nginx, IIS) na frente, encaminhando tudo para a porta 8000. Exemplo Caddy:

```
fitscore.escola.exemplo.br {
    reverse_proxy 127.0.0.1:8000
}
```

No Windows Server, o Uvicorn pode ser registrado como serviço (ex.: NSSM) chamando `scripts\iniciar.ps1`.

Um único processo é suficiente para uma escola. Para mais processos (`--workers N`) use PostgreSQL: o SQLite aceita
um escritor por vez.

### Cloudflare (frontend) + servidor próprio (API)

A Cloudflare publica só o **frontend compilado** (`frontend/dist`). O backend (FastAPI + banco) **não roda na
Cloudflare** e continua num servidor próprio, com HTTPS. Um Worker mínimo (`frontend/worker/index.ts`) repassa
`/api/*` a esse servidor, então o navegador fala com uma única origem — sem CORS e sem mudar o app.

| Arquivo | Papel |
|---|---|
| `wrangler.jsonc` (raiz) | build (instala e roda `npm run build` em `frontend/`), pasta publicada (`frontend/dist`), fallback de SPA, `/api/*` → Worker, `FITSCORE_API_ORIGIN` |
| `frontend/worker/index.ts` | repassa `/api/*` ao backend (com o IP real do usuário); sem backend configurado responde 503 |
| `frontend/public/_headers` | mesmos cabeçalhos de segurança e cache que o backend aplica quando ele serve o app |

1. Publique o backend com HTTPS num endereço próprio (ex.: `https://api.fitscore.exemplo.br`), como na seção
   anterior — ou com um *Cloudflare Tunnel* (`cloudflared`) apontando para `http://127.0.0.1:8000`, sem abrir portas.
   Inicie o Uvicorn com `--proxy-headers --forwarded-allow-ips="*"` **apenas se** o servidor só aceitar conexões
   vindas da Cloudflare/túnel; assim o limite de tentativas de login e a auditoria registram o IP real do usuário.
2. Cadastre no Worker o segredo `FITSCORE_API_ORIGIN` com esse endereço (sem barra no fim):
   `npx wrangler secret put FITSCORE_API_ORIGIN` ou no painel (*Settings → Variables and Secrets → Type: Secret*).
   É segredo, e não variável do `wrangler.jsonc`, para que os deploys pelo Git não o apaguem.
3. Publique **a partir da raiz do repositório** (a primeira vez pede login na conta Cloudflare):

   ```bash
   npx wrangler login       # só na primeira vez
   npx wrangler deploy      # instala dependências, roda "npm run build" em frontend/ e publica frontend/dist
   ```

   O mesmo, de dentro de `frontend/`: `npm run deploy`. `npm run deploy:teste` faz tudo menos publicar (confere
   build e configuração). `npx wrangler dev` (na raiz) roda o mesmo Worker localmente em `http://127.0.0.1:8787`
   (use `--var FITSCORE_API_ORIGIN:http://127.0.0.1:8000` para apontar para o backend local).

   Sinal de configuração errada: o log do deploy mostra "Build command: None" ou envia arquivos `.tsx`. Isso acontece
   quando o Wrangler roda numa pasta sem `wrangler.jsonc` e tenta adivinhar o projeto — o site fica em branco.

**Deploy pelo Git (Workers Builds):** em *Settings → Build*, deixe **Root directory** na raiz (`/`), **Build command**
vazio (o `wrangler.jsonc` já instala e compila) e **Deploy command** `npx wrangler deploy`.

#### Backend no próprio PC (grátis): `scripts\servidor-publico.ps1`

```powershell
powershell -ExecutionPolicy Bypass -File scripts\servidor-publico.ps1
```

Liga o backend (banco em `data\fitscore.db`), abre um *Cloudflare Tunnel* gratuito (baixa o `cloudflared` oficial
para `.tools\` na primeira vez, conferindo a assinatura) e grava no Worker os segredos `FITSCORE_API_ORIGIN` (endereço
do túnel, que muda a cada início) e `FITSCORE_PROXY_SEGREDO` (guardado em `data\.proxy_segredo`). Na primeira vez pede
login na Cloudflare pelo navegador. O site funciona para qualquer pessoa **enquanto o PC estiver ligado com a janela
do script aberta**; fechado, o app abre mas mostra "Sem conexão com o servidor". Túneis gratuitos não têm garantia de
disponibilidade: se cair, rode o script de novo.

#### Backend num servidor na nuvem (Railway, Render, Fly.io…)

O `Dockerfile` da raiz empacota só o backend e as tabelas de referência (`reference/`), já em modo produção.
O banco SQLite e as cópias de segurança ficam em `/data`, que **precisa** ser um volume/disco persistente — sem
ele, os dados somem a cada publicação. `railway.json` configura o Railway (Dockerfile + verificação em `/api/saude`).

Variáveis do servidor:

| Variável | Valor |
|---|---|
| `FITSCORE_SECRET_KEY` | 48+ caracteres aleatórios (`python -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `FITSCORE_PROXY_SEGREDO` | outro valor aleatório; o **mesmo** cadastrado como *Secret* no Worker |
| `FITSCORE_ADMIN_EMAIL`, `FITSCORE_ADMIN_SENHA` | opcional, só na primeira inicialização (cria o administrador); apague depois |

Com `FITSCORE_PROXY_SEGREDO`, a API só atende o Worker (que envia o cabeçalho `X-FitScore-Proxy`); acesso direto ao
endereço do servidor recebe 403 — exceto `/api/saude`. Isso também torna confiável o IP do usuário repassado pelo
Worker (limite de tentativas de login e auditoria).

Passos no Railway:

1. *New Project → Deploy from GitHub repo* → escolha o repositório. Ele detecta o `Dockerfile`.
2. No serviço: *Settings → Volumes → Add Volume* com **Mount path** `/data`.
3. *Variables*: as da tabela acima.
4. *Settings → Networking → Generate Domain* (porta `8000`). Confira `https://<endereço>/api/saude`.
5. No painel do Worker, *Settings → Variables and Secrets → Add → Type: Secret*: `FITSCORE_API_ORIGIN` = esse
   endereço (sem barra no fim) e `FITSCORE_PROXY_SEGREDO` = o mesmo valor do servidor.

As cópias automáticas ficam no mesmo volume que o banco: ative também os backups de volume do provedor, se houver,
e exporte periodicamente os dados (*Administração → Sistema → exportar avaliações*).

### Uso na rede local (sem internet)

`scripts\iniciar.ps1 -Rede` aceita conexões de outros aparelhos da rede. Para o modo offline funcionar nesses aparelhos
é necessário HTTPS (certificado da rede interna) — sem ele o app funciona apenas online. Alternativa: cada professor
usa o app pelo endereço público com HTTPS e trabalha offline na quadra.

## Backups (SQLite)

- Automático: a cada hora o servidor verifica se a última cópia tem mais de 24 h; se tiver, cria
  `data/backups/fitscore-AAAAMMDD-HHMMSS.db` com a API de backup do SQLite (consistente com o banco em uso),
  confere `PRAGMA integrity_check` e mantém as 14 mais recentes (`FITSCORE_BACKUP_RETENCAO`).
- Manual: *Administração → Sistema → Criar cópia agora* ou `python -m app.cli backup`. Listar: `python -m app.cli backups`.
- Antes de aplicar migrações num banco existente, o servidor guarda `data/backups/pre-migracao-*.db`.
- **Restaurar** (com o servidor **parado**):

  ```powershell
  cd backend
  .\.venv\Scripts\python.exe -m app.cli restaurar ..\data\backups\fitscore-AAAAMMDD-HHMMSS.db --confirmar
  ```

  O comando confere a integridade da cópia e se ela é mesmo um banco do FitScore, guarda o banco atual em
  `data/backups/pre-restauracao-*.db` (para desfazer, restaure essa cópia), copia o backup e aplica as migrações
  pendentes (uma cópia antiga é levada à estrutura atual). Em seguida ajusta a sincronização para que os aparelhos
  **voltem ao ponto restaurado**: todos os registros são reenviados a eles no estado do backup, e os criados depois do
  backup recebem marca de eliminação (somem dos aparelhos). Alterações que ainda estavam na fila de um aparelho são
  enviadas normalmente; se partirem de uma versão posterior ao backup, aparecem como conflito para o usuário decidir.
- **Teste a restauração** periodicamente numa cópia (ex.: `FITSCORE_DATABASE_URL` apontando para outro arquivo).

## PostgreSQL

Preparado, **não testado** nesta entrega (os testes usam SQLite):

1. `pip install "psycopg[binary]"`
2. `FITSCORE_DATABASE_URL=postgresql+psycopg://fitscore:SENHA@host:5432/fitscore`
3. `python -m app.cli migrar` (ou simplesmente iniciar o servidor) cria as tabelas pelas migrações.
4. Backup e restauração com as ferramentas do PostgreSQL (`pg_dump -Fc fitscore > fitscore.dump` /
   `pg_restore`); o backup interno é só para SQLite.

Recomenda-se rodar a suíte de testes apontando para um PostgreSQL de teste antes de adotar.

## Atualizações

- **Tabelas de referência:** editar `reference/` — sem reiniciar ([atualizar-tabelas.md](atualizar-tabelas.md)).
- **Aplicativo:** `npm run build` e reiniciar o servidor. Os navegadores mostram o aviso "Nova versão do FitScore disponível" com o botão "Atualizar";
  dados locais e fila são preservados.
- **Estrutura do banco:** migrações versionadas (Alembic, `backend/migrations/versions/`). O servidor aplica as
  pendentes ao iniciar (com cópia de segurança antes); também é possível aplicar à parte com
  `python -m app.cli migrar` e conferir com `python -m app.cli situacao`. Ver [banco-de-dados.md](banco-de-dados.md).

## Monitoramento

- `GET /api/saude` → `{"status":"ok","referencia":"<hash>","erro_referencia":null}` (para verificador de disponibilidade).
- *Administração → Sistema*: tabela ativa, erros de recarga, backups.
- *Administração → Auditoria*: acessos, falhas de login, exportações, eliminações.
