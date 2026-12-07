# Arquitetura

## Visão geral

```
┌──────────────────────── Navegador (PWA) ────────────────────────┐
│  Telas React ──► lib/repo (grava local) ──► IndexedDB (Dexie)    │
│      ▲              │                         │  instituicoes    │
│      │ useLiveQuery │ fila de mutações        │  alunos          │
│      │              ▼                         │  avaliacoes      │
│  lib/classificacao  lib/sync (MotorSync) ◄────┘  fila, conflitos │
│  (cálculo offline)      │  push / pull                           │
└─────────────────────────┼────────────────────────────────────────┘
                          │ HTTPS  /api/*
┌─────────────────────────▼──────── Servidor ─────────────────────┐
│ FastAPI: routers ─► services ─► domain (cálculo/classificação)   │
│                         │                ▲                       │
│                         ▼                │ ProvedorReferencia     │
│                  SQLAlchemy ─► SQLite/PostgreSQL   reference/*.json│
│ + serve o frontend compilado (frontend/dist) no mesmo endereço   │
└──────────────────────────────────────────────────────────────────┘
```

Um único processo (Uvicorn) entrega a API e o aplicativo, o que simplifica a instalação numa escola (um
computador ou um servidor pequeno). O frontend também pode ser servido por um CDN/servidor web separado.

## Princípios

1. **Local-first.** Toda gravação feita na interface vai primeiro para o IndexedDB e entra numa fila. A
   interface nunca espera a rede. O mesmo caminho é usado com e sem internet, o que evita um "modo offline"
   pouco exercitado. Ver [sincronizacao-offline.md](sincronizacao-offline.md).
2. **Regras de cálculo fora da interface e fora do código.** As fórmulas e regras de classificação ficam em
   módulos puros (`backend/app/domain/` e `frontend/src/lib/classificacao.ts`, `calculos.ts`). Os **números**
   (pontos de corte, faixas, unidades, precisão) ficam em JSON em `reference/`, carregados em tempo de execução.
3. **Duas implementações, um gabarito.** O cálculo roda no navegador (resultado instantâneo e offline) e no
   servidor (PDF, CSV, validação). `reference/casos-teste.json` é lido pelas duas suítes de teste, o que garante
   que as duas versões dão o mesmo resultado.
4. **Servidor é a fonte da verdade.** O servidor revalida tudo o que recebe (formato, faixas plausíveis, permissões,
   versão) e reclassifica a partir dos valores brutos. O navegador nunca envia classificações.
5. **Classificação derivada, não armazenada.** O banco guarda só os valores medidos. A classificação é
   calculada sempre que necessária, com a tabela ativa (ADR-005).

## Backend (`backend/app`)

| Camada | Responsabilidade |
|---|---|
| `domain/calculos.py` | arredondamento (ROUND_HALF_UP com `Decimal`), idade na data, IMC, RCE |
| `domain/classificacao.py` | validação de valores, classificação de saúde e desempenho, processamento de uma avaliação inteira |
| `domain/referencia.py` | leitura e **validação rígida** do catálogo e da tabela; recarga automática quando os arquivos mudam |
| `services/registros.py` | criar/editar/excluir com controle de versão (`versao`) e numeração global (`seq`) para sincronização |
| `services/sincronizacao.py` | `push` (mutações idempotentes) e `pull` (alterações desde um cursor, no escopo do usuário) |
| `services/acesso.py` | escopo por instituição (avaliador) ou total (administrador) |
| `services/auditoria.py` | registro de ações sem dados pessoais |
| `services/relatorio_pdf.py` | relatório A4 com ReportLab |
| `services/backup.py` | cópia consistente do SQLite com verificação de integridade e retenção |
| `routers/*` | HTTP: autenticação, usuários, cadastros, avaliações, sincronização, administração |
| `main.py` | fábrica da aplicação, cabeçalhos de segurança (CSP etc.), tratamento de erros em português, SPA |

## Frontend (`frontend/src`)

| Módulo | Responsabilidade |
|---|---|
| `lib/calculos.ts`, `lib/classificacao.ts` | espelho exato das regras do backend |
| `lib/referencia.ts` | tabela embutida no build (funciona no 1º uso offline) + atualização via `/api/referencias` (ETag) |
| `lib/db.ts` | banco local (Dexie): registros, fila, conflitos, metadados |
| `lib/repo.ts` | gravação local + enfileiramento (com coalescência de edições) |
| `lib/sync.ts` | motor de sincronização: envio, recebimento, novas tentativas, conflitos |
| `lib/mesclagem.ts` | mesclagem em três vias campo a campo |
| `lib/dados.ts` | *hooks* reativos de leitura |
| `contexto.tsx` | sessão, referência ativa, estado da sincronização |
| `components/`, `pages/` | interface |

Service worker (vite-plugin-pwa/Workbox) guarda o *shell* do aplicativo para abrir sem internet. As chamadas à
API **não** são armazenadas em cache pelo service worker: os dados offline ficam no IndexedDB, sob controle do app.

## Fluxos principais

**Registrar um teste:** campo perde o foco → valor validado contra o catálogo → `repo.salvar` grava no IndexedDB e
enfileira → a tela já mostra a classificação (calculada localmente) → `MotorSync` envia em ~1 s se houver rede →
servidor valida, grava, incrementa `versao`/`seq` e devolve o registro → o navegador atualiza a cópia de base.

**Abrir em outro aparelho:** login → `pull` desde o cursor 0 → o aparelho recebe as instituições permitidas, seus
alunos e avaliações → depois, só as diferenças.

**Relatório PDF:** `GET /api/avaliacoes/{id}/relatorio.pdf` → servidor reprocessa a avaliação e a anterior do
mesmo aluno → ReportLab. Offline, a impressão do navegador ("Salvar como PDF") usa o layout de impressão da tela.

## Escalabilidade

- Índices em `alunos(instituicao_id, nome)`, `avaliacoes(aluno_id, data_avaliacao)` e `seq`.
- Sincronização incremental e paginada (`limite` por página), sem enviar o banco inteiro.
- Escopo por instituição limita o volume em cada aparelho.
- Troca para PostgreSQL por variável de ambiente ([operacao.md](operacao.md)); a aplicação não guarda estado em
  memória além do cache das tabelas, então pode rodar com vários processos atrás de um balanceador.
