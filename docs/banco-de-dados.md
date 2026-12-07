# Banco de dados

Servidor: **SQLAlchemy 2** com **SQLite** por padrão (`data/fitscore.db`, WAL e chaves estrangeiras ativadas) e
compatibilidade com PostgreSQL (`FITSCORE_DATABASE_URL`). A estrutura é criada e evoluída por **migrações versionadas
(Alembic)**. O navegador tem um banco local próprio (IndexedDB) para o modo offline, descrito no fim.

## Como iniciar o banco

```powershell
cd backend
.\.venv\Scripts\python.exe -m app.cli migrar      # cria o banco (ou aplica as migrações pendentes)
.\.venv\Scripts\python.exe -m app.cli situacao    # revisão atual × mais recente
.\.venv\Scripts\python.exe -m app.cli criar-admin --email voce@escola.br --nome "Seu Nome"
```

Não é obrigatório rodar `migrar` à parte: o servidor aplica as migrações pendentes ao iniciar. A URL do banco vem de
`FITSCORE_DATABASE_URL` (arquivo `.env`, fora do controle de versão; modelo em `.env.example`). Credenciais de
PostgreSQL ficam só nessa variável, nunca no código ou em `alembic.ini`.

## Migrações

| Revisão | Conteúdo |
|---|---|
| `0001_esquema_inicial` | o esquema que as versões anteriores criavam com `create_all` (gerado por autogeração) |
| `0002_aperfeicoamento_do_banco` | dados da instituição, restrições CHECK e de unicidade, idade/status da avaliação, IMC/RCE e classificação gravados nos resultados, último acesso, índices de consulta |
| `0003_contas_de_aluno` | papel `aluno` em `usuarios`, vínculo único com o aluno (`aluno_id`, apagado junto com o aluno), nome do responsável e data do consentimento (LGPD art. 14). A reversão é **recusada** enquanto houver contas de aluno, para não apagá-las sem decisão explícita |
| `0004_cadastro_de_professor` | `aguardando_aprovacao` e `solicitacao` em `usuarios`: professor que se cadastra sozinho fica inativo até o administrador aprovar (CHECK: pendente nunca está ativo). A reversão é recusada enquanto houver pedidos pendentes |
| `0005_publico_geral` | novos tipos de instituição/organização no CHECK (`academia`, `assessoria`, `clinica`, `universidade`, `equipe`, `pessoal`); `avaliacoes.itens_selecionados` (JSON, nulo = todos os itens do protocolo); `resultados.faixa` (classificação por faixas). Só **acrescenta** — nenhum dado existente muda. A reversão é **recusada** enquanto houver organização de tipo novo ou avaliação fora do PROESP-Br/com seleção de itens |

- **Banco novo:** recebe 0001 → 0002 → 0003 → 0004 → 0005.
- **Banco antigo** (criado por `create_all`, sem `alembic_version`): é marcado como 0001 e recebe só a 0002; os dados
  são preservados. Os campos derivados das avaliações existentes são preenchidos na inicialização seguinte
  (`registros.recalcular_derivados`).
- **Segurança da migração:** antes de migrar um banco SQLite com dados, é feita a cópia `data/backups/pre-migracao-*.db`.
  No SQLite a migração roda numa transação única (`BEGIN IMMEDIATE`) com as chaves estrangeiras desligadas só durante a
  recriação das tabelas e conferidas no fim (`PRAGMA foreign_key_check`): ou aplica inteira, ou nada muda. A 0002
  verifica antes se há dados que violariam as novas restrições (matrícula repetida, sexo fora de M/F…) e, se houver,
  para com uma mensagem clara, sem alterar nada.
- **Reverter:** `python -m alembic downgrade 0001` (a 0002 tem `downgrade`).
- **Nova migração:** altere `app/models.py` e gere com
  `python -m alembic revision --autogenerate -m "descricao"`; revise o arquivo (a autogeração não detecta CHECK) e
  rode os testes — `test_migracoes_criam_exatamente_o_esquema_do_modelo` falha se modelo e migrações divergirem.

## Diagrama

```
usuarios ──< usuario_instituicao >── instituicoes ──< alunos ──< avaliacoes ──< resultados
   ^                                                                 │
   └──────────────────────────────────────────── avaliador_id ───────┘

auditoria   mutacoes_sincronizadas   eliminacoes   contadores   alembic_version
```

| Relacionamento | Cardinalidade | Ao excluir o "pai" |
|---|---|---|
| usuário ↔ instituição (`usuario_instituicao`) | N:N | o vínculo é apagado (CASCADE) |
| instituição → alunos | 1:N | **recusado** enquanto houver alunos (RESTRICT) |
| aluno → avaliações | 1:N | recusado no banco (RESTRICT); a exclusão é lógica e a eliminação LGPD apaga explicitamente |
| avaliação → resultados | 1:N | resultados apagados junto (CASCADE) |
| usuário → avaliações (avaliador) | 1:N | `avaliador_id` vira nulo (SET NULL) |
| aluno → conta de aluno (`usuarios.aluno_id`) | 1:0..1 | a conta é apagada junto (CASCADE; a eliminação LGPD também a apaga explicitamente) |

## Tabelas

### `usuarios`
| coluna | tipo | observação |
|---|---|---|
| id | UUID (texto) | PK |
| nome, email | texto | e-mail **único**, guardado em minúsculas |
| senha_hash | texto | **Argon2id** — a senha nunca é armazenada |
| papel | `admin` \| `avaliador` \| `aluno` | CHECK |
| aluno_id | UUID, FK → alunos | só em contas de aluno (CHECK: preenchido **se e somente se** papel = `aluno`); índice **único**: uma conta por aluno |
| aguardando_aprovacao | bool | professor que se cadastrou sozinho e ainda não foi aprovado (CHECK: nunca junto com `ativo`) |
| solicitacao | texto (300) | escola e função informadas pelo professor no pedido |
| responsavel_nome, consentimento_em | texto, data/hora UTC | preenchidos quando o aluno tinha menos de 12 anos ao criar a conta (consentimento do responsável, LGPD art. 14) |
| ativo | bool | status da conta: inativo não entra e tem as sessões encerradas |
| token_versao | int | incrementado ao trocar senha/desativar → invalida tokens antigos |
| tentativas_falhas, bloqueado_ate | | bloqueio temporário após tentativas erradas |
| ultimo_login | data/hora UTC | último login bem-sucedido |
| ultimo_acesso | data/hora UTC | última requisição autenticada (gravado no máximo a cada 5 min) |
| criado_em, atualizado_em | data/hora UTC | |

### `usuario_instituicao`
Vínculo N:N. Define quais instituições (e portanto quais alunos, avaliações e resultados) um avaliador vê.
Administradores veem tudo. Quem cadastra uma instituição é vinculado a ela automaticamente.

### Campos comuns às entidades sincronizáveis (`instituicoes`, `alunos`, `avaliacoes`)
| coluna | uso |
|---|---|
| id | UUID gerado **no aparelho** que criou o registro (permite criar offline sem colisão) |
| versao | começa em 1; +1 a cada alteração — controle de concorrência otimista |
| seq | número global crescente da última alteração — cursor da sincronização |
| criado_em, atualizado_em, criado_por, atualizado_por | rastreabilidade |
| excluido_em | exclusão lógica (o registro some das listas e a exclusão é propagada aos aparelhos) |

### `instituicoes`
| coluna | observação |
|---|---|
| nome | obrigatório |
| codigo | código identificador (ex.: INEP); **único entre as instituições ativas** (índice único parcial) |
| tipo | `escola` / `clube` / `projeto` / `outro` / `academia` / `assessoria` / `clinica` / `universidade` / `equipe` / `pessoal` (CHECK; os seis últimos desde a 0005). `pessoal` = espaço de trabalho de uma conta individual/profissional |
| rede | `publica` / `privada` / `outra` |
| endereco, cep, cidade, uf | CEP normalizado `00000-000`; UF validada |
| responsavel, telefone, email_contato | dados administrativos de contato da instituição |
| observacoes | |

Não pode ser excluída enquanto tiver alunos.

### `alunos` (pessoas avaliadas)
O nome da tabela foi mantido por compatibilidade (sincronização, aparelhos offline, CSV); na interface ela aparece como
**pessoas avaliadas**. Toda pessoa pertence a uma instituição/organização (`instituicao_id` continua obrigatório: é o
que isola os dados entre organizações). Fora de escolas, `turma` é exibida como **grupo** e `matricula` como
**código/identificação**; `serie` e `turno` ficam vazios.

instituicao_id (FK, RESTRICT), nome, sexo (`M`/`F`, como nas tabelas de referência — CHECK), data_nascimento,
serie (ano escolar), turma, turno, matricula, possui_deficiencia, deficiencia_descricao, praticas_esportivas (JSON:
lista de `{modalidade, frequencia_semanal, duracao_minutos, tempo_pratica_meses}`), observacoes, ativo (status do
cadastro).

- **Matrícula única por instituição** entre os alunos ativos (índice único parcial).
- Índices: (instituicao_id, nome) para busca; (instituicao_id, serie, turma) para consultas por turma.

### `avaliacoes`
| coluna | observação |
|---|---|
| aluno_id (FK), avaliador_id (FK) | avaliador = usuário que criou a avaliação |
| data_avaliacao, horario, temperatura_c, local, observacoes | contexto (RF40) |
| serie_na_avaliacao, turma_na_avaliacao | cópia do momento — o aluno muda de turma, o histórico não |
| tabela_referencia | **protocolo** da avaliação (`proesp-br-2021`, `adultos-oms`, `registro-livre`…), escolhido na criação e imutável depois |
| itens_selecionados | JSON com os códigos escolhidos para a avaliação; nulo = todos os itens do protocolo (0005) |
| idade_na_avaliacao | anos completos na data da avaliação (calculado pelo servidor; CHECK 0–120) |
| status | `em_andamento` \| `concluida` (todos os itens registrados ou marcados como não realizados) |

`idade_na_avaliacao` e `status` são **derivados**: o servidor os recalcula a cada gravação (e quando o sexo ou o
nascimento do aluno mudam) e ignora valores enviados pelo cliente. Avaliações antigas nunca são sobrescritas por
novas: cada data é um registro próprio. Índices: (aluno_id, data_avaliacao), data_avaliacao, status.

### `resultados`
Uma linha por item de cada avaliação — formato chave-valor, para que **novos testes** entrem pelo catálogo sem alterar
o banco (RNF08). Único por (avaliacao_id, item).

| coluna | observação |
|---|---|
| item | código do catálogo (ex.: `corrida_6min`, `imc`) |
| valor | valor bruto, arredondado à precisão do protocolo |
| nao_realizado, motivo | item não aplicado e por quê |
| origem | `informado` (medido pelo avaliador) \| `calculado` (IMC, RCE e RCQ, a partir das medidas) |
| unidade | unidade do catálogo no momento da gravação (`kg`, `cm`, `m`, `s`, `kg/m²`…) |
| zona_saude | `saudavel` / `risco` / `sem_referencia` — classificação obtida na gravação |
| categoria_desempenho | `fraco` … `excelencia` / `sem_referencia` — classificação obtida na gravação |
| faixa | código da faixa (protocolos com `faixas`, ex.: `sobrepeso`, `risco_precoce`) — classificação obtida na gravação (0005) |
| tabela_referencia | protocolo usado nessa classificação |
| registrado_em, atualizado_em | quando o valor foi registrado e alterado pela última vez |

Restrições (CHECK): um item tem **valor ou** "não realizado", nunca os dois nem nenhum; `origem` só aceita os dois
valores; itens calculados sempre têm valor. Quando uma medida necessária é removida ou marcada como não realizada, a
linha calculada correspondente é apagada.

**Classificação gravada × exibida.** As telas, o PDF e o CSV classificam com a versão **atual** do arquivo do protocolo
da avaliação (ADR-005, ADR-018), para que uma correção de transcrição valha para todo o histórico. As colunas
`zona_saude`, `categoria_desempenho`, `faixa` e `tabela_referencia` guardam o **retrato do momento** da gravação — o critério que estava valendo — para auditoria e
consultas (ADR-015). `python -m app.cli recalcular` refaz esse retrato com a tabela ativa, se a instituição decidir.

### `auditoria`
momento, usuario_id, acao, entidade, entidade_id, detalhes (JSON). Guarda **quais campos** mudaram, nunca os valores
pessoais. Ações: `login`, `login_falha`, `login_bloqueado`, `criar`, `editar`, `excluir`, `eliminar_definitivo`,
`trocar_senha`, `exportar_csv`, `exportar_pdf`, `backup`.

### `mutacoes_sincronizadas`
mutacao_id (PK), usuario_id, recebida_em, resultado (JSON). Garante idempotência: se o aparelho reenviar uma
mutação (ex.: a resposta se perdeu), o servidor devolve o resultado guardado em vez de aplicar de novo.

### `eliminacoes`
Marca de eliminação definitiva (LGPD) ou de registro desfeito por uma restauração: entidade, registro_id, seq. Os
aparelhos recebem essa marca no `pull` e apagam a cópia local.

### `contadores`
Contador global `seq` (incrementado com `UPDATE ... SET valor = valor + 1` na mesma transação da alteração).

## Camada de acesso e transações

- `app/database.py` — engine e sessões; `app/models.py` — tabelas; `app/migracoes.py` — migrações.
- `app/services/registros.py` — **toda gravação** de instituições, alunos e avaliações passa por aqui, tanto pela API
  REST quanto pela sincronização: validação (Pydantic), escopo de acesso, versão otimista, campos derivados e
  auditoria. Consultas usam o SQLAlchemy com parâmetros vinculados (sem SQL montado com texto do usuário).
- **Transações:** cada requisição REST faz um único `commit` ao fim; na sincronização, **cada mutação** é uma transação
  (uma falha desfaz só aquela mutação, sem gravação parcial, e o lote continua).
- **Erros:** validação → 422 com a mensagem do campo; conflito de versão → 409 com o registro atual; violação de
  restrição do banco (última barreira, ex.: corrida entre dois pedidos) → 409 "Nada foi gravado".

## Consultas de histórico

| Necessidade | Onde |
|---|---|
| Todas as avaliações de um aluno | `GET /api/avaliacoes?aluno_id=…`; tela do aluno → Histórico |
| Comparar datas / evolução de cada teste | `GET /api/alunos/{id}/evolucao`; telas Evolução e Comparar |
| Resultados por aluno, turma, série, instituição, item e período | `GET /api/resultados?aluno_id=&turma=&serie=&instituicao_id=&item=&desde=&ate=` |
| Avaliações por turma, série, status e período | `GET /api/avaliacoes?turma=&serie=&status=&desde=&ate=` |
| Resultados gravados de uma avaliação (unidade, origem, classificação do momento) | `GET /api/avaliacoes/{id}/resultados` |
| Planilha | `GET /api/exportacao/avaliacoes.csv?instituicao_id=&turma=&de=&ate=` |

Todas exigem autenticação e respeitam o escopo: um avaliador só obtém dados das instituições a que está vinculado.

## Backup e restauração

Ver [operacao.md](operacao.md#backups-sqlite): backups automáticos diários com verificação de integridade,
`app.cli backup`, `app.cli backups` e `app.cli restaurar <arquivo> --confirmar` (verifica a cópia, guarda o banco
atual, restaura, migra e realinha a sincronização dos aparelhos).

## Banco local do navegador (IndexedDB, via Dexie)

| tabela | chave / índices | conteúdo |
|---|---|---|
| instituicoes, alunos, avaliacoes | `id`; índices `nome`, `instituicao_id`, `aluno_id`, `data_avaliacao` | `{dados, base, pendente}` — `dados` é a versão atual no aparelho; `base` é a última versão recebida do servidor (usada na mesclagem) |
| fila | `++ordem`, `mutacao_id`, `[entidade+id]`, `estado` | mutações a enviar, com tentativas, estado (`pendente`/`erro`/`conflito`) e mensagem |
| conflitos | `chave` (`entidade:id`) | versão local × versão do servidor e campos em conflito |
| meta | `chave` | cursor da sincronização, usuário dono dos dados, cópia da referência mais recente |

Ao **sair**, os dados locais são apagados (depois de sincronizados). Ao entrar com outro usuário no mesmo aparelho,
o app recusa enquanto houver alterações pendentes do usuário anterior. O app calcula idade, IMC, RCE e classificações
localmente (para funcionar offline); o servidor recalcula e grava os mesmos valores ao receber os dados.
