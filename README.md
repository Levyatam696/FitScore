# FitScore

Aplicativo web para registrar, classificar e acompanhar **avaliações físicas** de escolares, adultos, atletas e
clientes — para **uso individual**, **profissional** (personal trainers, assessorias, clínicas) e **institucional**
(escolas, academias, clubes, equipes, universidades, projetos).

Cada avaliação segue um **protocolo**, escolhido na criação (o app sugere pela idade):

| Protocolo | Público | O que classifica | Fonte |
|---|---|---|---|
| **PROESP-Br** | 6 a 17 anos | zonas de saúde e categorias de desempenho (7 testes, IMC, RCE) | Manual PROESP-Br, 5ª ed. (UFRGS, 2021) |
| **Adultos (OMS) e RCE** | 20 anos ou mais | IMC, perímetro da cintura, razão cintura-quadril e razão cintura-estatura, por faixas | OMS (1995; 2008/2011) e Ashwell & Gibson (2016) |
| **Registro livre** | qualquer idade | nada — registra e acompanha a evolução | — |

Os critérios de escolares **não** são aplicados a adultos, e o FitScore **não** classifica testes de aptidão física de
adultos (não adota normas que não pôde verificar): esses resultados são registrados e comparados entre avaliações.
Em todos os casos o app registra as medidas e testes (em etapas, inclusive **sem internet**), calcula os índices,
mantém o histórico, compara avaliações e gera o **relatório individual** (tela, impressão e PDF).

| | |
|---|---|
| Frontend | React 19 + TypeScript, Vite, Tailwind CSS 4, PWA (Workbox), IndexedDB (Dexie), Recharts |
| Backend | Python 3.12+ / FastAPI, SQLAlchemy 2, SQLite (pronto para PostgreSQL), ReportLab (PDF) |
| Testes | pytest (backend), Vitest (frontend), Playwright (ponta a ponta, inclusive offline) |

---

## Funcionalidades

- **Cadastros**: instituições/organizações (escola, academia, clube, equipe, assessoria, clínica, universidade,
  projeto, espaço individual); pessoas avaliadas com identificação, vínculo (em escolas: série, turma, turno e
  matrícula; nas demais: grupo e código), práticas esportivas e deficiência.
- **Protocolos e itens**: ao criar a avaliação escolhe-se o protocolo (fixo depois) e, se quiser, só parte dos itens.
  Além da bateria PROESP-Br há perímetros (quadril, braço, coxa, panturrilha), frequência cardíaca de repouso,
  preensão manual, flexões de braço, prancha e salto vertical — esses itens novos **não** têm procedimento
  padronizado no app: registre conforme o protocolo que você adota e descreva-o nas observações.
- **Avaliação em etapas**: Contexto (data, horário, temperatura, local) → etapas do protocolo (no PROESP-Br, a ordem
  do manual) → Resumo. Cada valor é salvo ao sair do campo; itens podem ser marcados como *não realizados* com motivo.
- **Cálculos e classificações em tempo real**: IMC, RCE, RCQ; zonas de saúde, desempenho ou faixas, conforme o
  protocolo, com os pontos de corte e a fonte exibidos ao lado.
  Ajudantes: melhor de duas tentativas; distância da corrida de 6 min a partir de voltas × perímetro.
- **Histórico e evolução**: avaliações da pessoa (mesmo com protocolos diferentes), gráfico por item com a cor da classificação em cada data e linha do
  ponto de corte, comparação lado a lado entre duas avaliações (melhora/piora conforme o sentido do teste).
- **Relatório individual**: visualização, impressão (A4) e PDF gerado no servidor; inclui a avaliação anterior.
- **Offline de verdade**: tudo é gravado primeiro no aparelho e enviado depois; fila visível, novas tentativas
  automáticas, resolução de conflitos campo a campo, sem duplicação de avaliações.
- **Painel**: indicadores com tendência em relação aos 30 dias anteriores, atividade dos últimos 12 meses, evolução
  entre as duas últimas avaliações de cada pessoa, avaliações em andamento, distribuição de saúde e desempenho —
  tudo calculado a partir dos dados registrados.
- **Interface**: tema escuro com paleta 60/30/10 (preto #050505, superfície #141414, vermelho #E10620), fonte Inter,
  tokens centralizados em `frontend/src/index.css` (ver ADR-020); funciona de celular a desktop.
- **Administração**: usuários e permissões por instituição, auditoria, backups, exportação CSV, situação das tabelas.
- **Área do aluno**: o aluno cria a própria conta em *Criar conta de aluno* (matrícula + data de nascimento do cadastro
  da escola; abaixo de 12 anos, quem cria é o responsável, com consentimento) e consulta somente os próprios
  resultados, a evolução e o relatório em PDF — sem poder alterar nada.
- **Orientações**: por protocolo — ordem de aplicação, material, procedimento e vídeos dos testes do PROESP-Br;
  adaptações (seção 9.2 do manual).

## Requisitos

- Windows, Linux ou macOS
- Python **3.12+**
- Node.js **22+** (o projeto foi desenvolvido com Node 26 portátil em `.tools/node`, que não é versionado)

## Instalação e execução (Windows)

```powershell
# 1. Instala dependências e compila o frontend
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1

# 2. Cria o banco (migrações versionadas) e o primeiro administrador (a senha é pedida no terminal)
cd backend
.\.venv\Scripts\python.exe -m app.cli migrar
.\.venv\Scripts\python.exe -m app.cli criar-admin --email voce@escola.br --nome "Seu Nome"

# 3. (opcional) Carrega dados FICTÍCIOS de demonstração, marcados como [DEMONSTRAÇÃO]
.\.venv\Scripts\python.exe -m app.cli demo
cd ..

# 4. Inicia em http://127.0.0.1:8000
powershell -ExecutionPolicy Bypass -File scripts\iniciar.ps1
```

<details>
<summary>Linux / macOS (passo a passo manual)</summary>

```bash
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt && cd ..
cd frontend && npm ci && npm run build && cd ..
cd backend
.venv/bin/python -m app.cli migrar
.venv/bin/python -m app.cli criar-admin --email voce@escola.br --nome "Seu Nome"
.venv/bin/python -m uvicorn app.main:get_app --factory --host 127.0.0.1 --port 8000
```
</details>

### Contas

| Quem | Como a conta é criada | O que acessa |
|---|---|---|
| Primeiro administrador | `python -m app.cli criar-admin` (terminal) | tudo |
| Uso individual ou profissional (personal, assessoria, academia, clínica…) | pela própria pessoa, em **Uso individual ou profissional** (link na tela de login). Cria a conta de avaliador **e uma organização própria**, isolada das demais; não precisa de aprovação porque não dá acesso a dados de terceiros | somente a própria organização |
| Professores (avaliadores) de uma instituição já cadastrada | pelo próprio professor, em **Sou professor** (link na tela de login); a conta só funciona depois que um administrador **aprova** e escolhe as instituições em *Administração → Usuários*. O administrador também pode criar a conta direto | as instituições vinculadas |
| Outros administradores | pelo administrador, em *Administração → Usuários* | tudo |
| Alunos | pelo próprio aluno, em **Sou aluno** (link na tela de login), com a matrícula e a data de nascimento cadastradas pela escola; com menos de 12 anos, pelo responsável | somente os próprios resultados (leitura) |

### Desenvolvimento com recarga automática

```powershell
# Terminal 1 — API em :8000
cd backend; .\.venv\Scripts\python.exe -m uvicorn app.main:get_app --factory --reload
# Terminal 2 — frontend em :5173 (encaminha /api para :8000)
cd frontend; npm run dev
```

## Testes

```powershell
powershell -ExecutionPolicy Bypass -File scripts\testes.ps1          # tudo
powershell -ExecutionPolicy Bypass -File scripts\testes.ps1 -SemE2E  # sem navegador
```

Detalhes em [docs/testes.md](docs/testes.md).

## Organização das pastas

```
FitScore/
├── backend/                 API FastAPI
│   ├── app/
│   │   ├── domain/          regras puras: cálculos, classificação, carga/validação das tabelas
│   │   ├── services/        casos de uso: cadastros, sincronização, acesso, auditoria, PDF, backup
│   │   ├── routers/         endpoints HTTP
│   │   ├── models.py        tabelas do banco (SQLAlchemy)
│   │   ├── migracoes.py     aplica as migrações (banco novo, antigo ou versionado)
│   │   ├── schemas.py       validação de entrada (Pydantic)
│   │   ├── security.py      senhas (Argon2) e tokens (JWT)
│   │   ├── main.py          montagem da aplicação, cabeçalhos de segurança, SPA
│   │   └── cli.py           migrar, situacao, criar-admin, demo, backup, backups, restaurar, recalcular
│   ├── migrations/          migrações versionadas do banco (Alembic)
│   ├── alembic.ini
│   ├── scripts/             servidor descartável para os testes E2E
│   └── tests/               pytest
├── frontend/                aplicativo React (PWA)
│   ├── src/lib/             núcleo sem interface: cálculos, classificação, banco local, fila e sincronização
│   ├── src/components/      componentes visuais reutilizáveis
│   ├── src/pages/           telas
│   └── e2e/                 testes Playwright
├── reference/               DADOS DE REFERÊNCIA (editáveis sem recompilar)
│   ├── catalogo-testes.json itens, unidades, precisão, procedimentos, ordem de aplicação
│   ├── tabelas/             tabelas de classificação (uma por arquivo/versão)
│   └── casos-teste.json     casos verificados usados pelos testes do backend E do frontend
├── docs/                    documentação técnica (abaixo) e especificação original
├── scripts/                 setup, iniciar, testes (PowerShell)
└── data/                    banco, chave e backups locais (criado em execução; não versionar)
```

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/arquitetura.md](docs/arquitetura.md) | visão geral, componentes, fluxos |
| [docs/banco-de-dados.md](docs/banco-de-dados.md) | como iniciar o banco, migrações, tabelas, relacionamentos, restrições, consultas de histórico, banco local do navegador |
| [docs/calculos-e-classificacoes.md](docs/calculos-e-classificacoes.md) | fórmulas, regras, arredondamento, convenções e inconsistências do manual |
| [docs/atualizar-tabelas.md](docs/atualizar-tabelas.md) | como atualizar/acrescentar tabelas e testes sem recompilar |
| [docs/sincronizacao-offline.md](docs/sincronizacao-offline.md) | funcionamento offline, fila, conflitos, duplicação |
| [docs/seguranca-e-lgpd.md](docs/seguranca-e-lgpd.md) | controle de acesso, dados pessoais, auditoria |
| [docs/operacao.md](docs/operacao.md) | produção, HTTPS, backups, PostgreSQL |
| [docs/testes.md](docs/testes.md) | como rodar e o que cada suíte cobre |
| [docs/decisoes.md](docs/decisoes.md) | registro de decisões técnicas (ADRs) |
| [docs/requisitos.md](docs/requisitos.md) | rastreabilidade RF/RNF → implementação → testes, e pendências |

## Fonte das classificações

**PROESP-Br** — GAYA, A. R.; GAYA, A.; PEDRETTI, A.; MELLO, J. *Projeto Esporte Brasil: Manual de medidas, testes e
avaliações.* 5. ed. Porto Alegre: UFRGS, 2021. ISBN 978-65-86232-70-7.
<https://lume.ufrgs.br/handle/10183/217804> — transcrito em 06/12/2026 (ver `reference/tabelas/proesp-br-2021.json`).

**Adultos** (ver `reference/tabelas/adultos-oms.json`, que traz o trecho de cada fonte):
- IMC — OMS, *Physical status: the use and interpretation of anthropometry* (TRS 854, 1995), conforme o NLiS da OMS:
  <18,5 baixo peso; 18,5–24,9 normal; ≥25 sobrepeso; ≥30 obesidade.
- Perímetro da cintura e razão cintura-quadril — OMS, *Waist circumference and waist-hip ratio: report of a WHO
  expert consultation* (2008, publicado em 2011). **Valores conferidos por fontes secundárias e pelo índice de busca
  do documento; o PDF oficial não pôde ser baixado.** Confira no original antes de uso clínico.
- Razão cintura-estatura — ASHWELL, M.; GIBSON, S. *BMJ Open*, 6(3): e010159, 2016: limite 0,5.

Detalhes em [docs/calculos-e-classificacoes.md](docs/calculos-e-classificacoes.md).

> Os limites de "valor aceito" de cada campo (ex.: estatura 90–220 cm) **não** vêm do PROESP-Br: servem só para barrar
> erros de digitação e podem ser ajustados em `reference/catalogo-testes.json`.

## Dados de demonstração

O comando `demo` cria a instituição **"[DEMONSTRAÇÃO] Escola Fictícia FitScore"** com 8 alunos fictícios e
3 avaliações cada (PROESP-Br), e a organização **"[DEMONSTRAÇÃO] Academia Fictícia FitScore"** com 3 adultos fictícios
e 2 avaliações cada (protocolo de adultos). Os nomes terminam em "Demo Exemplo". Os valores são gerados automaticamente e **não
representam pessoas reais**. Não use o comando em um banco de produção.
