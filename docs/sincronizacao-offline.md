# Funcionamento offline e sincronização (RF38)

## O que funciona sem internet

Depois do **primeiro login com internet** naquele aparelho (para autenticar e baixar os dados), tudo o que é do dia a
dia funciona offline: abrir o app, cadastrar/editar instituições e alunos, criar avaliações, registrar medidas e
testes, ver classificações, histórico, gráficos, comparação e o relatório (com impressão / "Salvar como PDF").

Precisam de conexão: login, PDF gerado pelo servidor, exportação CSV, gestão de usuários, auditoria, backups,
troca de senha e eliminação definitiva (LGPD).

## Peças

| Peça | Onde | Papel |
|---|---|---|
| Service worker | `vite.config.ts` (Workbox) | guarda HTML/JS/CSS/fontes para o app abrir offline; avisa quando há versão nova |
| IndexedDB | `lib/db.ts` | cópia dos registros do usuário + fila + conflitos |
| Repositório | `lib/repo.ts` | toda gravação passa aqui: grava local e enfileira |
| Motor de sincronização | `lib/sync.ts` | envia a fila, recebe alterações, trata conflitos |
| API | `/api/sync/push`, `/api/sync/pull` | aplica mutações e entrega alterações por cursor |

## Gravação local e fila

Cada gravação gera uma **mutação** `{mutacao_id, entidade, operacao, id, dados}` na fila. Os `id` dos registros são
UUIDs gerados no aparelho, então criar offline nunca colide com registros de outros aparelhos.

**Coalescência:** várias edições seguidas no mesmo registro reaproveitam a mesma entrada da fila enquanto ela ainda
não foi enviada — digitar 11 resultados de uma avaliação offline gera **uma** mutação, não onze.

## Envio (`push`)

Disparado: ~1 s após uma alteração, ao voltar a conexão, ao voltar para a aba, a cada 30 s, e no botão
"Sincronizar agora".

- Lotes de até 100 mutações, **uma por registro por rodada**, na ordem em que foram feitas (instituição antes do
  aluno, aluno antes da avaliação).
- Cada mutação leva `versao_base` (a versão do servidor sobre a qual a edição foi feita).
- O servidor processa cada mutação **na sua própria transação**: um erro numa não impede as outras.
- Resultado por mutação: `aplicada`, `duplicada`, `conflito` ou `erro`.

### Sem duplicação

1. **Idempotência:** o servidor guarda cada `mutacao_id` aplicado. Se a resposta se perder e o aparelho reenviar,
   recebe `duplicada` com o mesmo resultado — nada é aplicado duas vezes.
2. **Identidade estável:** a avaliação tem o mesmo `id` em todos os envios; o servidor nunca cria uma segunda
   avaliação a partir de um reenvio. Um envio "novo" (sem versão) para um id que já existe vira conflito, não cópia.
3. **Aviso na interface:** ao criar uma avaliação, o app avisa se o aluno já tem avaliação na mesma data ou uma em
   andamento, e oferece abri-la.

### Falhas

| Situação | Comportamento |
|---|---|
| Sem rede / servidor fora | dados ficam no aparelho; novas tentativas com espera crescente (5 s → 2 min) |
| Sessão expirada (401) | aviso "entre novamente"; a fila é preservada; o login no mesmo aparelho continua o envio |
| Servidor recusa (validação/permissão) | a entrada fica com estado **erro** e a mensagem; o registro não bloqueia os demais. Corrigir o registro substitui o envio recusado; ou "Descartar" volta à versão do servidor |

## Conflitos

Ocorre quando o registro mudou no servidor desde a `versao_base` (outra pessoa ou outro aparelho).

1. **Mesclagem automática em três vias** (`lib/mesclagem.ts`): compara campo a campo *base* (versão de partida),
   *local* e *servidor*. Se cada campo foi alterado só de um lado, junta tudo e reenvia sem perguntar. Em avaliações,
   **cada teste é um campo** — dois professores registrando testes diferentes do mesmo aluno não conflitam.
2. **Conflito real** (o mesmo campo mudou para valores diferentes, ou o registro foi excluído no outro lado): vai para
   *Sincronização → Conflitos*, com os valores lado a lado. O usuário escolhe "Manter a minha" (reenvia forçando) ou
   "Manter a do servidor" (descarta a local). Até decidir, só esse registro fica parado.

## Recebimento (`pull`)

`GET /api/sync/pull?desde=<cursor>&limite=500` devolve instituições, alunos e avaliações alterados depois do cursor
(número global `seq`), já filtrados pelo **escopo do usuário**, mais `eliminacoes`, `escopo_instituicoes`, o novo
`cursor` e `mais` (paginação).

- Registros com edição local ainda não enviada **não** são sobrescritos (a decisão acontece no push).
- Exclusões chegam como registros com `excluido_em` e são removidas do aparelho.
- Eliminações definitivas (LGPD) apagam a cópia local e a fila daquele registro.
- Se o usuário perde acesso a uma instituição, as cópias locais dela (e de seus alunos/avaliações) são removidas.

## Indicação visual

- Selo no topo: **Sincronizado**, **N a enviar**, **Offline · N a enviar**, **Sincronizando…**, **N com erro**,
  **N conflitos**, **Entre para sincronizar**.
- Registros não enviados exibem um ícone de nuvem cortada nas listas e "Salvo no aparelho" na avaliação.
- Tela *Sincronização*: contadores, fila, erros (com descartar) e conflitos (com escolha).
- Aviso imediato: quando o servidor recusa uma alteração ou surge um conflito, aparece uma notificação com o registro
  e o motivo e o botão **Resolver** (leva à tela *Sincronização*). Regras de unicidade do banco (matrícula por
  instituição, código da instituição) também são conferidas no formulário com os dados do aparelho; o servidor
  continua sendo a garantia final, pois outro aparelho pode ter gravado o mesmo valor enquanto este estava offline.
- Sair com alterações pendentes pede confirmação explícita, pois sair apaga os dados locais.

## Armazenamento local seguro

- Os dados ficam no IndexedDB do navegador, isolados por origem (domínio) e pelo perfil do sistema operacional.
- O app pede armazenamento **persistente** (`navigator.storage.persist`) para o navegador não apagar dados sob falta
  de espaço.
- Ao **sair**, os dados do aparelho são apagados (após sincronizar). Ao entrar com outro usuário, o app recusa se
  houver alterações pendentes do anterior.
- **Limitação conhecida:** o IndexedDB não é criptografado pelo app. A proteção depende do bloqueio do aparelho
  e de sair da conta em aparelhos compartilhados. Ver [seguranca-e-lgpd.md](seguranca-e-lgpd.md).

## Testes

- `frontend/src/lib/sync.test.ts`: fila, coalescência, idempotência, ordem, erros isolados, mesclagem automática,
  conflitos e resolução, exclusões, eliminações, perda de escopo, sessão expirada — contra um servidor simulado.
- `backend/tests/test_sincronizacao.py`: lote criado offline, reenvio sem duplicar, conflito de versão, isolamento de
  erros, cursor e paginação, exclusões, escopo do avaliador.
- `frontend/e2e/fluxo.spec.ts`: no navegador real, corta a rede, registra um resultado, confere "Offline · 1 a
  enviar", religa a rede e confirma que o valor chegou ao servidor.
