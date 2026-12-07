# Segurança e proteção de dados (LGPD)

O FitScore trata **dados pessoais de crianças e adolescentes**, incluindo um dado sensível (deficiência). A LGPD
(Lei 13.709/2018, art. 14) exige que esse tratamento seja feito no **melhor interesse** do titular. As medidas abaixo
são técnicas; as **obrigações da instituição** (base legal, informação aos responsáveis, encarregado) estão no fim.

## Controle de acesso

| Medida | Implementação |
|---|---|
| Autenticação | e-mail + senha; sessão por token JWT (HS256) com validade de 12 h (`FITSCORE_TOKEN_HORAS`) |
| Senhas | Argon2id (`argon2-cffi`); mínimo de 10 caracteres com letras e números; nunca registradas em log |
| Tentativa e erro | após 5 erros a conta fica bloqueada por 15 min; mensagem igual para "usuário não existe" e "senha errada"; tempo de resposta equivalente |
| Revogação | trocar a senha, redefinir pelo administrador ou desativar a conta incrementa `token_versao` e **invalida todas as sessões** |
| Papéis | **administrador** (tudo, inclusive usuários, auditoria, backups, eliminação definitiva — é o administrador **do servidor**, não de uma organização); **avaliador** (só as instituições/organizações vinculadas a ele); **aluno** (somente leitura dos próprios dados) |
| Contas individuais/profissionais | criadas em *Uso individual ou profissional*: a conta nasce como **avaliador vinculado só a uma organização nova, criada junto** (tipo `pessoal`, `academia`, `assessoria`…). Não há aprovação porque a conta não ganha acesso a dados de ninguém. Organizações diferentes nunca se enxergam: o escopo é o mesmo de qualquer avaliador (`services/acesso.py`), testado com dois profissionais na API e no navegador. Até 5 cadastros por origem a cada hora. A auditoria registra `criar_conta_profissional` só com o id da organização |
| Contas de aluno | criadas na tela *Criar conta de aluno*: o vínculo exige **matrícula + data de nascimento** já cadastradas pela escola; uma conta por aluno; o nome vem do cadastro da escola. Todas as rotas da equipe passam por `deps.usuario_atual`, que recusa contas de aluno (403); a área do aluno (`/api/meus-dados`) pega o aluno da própria conta, nunca de um id enviado. Teste automático confere **todas** as rotas da API com uma conta de aluno |
| Contas de professor | o professor pode pedir a conta em *Sou professor*; ela nasce **inativa e sem instituições** (o pedido não escolhe papel nem instituições) e só funciona depois que um administrador aprova e marca as instituições. Antes disso o login responde "aguardando aprovação" — só para quem acerta a senha. Recusar apaga o pedido. Até 5 pedidos por origem a cada hora. Administradores nunca se cadastram sozinhos: o primeiro é criado pelo terminal |
| Tentativas de vínculo | dados que não conferem recebem sempre a mesma mensagem (não revela se a matrícula existe); após 10 tentativas sem sucesso, a origem espera 15 min (contador em memória, por IP) |
| Escopo | toda consulta e toda mutação passa por `services/acesso.py`; a sincronização entrega ao aparelho somente dados das instituições permitidas |

## Validação de dados

- Entrada validada no servidor com Pydantic: campos desconhecidos recusados, textos normalizados, tamanhos máximos,
  UF válida, datas não futuras, nomes só com letras, horário `HH:MM`, temperatura plausível.
- Resultados conferidos contra o catálogo (item existente, faixa plausível, precisão do protocolo).
- Consultas via SQLAlchemy com parâmetros (sem SQL montado por texto); teste específico de injeção na busca. Na
  busca de alunos, `%` e `_` digitados são tratados como texto, não como curingas do `LIKE`.
- **Exportação CSV:** textos digitados (nomes, instituição, série, turma, horário) que começam com `=`, `+`, `-`, `@`,
  tabulação ou quebra de linha recebem um apóstrofo inicial, para que o Excel/LibreOffice não os execute como fórmula
  (injeção de fórmula). Os números não são alterados.
- Controle de versão impede que uma edição antiga sobrescreva uma nova sem decisão explícita.

## Aplicação web

- Cabeçalhos: `Content-Security-Policy` restritiva (só recursos do próprio domínio, sem scripts externos),
  `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`,
  `Strict-Transport-Security` em produção; respostas da API com `Cache-Control: no-store`.
- Sem recursos de terceiros (fontes e ícones empacotados no app) — nenhum dado de navegação vai a outros serviços.
- Documentação interativa da API desligada em produção. CORS só em desenvolvimento.

## Minimização e registros

- Cadastro pede só o necessário às tabelas (sexo e data de nascimento) e à gestão escolar; CPF, endereço,
  contatos e fotos **não** são coletados. Deficiência é opcional, com aviso de dado sensível.
- **Auditoria** guarda quem fez o quê e quando, e quais *campos* mudaram — **nunca os valores** (nomes, datas,
  resultados). Testado em `test_seguranca.py`.
- Logs da aplicação não incluem dados de alunos.

## Direitos do titular

| Pedido | Como atender |
|---|---|
| Acesso / portabilidade | relatório individual (PDF) e exportação CSV; o próprio aluno (ou responsável) pode criar uma conta de aluno e consultar/baixar os resultados |
| Crianças (menos de 12 anos) | a conta de aluno só é criada pelo pai, mãe ou responsável, que informa o nome e declara o consentimento (LGPD art. 14); o nome e a data ficam na conta e a auditoria registra apenas que houve consentimento |
| Correção | editar o cadastro ou a avaliação (fica na auditoria) |
| Eliminação | **Aluno → Cadastro → Eliminar definitivamente** (administrador, com internet): apaga aluno, avaliações, resultados e a conta de aluno (se houver) do servidor e propaga a eliminação aos aparelhos; a auditoria registra apenas o identificador técnico e a quantidade de avaliações |

"Excluir" (sem "definitivamente") é uma exclusão lógica para uso do dia a dia (desfazer erros de cadastro) e
mantém o registro técnico no servidor.

## Dados no aparelho (offline)

- Ficam no IndexedDB do navegador, acessível apenas pela origem do FitScore.
- Apagados ao sair da conta. Troca de usuário no mesmo aparelho é recusada se houver dados pendentes do anterior.
- **Não são criptografados pelo aplicativo** (limitação conhecida — ver ADR-008). Recomendações: usar aparelhos da
  instituição com bloqueio de tela, contas de usuário separadas no sistema operacional e sempre sair ao terminar em
  aparelhos compartilhados.

## Backups

Cópia diária automática do SQLite com verificação de integridade e retenção de 14 cópias (configurável), além de
cópia sob demanda em *Administração → Sistema*. **Os backups contêm todos os dados pessoais**: guarde-os em local
com acesso restrito e, se copiados para fora do servidor, criptografados. Ver [operacao.md](operacao.md).

## Público geral (adultos, atletas, clientes)

- Os mesmos controles valem para qualquer pessoa avaliada; o relatório e o PDF trazem o aviso de dados pessoais
  (com o texto específico de criança/adolescente só abaixo de 18 anos).
- Quem usa uma conta individual/profissional é o **controlador** dos dados das pessoas que cadastra: a tela de
  cadastro avisa que é preciso registrar só o necessário e obter o consentimento (dos responsáveis, para menores).
- Medidas antropométricas e deficiência são dados de saúde (dados sensíveis, LGPD art. 11): os campos são opcionais
  e o avaliador pode desmarcar itens que não pretende coletar (`itens_selecionados`).
- As classificações de adultos são de **triagem**, não diagnóstico — o texto aparece no app, no relatório e no PDF.

## Responsabilidades da instituição (fora do software)

- Definir a **base legal** e o consentimento/ciência dos responsáveis, conforme a política da rede de ensino.
- Indicar o **encarregado** (DPO) e o canal para pedidos dos titulares.
- Definir o **prazo de retenção** das avaliações e eliminar o que não for mais necessário.
- Rodar o sistema com **HTTPS** e manter servidor e dependências atualizados.
- Controlar quem recebe contas e revisar periodicamente os vínculos dos avaliadores. Antes de aprovar um professor
  que se cadastrou sozinho, confirmar com a escola que a pessoa é mesmo quem diz ser (o sistema não tem como verificar).
- Contas de aluno: como o vínculo usa matrícula e data de nascimento, orientar alunos e famílias a criarem a conta
  logo e avisar a escola se a conta já existir sem que tenham criado (o administrador pode desativá-la ou redefinir a
  senha em *Administração → Usuários*). Se o servidor ficar atrás de um proxy, o limite de tentativas vê o IP do
  proxy; configure o proxy para limitar a rota `/api/auth/cadastro-aluno` também.
