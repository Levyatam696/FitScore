# Rastreabilidade dos requisitos

Legenda: ✅ atendido · ⚠️ atendido com ressalva · ⏳ pendente.
Testes: **B** = pytest (backend), **U** = Vitest (frontend), **E** = Playwright (ponta a ponta).

## Requisitos funcionais

| RF | Requisito | Onde | Testes | |
|---|---|---|---|---|
| 01 | Avaliado: nome, sexo, nascimento | Aluno → formulário | B `test_api_cadastros`, E | ✅ |
| 02 | Dados institucionais | instituição, série, turma, turno, matrícula; série/turma copiadas na avaliação | B, E | ✅ |
| 03 | Prática esportiva (modalidade, frequência, duração) | lista repetível + tempo de prática | B `test_cadastrar_aluno_completo`, E | ✅ |
| 04 | Deficiência | sim/não + descrição; orientações da seção 9.2 | B | ✅ |
| 05–08 | Massa, estatura, envergadura, cintura | Avaliação → Dia 1 | B, U, E | ✅ |
| 09–15 | Sentar e alcançar, abdominais, 6 min, 20 m, salto, medicine ball, quadrado | Dias 1–4; ajudante de tentativas e de voltas | B, U, E | ✅ |
| 16 | RCE automática | `calcular_rce` / `calcularRce` | B, U, E | ✅ |
| — | IMC automático | `calcular_imc` / `calcularImc` | B, U, E | ✅ |
| 17 | Saúde: zona saudável/risco | `classificar_saude` | B, U | ✅ |
| 18 | Desempenho: fraco → excelência | `classificar_desempenho` | B, U | ✅ |
| 19 | Idade e sexo | idade na **data da avaliação** | B `test_idade_considerada_e_a_da_data_da_avaliacao` | ✅ |
| 20 | Regras por teste, inclusive invertidas | `sentido` maior/menor é melhor; risco acima/abaixo | B `test_regra_invertida_menor_tempo_e_melhor` | ✅ |
| 21 | Tabelas por idade e sexo | `reference/tabelas/proesp-br-2021.json` | B `test_toda_categoria_e_alcancavel` | ✅ |
| 22–23 | Comparar com faixas e determinar categoria | domínio; cortes exibidos ao lado do resultado | B, U (gabarito) | ✅ |
| 24–25 | Várias avaliações; histórico | Aluno → Histórico; `GET /api/resultados` por aluno, turma, instituição, item e período | B `test_historico_e_comparacao_ao_longo_do_tempo`, `test_consulta_de_resultados_por_turma_item_periodo_e_escopo`, E | ✅ |
| 26 | Ver avaliações anteriores | Histórico, Avaliações, relatório com coluna "Anterior" | B, E | ✅ |
| 27 | Comparar ao longo do tempo | Aluno → Evolução (gráfico) e Comparar (lado a lado) | B `/evolucao`, E | ✅ |
| 28–31 | Relatório com dados, resultados e classificações | tela + PDF | B `test_relatorio_pdf`, E | ✅ |
| 32 | Visualizar relatório | `/avaliacoes/:id/relatorio` | E | ✅ |
| 33 | Imprimir | botão Imprimir, CSS A4 | E (mídia de impressão) | ✅ |
| 34 | Exportar PDF | servidor (ReportLab); offline: "Salvar como PDF" | B, E | ✅ |
| 35 | Cadastrar instituições | Instituições | B, E | ✅ |
| 36 | Cadastrar alunos | Alunos | B, E | ✅ |
| 37 | Avaliação em etapas | etapas Contexto / Dia 1–4 / Resumo; "em andamento" no painel | B `test_avaliacao_em_etapas_com_contexto`, E | ✅ |
| 38 | Offline + sincronização | IndexedDB, fila, conflitos, sem duplicação | B `test_sincronizacao`, U `sync.test`, E (rede desligada) | ✅ |
| 39 | Ordem de aplicação | etapas por dia (manual 9.1) + tela Orientações | E | ✅ |
| 40 | Data e contexto (horário, temperatura) | etapa Contexto (+ local, observações) | B, E | ✅ |

## Requisitos não funcionais

| RNF | Requisito | Como | |
|---|---|---|---|
| 01–02 | Interface clara; resultados compreensíveis | rótulos em português, chips com texto + cor + escala, cortes visíveis, notas "como ler" | ✅ |
| 03 | Tempo real | classificação no navegador a cada digitação | ✅ |
| 04, 07 | Desempenho com muitas avaliações; crescimento | índices, sincronização incremental e paginada, escopo por instituição, PostgreSQL opcional | ⚠️ sem teste de carga |
| 05–06 | Exatidão e regras corretas | aritmética decimal, gabarito compartilhado, verificação exaustiva por idade/sexo | ✅ |
| 08 | Novos testes e tabelas | catálogo/tabelas em JSON, resultados chave-valor | ✅ |
| 09 | Atualizar tabelas sem reconstruir | recarga a quente + distribuição aos navegadores | ✅ (testado: B `test_provedor_recarrega...`) |
| 10 | Ajustar regras | `regra_igualdade`, `validacao`, `casas_decimais`, `sentido` | ✅ |
| 11 | Computador e celular | layout responsivo, navegação inferior no celular, PWA instalável | ✅ (E em Pixel 7) |
| 12 | Armazenamento seguro | Argon2, JWT revogável, escopo, CSP, backups; dados locais apagados ao sair | ⚠️ IndexedDB não criptografado (ADR-008) |
| 13 | Integridade | chaves estrangeiras, restrições CHECK e de unicidade (código da instituição, matrícula), migrações versionadas (Alembic) e reversíveis, transação por operação, versão otimista, idempotência, validação dupla, auditoria, backups com `integrity_check` e restauração verificada | ✅ (B `test_banco`) |
| 14 | Deficiência | campo próprio, tratado como dado sensível | ✅ |

## Pendências e limitações

| Item | Situação |
|---|---|
| Integração direta com Google Sheets (caso de uso UC08) | substituída por servidor próprio + CSV (ADR-012) |
| Criptografia dos dados locais do navegador | não implementada (ADR-008) |
| PostgreSQL | suportado pelo modelo e pelas migrações, não testado (os testes usam SQLite) |
| Restauração em PostgreSQL | pelas ferramentas do próprio PostgreSQL (`pg_dump`/`pg_restore`); o comando `restaurar` é só para SQLite |
| Validação das tabelas por especialista | recomendada (extração automática + 41 notas de transcrição) |
| Teste de carga | não realizado |
| Vídeos | links para o YouTube (abrem fora do app, exigem internet); não incorporados para manter a CSP sem terceiros |
| Recuperação de senha por e-mail | não implementada; o administrador redefine a senha |
| Quadro do Trello com as especificações | não foi consultado (sem integração); usadas a especificação enviada e os PDFs de `docs/especificacao/` |
