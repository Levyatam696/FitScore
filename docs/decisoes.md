# Registro de decisões técnicas (ADRs)

Formato: contexto → decisão → consequências. Datas: dezembro de 2026.

---

## ADR-001 — Reconstruir o projeto do zero

**Contexto.** O protótipo anterior (pastas `app/`, `src/`, `test/` na raiz) tinha classificações inventadas, testes
diferentes dos do PROESP-Br e não tinha funcionamento offline nem controle de acesso.
**Decisão.** Descartar o código anterior e reconstruir. As especificações (PDFs) foram preservadas em
`docs/especificacao/`.
**Consequências.** Nenhum dado ou código legado a migrar; arquitetura pensada para os requisitos desde o início.

## ADR-002 — PWA local-first + API Python

**Contexto.** RF38 exige registrar sem internet (quadras sem sinal) e sincronizar depois, sem duplicar; RNF11 pede
computador e celular.
**Decisão.** Aplicativo web instalável (PWA, React + TypeScript) que grava tudo primeiro no IndexedDB e sincroniza com
uma API FastAPI. Sem app nativo.
**Alternativas.** App nativo (custo de duas plataformas e lojas); web só online (não atende RF38);
CouchDB/PouchDB ou Firebase (dependência de serviço externo e menor controle sobre LGPD e validação).
**Consequências.** Um único código para todos os aparelhos; o cálculo precisa existir no navegador e no servidor
(ADR-004).

## ADR-003 — Tabelas e catálogo em JSON, fora do código

**Contexto.** RNF08–10: incluir testes e tabelas e atualizá-las sem reconstruir; regra "não inventar valores".
**Decisão.** `reference/catalogo-testes.json` e `reference/tabelas/<id>.json`, validados rigidamente ao carregar,
recarregados a quente pelo servidor e distribuídos aos navegadores com ETag. Fórmulas (IMC, RCE) ficam no código.
**Consequências.** Atualizar números é editar um arquivo; um erro de edição é recusado em vez de gerar classificações
erradas. Fórmulas novas exigem código (decisão de segurança: JSON não executa lógica).

## ADR-004 — Duas implementações do cálculo, um gabarito

**Contexto.** RNF03 (tempo real, inclusive offline) e necessidade de o servidor gerar PDF/CSV e validar.
**Decisão.** Implementar o domínio em Python e em TypeScript, ambos testados contra `reference/casos-teste.json`.
**Consequências.** Divergência entre as duas é detectada pelos testes. Mudança de regra exige alterar as duas.

## ADR-005 — Classificação derivada, nunca armazenada

**Contexto.** Correções de transcrição ou nova versão da tabela não devem deixar classificações antigas erradas e
inconsistentes com os valores.
**Decisão.** Guardar só valores brutos; classificar ao exibir, com a tabela ativa. Cada avaliação registra
`tabela_referencia` (a tabela ativa na criação) para rastreabilidade.
**Consequências.** Trocar a tabela reclassifica o histórico. Se no futuro for preciso "congelar" a classificação de
avaliações antigas, basta classificar usando `tabela_referencia` (o servidor já mantém várias tabelas em `tabelas/`).
*Complementado pelo ADR-015:* a exibição continua derivada, mas o banco passou a guardar também o retrato da
classificação no momento da gravação.

## ADR-006 — Extração automática do PDF oficial e convenções documentadas

**Contexto.** O site do PROESP-Br estava fora do ar; as tabelas só existiam no PDF do manual (LUME/UFRGS).
**Decisão.** Extrair da camada de texto do PDF (sem OCR nem digitação), verificar a consistência e registrar cada
anomalia em `notas_de_transcricao`. Onde o manual é omisso/inconsistente: igualdade no corte = saudável; RCE com 2
casas; fronteira sobreposta → categoria superior; "≤" do salto horizontal lido como "≥".
**Consequências.** Rastreabilidade completa; decisões visíveis na tela *Tabelas de referência*. Recomenda-se
validação por um especialista do PROESP-Br.

## ADR-007 — SQLite por padrão, `create_all` sem migrações *(substituído pelo ADR-014 quanto às migrações)*

**Contexto.** Instalação simples numa escola, sem administrador de banco.
**Decisão.** SQLite (WAL) com backups automáticos; modelo compatível com PostgreSQL via `FITSCORE_DATABASE_URL`.
Tabelas criadas com `create_all` na inicialização.
**Consequências.** Zero configuração. `create_all` não altera tabelas existentes: **antes da primeira mudança de
estrutura em produção, adotar Alembic** (pendência registrada).

## ADR-008 — Dados locais não criptografados pelo app

**Contexto.** Criptografar o IndexedDB exigiria uma chave; guardá-la no mesmo navegador não protege, e pedi-la a cada
abertura atrapalha o uso na quadra. A Web Crypto não oferece armazenamento seguro de chave sem senha.
**Decisão.** Não criptografar no app; mitigar com: apagar dados ao sair, recusar troca de usuário com pendências,
escopo mínimo por instituição, armazenamento isolado por origem, orientação de uso em aparelhos com bloqueio.
**Consequências.** Risco residual em aparelho perdido e desbloqueado. Evolução possível: chave derivada de um PIN
(PBKDF2/Argon2 em WebAssembly) para cifrar os registros locais.

## ADR-009 — Sincronização por mutações idempotentes, versão otimista e mesclagem em três vias

**Contexto.** Vários professores podem registrar testes do mesmo aluno em aparelhos diferentes, offline.
**Decisão.** Fila de mutações com UUID (idempotência), `versao_base` (concorrência otimista), cursor global `seq`
(recebimento incremental), mesclagem automática campo a campo (cada teste é um campo) e conflito explícito só quando
o mesmo campo muda dos dois lados. IDs gerados no aparelho.
**Consequências.** Sem duplicação; conflitos raros e compreensíveis; uma mutação por registro por rodada preserva a
ordem.

## ADR-010 — Autenticação por token no `localStorage`, sem cookies

**Contexto.** O app precisa saber offline quem é o usuário e enviar o token quando a rede voltar.
**Decisão.** JWT curto (12 h) com `token_versao` para revogação, enviado no cabeçalho `Authorization`; CSP restritiva
sem scripts externos para reduzir o risco de XSS.
**Consequências.** Sem CSRF (não há cookies de sessão). Um XSS poderia ler o token — mitigado pela CSP e pela ausência
de HTML vindo de usuários.

## ADR-011 — PDF no servidor + impressão do navegador

**Contexto.** RF33/34 (imprimir e exportar PDF) também no modo offline.
**Decisão.** PDF oficial gerado no servidor (ReportLab, layout controlado e idêntico em qualquer aparelho) e versão
de tela com CSS de impressão A4 que funciona offline ("Salvar como PDF" do navegador).
**Consequências.** Dois layouts para manter; ambos testados (conteúdo do PDF no pytest; impressão no Playwright).

## ADR-012 — Integração com planilhas (UC08) substituída por servidor próprio + CSV

**Contexto.** Os casos de uso citam sincronização com planilha online (Google Sheets).
**Decisão.** A sincronização é feita com o servidor do FitScore (controle de acesso, validação, auditoria, LGPD);
a exportação para planilha é feita por CSV (`;`, UTF-8 com BOM, abre no Excel/Sheets).
**Consequências.** Integração direta com Google Sheets fica pendente; exigiria credenciais e autorização da
instituição para enviar dados pessoais a um serviço externo.

## ADR-013 — Ferramentas locais em `.tools/`

**Contexto.** O ambiente de desenvolvimento não tinha Node.js; não modificar o sistema do usuário.
**Decisão.** Node portátil (checksum verificado) e navegadores do Playwright dentro de `.tools/` (ignorado pelo git).
**Consequências.** Nada instalado fora da pasta do projeto. Em outra máquina, basta ter Node 22+ no PATH.

## ADR-014 — Migrações versionadas com Alembic, mantendo SQLite/PostgreSQL

**Contexto.** O pedido de aperfeiçoamento do banco exigia migrações versionadas e novos campos e restrições; o
`create_all` (ADR-007) não altera tabelas existentes. O projeto já usava SQLAlchemy 2 com SQLite e modelo compatível
com PostgreSQL.
**Decisão.** Manter a tecnologia (trocar de banco não traria ganho para uma escola com um servidor) e adotar o Alembic,
ferramenta de migração do próprio SQLAlchemy. A revisão 0001 reproduz o esquema antigo (autogeração), de modo que
bancos criados por `create_all` são marcados como 0001 e migrados sem perda. Migrações rodam ao iniciar o servidor
(com cópia de segurança antes) e por `app.cli migrar`. No SQLite, modo *batch* em transação única com verificação de
chaves estrangeiras ao final.
**Alternativas.** Scripts SQL manuais (sem histórico confiável nem reversão); migrar para PostgreSQL obrigatório
(exigiria servidor de banco em cada escola).
**Consequências.** Toda mudança de estrutura passa a ser uma revisão revisável e reversível; um teste garante que
modelo e migrações não divergem.

## ADR-015 — Derivados gravados: idade, status, IMC/RCE e classificação do momento

**Contexto.** O pedido exigia armazenar IMC, RCE, a idade na data, o status da avaliação, as unidades e os critérios de
classificação usados. O ADR-005 evitava gravar classificações para que correções de tabela valessem para todo o
histórico.
**Decisão.** Gravar os derivados **calculados pelo servidor** (nunca aceitos do cliente), sem mudar a regra de exibição:
`avaliacoes.idade_na_avaliacao` e `status`; IMC e RCE como linhas `origem = 'calculado'` em `resultados`; em cada
resultado, `unidade`, `zona_saude`, `categoria_desempenho` e `tabela_referencia` do momento da gravação. As telas,
o PDF e o CSV continuam classificando com a tabela ativa. O contrato de sincronização não muda: o navegador continua
enviando apenas valores medidos.
**Consequências.** O banco é consultável diretamente (por exemplo, "alunos em zona de risco de RCE em 2025") e guarda
o critério que valia em cada registro. Os derivados são recalculados a cada gravação e quando sexo ou nascimento do
aluno mudam (sem mudar a versão da avaliação). `app.cli recalcular` refaz todos com a tabela ativa.

## ADR-016 — Contas de aluno: somente leitura, vínculo por matrícula + nascimento, responsável abaixo de 12 anos

**Contexto.** Pedido: alunos também devem conseguir criar conta. Decidido com o usuário (06/12/2026): o aluno só
**consulta** os próprios dados; o vínculo é feito pela **matrícula e data de nascimento** já cadastradas pela escola; para
alunos com **menos de 12 anos**, quem cria a conta é o pai, mãe ou responsável, declarando o consentimento (LGPD art. 14).
**Decisão.** Novo papel `aluno` em `usuarios`, ligado a exatamente um aluno (migração 0003). As rotas da equipe
continuam usando `deps.usuario_atual`, que passou a recusar contas de aluno — assim nenhuma rota existente, nem as
futuras, fica acessível por engano. A área do aluno é separada (`/api/meus-dados`), só de leitura, e obtém o aluno da
própria conta. Contas de aluno não usam a sincronização offline: leem do servidor (nada de dados no aparelho).
**Consequências.** Matrícula e nascimento podem ser conhecidos por colegas: mitigado com mensagem única para dados que não
conferem, limite de tentativas por origem, uma conta por aluno (quem chegar depois vê que a conta já existe e procura a
escola) e gestão das contas pelo administrador (desativar, redefinir senha). Para uma garantia mais forte, a alternativa
avaliada era um código de convite gerado pelo professor.

## ADR-017 — Professor pode pedir a própria conta; o acesso depende da aprovação do administrador

**Contexto.** Pedido: professores também devem conseguir criar conta, não só os alunos. Uma conta de professor dá acesso a
todos os alunos das instituições vinculadas, e o sistema não tem como verificar sozinho que alguém é professor da escola.
**Decisão.** Tela *Sou professor*: o professor informa nome, e-mail, senha e escola/função. A conta nasce **inativa, sem
instituições** (`aguardando_aprovacao`, migração 0004) e o pedido não pode escolher papel nem instituições. O administrador
vê um contador no menu *Usuários*, analisa e **aprova** (marcando as instituições) ou **recusa** (o pedido é apagado).
Administradores continuam sem cadastro próprio: o primeiro é criado pelo terminal e os demais por um administrador.
**Consequências.** Professores não dependem de alguém digitar a conta por eles, e nenhum dado de aluno fica acessível sem a
decisão da escola. A verificação da identidade é humana (feita pelo administrador antes de aprovar).

## ADR-018 — Vários protocolos de avaliação, cada avaliação presa ao seu

**Contexto.** O FitScore passou a atender o público geral (adultos, atletas, academias, clínicas). Os critérios do
PROESP-Br valem só para 6–17 anos e não podem ser aplicados a adultos; também não se podem inventar classificações.
**Decisão.** Cada arquivo de `reference/tabelas/` é um **protocolo** com a lista de itens, a ordem de aplicação, os
critérios (saúde, desempenho ou o novo tipo `faixas`) e as fontes por item. O catálogo continua global. A avaliação
grava o protocolo na criação (`tabela_referencia`, sugerido pela idade, escolhível) e ele não muda depois; a avaliação
pode usar só parte dos itens (`itens_selecionados`, migração 0005). Protocolos incluídos: PROESP-Br (inalterado),
Adultos (OMS + RCE, só índices antropométricos) e Registro livre (sem classificação). Avaliações antigas permanecem no
PROESP-Br. Um protocolo inválido invalida o conjunto (mantém-se o último válido), como já acontecia com a tabela única.
**Consequências.** Nada mudou para as escolas; adultos recebem só classificações com fonte verificável e os demais
testes ficam registrados sem classificação. Histórico, gráficos e comparação trabalham com a união dos itens.

## ADR-019 — Conta individual/profissional com organização própria, sem aprovação

**Contexto.** Personal trainers, assessorias, clínicas e pessoas que se avaliam sozinhas não pertencem a uma escola com
administrador para aprovar o acesso (ADR-017).
**Decisão.** `POST /api/auth/cadastro-profissional` cria um **avaliador ativo** e, na mesma transação, uma organização
nova (tipo `pessoal` por padrão) vinculada só a ele. Não há aprovação porque a conta não alcança dados de terceiros.
Entrar na equipe de uma instituição já existente continua exigindo a aprovação (ADR-017). A pessoa avaliada continua
pertencendo a uma organização (`alunos.instituicao_id` obrigatório), o que mantém o isolamento sem mudar o modelo de
acesso nem a sincronização.
**Consequências.** Cada profissional tem um espaço isolado. Não existe papel de "gestor da organização": convidar
colegas para a mesma organização ainda depende do administrador do servidor. Limite de 5 cadastros por origem/hora.

## ADR-020 — Identidade visual escura com paleta 60/30/10 e tokens centralizados

**Contexto.** A interface misturava cores do Tailwind (slate, emerald, amber, rose…) escritas direto nas telas, o que
deixava a aparência inconsistente e difícil de mudar.
**Decisão.** Paleta fixa em três papéis: **60% preto #050505** (fundo), **30% superfície #141414** (cartões, painéis,
modais, formulários, tabelas) e **10% vermelho #E10620** (ação principal, estado ativo, destaque, série selecionada nos
gráficos). Todos os valores ficam em variáveis CSS no `@theme` de `frontend/src/index.css` (fundo, superfícies,
bordas, texto, vermelho e seus estados de hover/ativo, cores de estado e a escala de desempenho, raios, sombras,
curva de animação); as telas usam só esses tokens. Status (saudável/risco/aviso/informação) mantêm cores próprias
porque carregam significado e não podem competir com o vermelho da marca. Fonte única: Inter (variável, empacotada
localmente — funciona offline). O relatório impresso reaplica um conjunto claro dos mesmos tokens em `.folha`, para
sair em papel branco. Os gráficos (Recharts) recebem as cores em constantes de `components/graficos.tsx`, porque
atributos SVG não leem variáveis CSS de forma confiável.
**Consequências.** Mudar a identidade é editar um arquivo. O redesenho foi só visual: nenhum cálculo, regra de
permissão, rota da API ou tabela do banco mudou; o painel mostra apenas números calculados a partir dos dados reais.
Cores novas devem entrar como token, não como classe solta numa tela.
