# Testes

## Como rodar

Tudo de uma vez (Windows):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\testes.ps1           # backend, tipos, unitários, build e E2E
powershell -ExecutionPolicy Bypass -File scripts\testes.ps1 -SemE2E   # sem navegador
```

Separadamente:

```powershell
# Backend
cd backend; .\.venv\Scripts\python.exe -m pytest            # -v para ver cada teste
cd backend; .\.venv\Scripts\python.exe -m ruff check .      # análise estática (regras em pyproject.toml)

# Frontend: tipos e testes unitários
cd frontend; npx tsc -b; npx vitest run

# Ponta a ponta (precisa do build e do Chromium do Playwright)
cd frontend; npm run build
$env:PLAYWRIGHT_BROWSERS_PATH = "..\.tools\ms-playwright"   # onde os navegadores foram instalados
npx playwright install chromium                              # só na primeira vez
npx playwright test
```

Os testes E2E sobem sozinhos um servidor temporário (`backend/scripts/servidor_e2e.py`) com banco SQLite descartável
numa pasta temporária e um administrador de teste — não tocam em `data/`.

## O que é coberto

### Backend — pytest (`backend/tests`)

| Arquivo | Cobertura |
|---|---|
| `test_dominio_calculos.py` | protocolos carregados e isolados, faixas conforme as fontes (fronteiras ≥/>), protocolo sugerido pela idade, protocolos com faixas malformadas recusados, RCQ; arredondamento, idade na data (aniversário, 29/02), IMC/RCE, gabarito compartilhado de classificações, regras invertidas (monotonia em todas as idades e sexos), todas as categorias alcançáveis, validação de valores, avaliação parcial e dependências, recusa de tabelas malformadas, recarga a quente mantendo a última versão válida |
| `test_api_cadastros.py` | instituições e alunos (cadastro completo, validações, normalização, edição com controle de versão, exclusão, busca, injeção, curingas do LIKE como texto), escopo do avaliador, eliminação definitiva |
| `test_api_avaliacoes.py` | protocolo sugerido pela idade, protocolo de adultos classificando por faixas e imutável, seleção de itens; avaliação em etapas com contexto, valores inválidos, não realizados e dependências, idade na data, fora da faixa etária, histórico e evolução, PDF (conteúdo extraído e conferido), CSV e filtros, CSV sem injeção de fórmula e com a precisão de cada item, repetições fracionárias recusadas, exclusão |
| `test_seguranca.py` | login, mensagens que não revelam e-mails, bloqueio, conta inativa, tokens inválidos, troca de senha encerra sessões, rotas de administrador, gestão de usuários, cabeçalhos de segurança, auditoria sem dados pessoais, backup, referências com ETag |
| `test_sincronizacao.py` | lote offline em ordem, idempotência, não duplicação, conflito de versão e resolução, isolamento de erros, cursor e paginação, exclusões e eliminações, escopo, campos controlados pelo servidor |
| `test_contas_aluno.py` | conta de aluno por matrícula + nascimento (sem diferenciar maiúsculas), mensagem única para dados que não conferem, responsável e consentimento abaixo de 12 anos (sem dados pessoais na auditoria), uma conta por aluno e e-mail único, **todas as rotas da equipe recusam contas de aluno (403)**, área do aluno só com os próprios dados e PDF, aluno inativo perde o acesso, eliminação LGPD apaga a conta, administrador gerencia sem mudar o papel, limite de tentativas, reversão da migração recusada com contas existentes |
| `test_cadastro_professor.py` | pedido de conta de professor sem acesso até a aprovação (mensagem só para quem acerta a senha), pedido não escolhe papel/instituições/ativo, aprovação com instituições → acesso só a elas, recusa apaga o pedido (contas aprovadas não), validações, limite de pedidos, banco recusa conta pendente ativa, reversão da migração recusada com pedidos pendentes |
| `test_publico_geral.py` | conta individual/profissional com organização própria e isolada (dois profissionais não se enxergam), validações e limite de cadastros, novos tipos de organização, faixa gravada no banco, colunas de protocolo/faixa no CSV, PDF de adulto, reversão da 0005 recusada com dados novos e preservada sem eles |
| `test_cli.py` | criação de administrador e dados de demonstração identificados e coerentes (escola PROESP-Br e academia com protocolo de adultos) |
| `test_banco.py` | migrações (esquema idêntico ao modelo, reversão, banco antigo migrado com dados preservados, migração recusada sem alterar nada), persistência após reiniciar, restrições do banco (CHECK, FK, RESTRICT, unicidade), código e matrícula únicos, violação de integridade → 409 sem gravação, IMC/RCE/unidade/classificação gravados, idade recalculada, campos derivados não aceitos do cliente, consultas por aluno/turma/item/período, isolamento entre instituições, preservação de avaliações antigas, último acesso, backup e restauração com realinhamento da sincronização, comandos `migrar`/`situacao`/`recalcular`/`backups`/`restaurar` |

### Frontend — Vitest (`frontend/src/lib/*.test.ts`)

| Arquivo | Cobertura |
|---|---|
| `classificacao.test.ts` | mesmo gabarito do backend (`reference/casos-teste.json`, inclusive faixas, protocolo sugerido e RCQ), itens por protocolo e seleção, arredondamento, índices, processamento, melhor tentativa; IMC/RCE do navegador comparados ao resultado exato (BigInt) em 100 mil combinações e em todas as fronteiras x,x5; repetições inteiras |
| `mesclagem.test.ts` | mesclagem em três vias campo a campo, inclusive testes de uma avaliação |
| `sync.test.ts` | fila offline e envio em ordem, coalescência, resposta perdida sem duplicar, conflitos (automático, manter minha, manter do servidor), erro isolado e descarte, exclusões, recebimento sem sobrescrever pendências, eliminação LGPD, perda de acesso, sessão expirada |

### Ponta a ponta — Playwright (`frontend/e2e`)

Num Chromium real, contra o servidor real:

1. login → cadastro de instituição pelo painel vazio → cadastro de aluno (com validação e prática esportiva) →
   **edição** do aluno → nova avaliação → contexto (temperatura, local) → Dia 1 com **IMC e classificação em tempo
   real** → valor implausível recusado → **rede desligada**: registro salvo no aparelho e indicado como pendente →
   **rede religada**: valor confirmado no servidor → item não realizado com motivo → ajudante de tentativas →
   resumo → relatório (conteúdo, **layout de impressão** sem menus) → PDF do servidor → histórico e evolução.
2. todas as telas de consulta e administração abrem sem erros de JavaScript.
3. **gravação recusada pelo servidor**: com o aparelho offline, "outro aparelho" cadastra uma matrícula; o mesmo
   cadastro feito aqui é salvo localmente e, ao voltar a rede, o servidor recusa → aviso imediato com o motivo →
   "Resolver" → descarte na tela de Sincronização; a duplicidade passa a ser barrada no próprio formulário;
   **exclusão** de aluno pela interface, conferida após **recarregar** a página e no servidor (404); indicadores do
   **painel** conferidos com a API.
4. **permissões**: o administrador cria pela interface um avaliador vinculado a uma instituição; o avaliador não vê a
   outra instituição nem o menu de administração, é redirecionado ao tentar abrir `/admin/usuarios`, e a API recusa
   (403/404) mesmo chamada diretamente; sem token → 401.
5. **conta de aluno**: pela tela *Criar conta de aluno*, os campos do responsável aparecem para menor de 12 anos e o
   botão só libera com o consentimento; dados que não conferem → mensagem; a aluna entra e vê só a própria avaliação,
   baixa o PDF e vê a evolução; menus e rotas da equipe ausentes/redirecionados e API 403; sai e entra pelo login.
6. **conta de professor**: cadastro em *Sou professor*, login recusado enquanto aguarda aprovação, administrador vê o
   contador no menu, analisa o pedido, marca a escola e aprova; o professor entra e vê os alunos daquela escola.
7. **conta individual/profissional**: cadastro em *Uso individual ou profissional*, entra direto, vê só a própria
   organização (nada das escolas), cadastra uma pessoa sem campos escolares (grupo em vez de turma, sem matrícula),
   cria a avaliação com o protocolo de adultos sugerido pela idade, IMC 27,7 classificado como "Sobrepeso" na tela e
   gravado no servidor (`faixa = sobrepeso`).
8. layout de celular (Pixel 7) com navegação inferior; **responsividade**: em 412 px e 360 px de largura, as 12
   telas principais abrem sem rolagem horizontal da página e sem erros de JavaScript.

## Resultado da última execução (07/12/2026)

| Suíte | Resultado |
|---|---|
| pytest | 240 passaram |
| ruff (análise estática) | sem apontamentos |
| Vitest | 152 passaram |
| TypeScript (`tsc -b`) | sem erros |
| Build de produção | ok |
| Playwright | 8 passaram (7 desktop, 1 celular) |
