import { expect, test, type Page } from '@playwright/test'

const EMAIL = 'e2e-admin@fitscore.example.com'
const SENHA = 'SenhaE2E12345'

async function entrar(page: Page) {
  await page.goto('/')
  await expect(page).toHaveURL(/\/entrar$/)
  await page.getByLabel('E-mail').fill(EMAIL)
  await page.getByLabel('Senha').fill(SENHA)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: /Olá, Admin/ })).toBeVisible()
}

const indicador = (page: Page) => page.getByRole('banner').getByRole('link', { name: /Sincroniz|Offline|a enviar|com erro|conflito/ })

async function api<T>(page: Page, caminho: string): Promise<T> {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('fitscore.sessao') ?? '{}').token as string)
  const r = await page.request.get(caminho, { headers: { Authorization: `Bearer ${token}` } })
  expect(r.ok()).toBeTruthy()
  return r.json() as Promise<T>
}

test.describe.configure({ mode: 'serial' })

test('fluxo completo: instituição, aluno, avaliação em etapas, offline e relatório', async ({ page, context }) => {
  await entrar(page)

  // Instituição a partir do painel vazio
  await page.getByRole('button', { name: 'Cadastrar instituição' }).click()
  const dialogo = page.getByRole('dialog')
  await dialogo.getByLabel('Nome *').fill('Escola E2E')
  await dialogo.getByLabel('Código (ex.: INEP)').fill('27000001')
  await dialogo.getByLabel('CEP').fill('570')
  await dialogo.getByLabel('UF').selectOption('AL')
  await dialogo.getByLabel('Responsável').fill('Direção Fictícia')
  await dialogo.getByRole('button', { name: 'Salvar' }).click()
  await expect(dialogo.getByText('CEP deve ter 8 dígitos.')).toBeVisible()
  await dialogo.getByLabel('CEP').fill('57000-000')
  await dialogo.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Escola E2E')).toBeVisible()
  await expect(page.getByText('Código 27000001')).toBeVisible()
  await expect(page.getByText('Direção Fictícia')).toBeVisible()

  // Aluno (validação e cadastro)
  await page.goto('/alunos/novo')
  await page.getByRole('button', { name: 'Cadastrar', exact: true }).click()
  await expect(page.getByText('Informe o nome completo.')).toBeVisible()
  await page.getByLabel('Nome completo *').fill('Maria Exemplo Teste')
  await page.getByLabel('Sexo *').selectOption('F')
  await page.getByLabel('Data de nascimento *').fill('2014-05-10')
  await page.getByRole('button', { name: 'Adicionar' }).click()
  await page.getByLabel('Modalidade').fill('Vôlei')
  await page.getByLabel('Vezes/semana').fill('2')
  await page.getByRole('button', { name: 'Cadastrar', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Maria Exemplo Teste/ })).toBeVisible()

  // Edição do cadastro
  await page.getByRole('button', { name: 'Editar' }).click()
  await page.getByLabel('Turma').fill('7B')
  await page.getByRole('button', { name: 'Salvar alterações' }).click()
  await expect(page.getByRole('heading', { name: /Maria Exemplo Teste/ })).toContainText('7B')

  // Nova avaliação
  await page.getByRole('button', { name: 'Nova avaliação' }).last().click()
  await page.getByRole('button', { name: 'Iniciar avaliação' }).click()
  await expect(page.getByRole('heading', { name: 'Contexto da aplicação' })).toBeVisible()
  await page.getByLabel('Temperatura').fill('24,5')
  await page.getByLabel('Local').fill('Quadra coberta')
  await page.getByLabel('Local').blur()
  await page.getByRole('button', { name: 'Próximo' }).click()

  // Dia 1: medidas e índices calculados na hora
  await page.getByLabel('Massa corporal (peso) (kg)').fill('40')
  await page.getByLabel('Estatura (altura) (cm)').fill('150')
  await page.getByLabel('Estatura (altura) (cm)').press('Enter')
  const cartaoImc = page.locator('.cartao', { hasText: 'Índice de Massa Corporal (IMC)' })
  await expect(cartaoImc).toContainText('17,8')
  await expect(cartaoImc.getByText(/Zona (saudável|de risco)/)).toBeVisible()
  // valor implausível é recusado sem salvar
  await page.getByLabel('Envergadura (cm)').fill('5')
  await page.getByLabel('Envergadura (cm)').blur()
  await expect(page.getByText(/Fora do intervalo aceito/)).toBeVisible()
  await page.getByLabel('Envergadura (cm)').fill('')
  await page.getByLabel('Envergadura (cm)').blur()
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })

  const avaliacaoId = page.url().match(/avaliacoes\/([0-9a-f-]{36})/)![1]

  // Offline: registra mesmo sem internet e envia quando a conexão volta
  await context.setOffline(true)
  await expect(indicador(page)).toHaveText(/Offline/)
  await page.getByLabel('Sentar e alcançar (cm)').fill('30,5')
  await page.getByLabel('Sentar e alcançar (cm)').blur()
  await expect(indicador(page)).toHaveText(/Offline · 1 a enviar/)
  await expect(page.getByText('Salvo no aparelho')).toBeVisible()
  await context.setOffline(false)
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })
  const noServidor = await api<{ resultados: Record<string, number> }>(page, `/api/avaliacoes/${avaliacaoId}`)
  expect(noServidor.resultados).toMatchObject({ massa_corporal: 40, estatura: 150, sentar_alcancar: 30.5 })
  // No banco: IMC gravado como resultado calculado, com unidade e classificação do momento.
  const gravados = await api<{ status: string; resultados: { item: string; valor: number; origem: string; unidade: string }[] }>(
    page, `/api/avaliacoes/${avaliacaoId}/resultados`)
  expect(gravados.status).toBe('em_andamento')
  expect(gravados.resultados.find(r => r.item === 'imc')).toMatchObject({ valor: 17.8, origem: 'calculado', unidade: 'kg/m²' })

  // Dia 2: não realizado com motivo; teste com tentativas
  await page.getByRole('button', { name: /Dia 2/ }).click()
  await page.locator('.cartao', { hasText: 'Abdominais em 1 minuto' }).getByRole('button', { name: 'Marcar como não realizado' }).click()
  await page.getByRole('dialog').getByLabel('Motivo').selectOption('Ausente')
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click()
  await expect(page.getByText('Não realizado').first()).toBeVisible()

  await page.getByRole('button', { name: /Dia 3/ }).click()
  await page.getByRole('button', { name: 'Registrar tentativas' }).click()
  await page.getByLabel('Tentativa 1').fill('120')
  await page.getByLabel('Tentativa 2').fill('131,5')
  await page.getByRole('button', { name: /Usar melhor: 131,5 cm/ }).click()
  await expect(page.getByLabel('Salto horizontal (cm)')).toHaveValue('131,5')

  // Resumo e relatório
  await page.getByRole('button', { name: /Resumo/ }).click()
  await expect(page.getByText(/itens ainda pendentes/)).toBeVisible()
  await page.getByRole('button', { name: 'Ver relatório' }).click()
  const folha = page.locator('article.folha')
  await expect(folha).toContainText('Maria Exemplo Teste')
  await expect(folha).toContainText('Escola E2E')
  await expect(folha).toContainText('24,5 °C')
  await expect(folha).toContainText('GAYA')
  await expect(page.getByRole('button', { name: 'Imprimir' })).toBeVisible()
  // Impressão: só a folha do relatório aparece (menus e botões ficam ocultos)
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Imprimir' })).toBeHidden()
  await expect(folha).toBeVisible()
  await page.emulateMedia({ media: 'screen' })
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })
  const pdf = await page.request.get(`/api/avaliacoes/${avaliacaoId}/relatorio.pdf`, {
    headers: { Authorization: `Bearer ${await page.evaluate(() => JSON.parse(localStorage.getItem('fitscore.sessao')!).token)}` },
  })
  expect(pdf.headers()['content-type']).toContain('application/pdf')

  // Histórico do aluno
  await page.goto('/alunos')
  await page.getByText('Maria Exemplo Teste').click()
  await expect(page.getByRole('tab', { name: /Histórico/ })).toContainText('1')
  await page.getByRole('tab', { name: 'Evolução' }).click()
  await expect(page.getByText(/Evolução de Índice de Massa Corporal/)).toBeVisible()
})

test('páginas de consulta e administração abrem sem erro', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', e => erros.push(e.message))
  await entrar(page)
  for (const [rota, texto] of [
    ['/avaliacoes', 'Avaliações'], ['/instituicoes', 'Instituições e organizações'], ['/orientacoes', 'Orientações de aplicação'],
    ['/referencias', 'Tabelas de referência'], ['/sincronizacao', 'Sincronização'], ['/perfil', 'Meu perfil'],
    ['/admin/usuarios', 'Usuários'], ['/admin/auditoria', 'Auditoria'], ['/admin/sistema', 'Sistema'], ['/rota-inexistente', 'Página não encontrada'],
  ] as const) {
    await page.goto(rota)
    await expect(page.getByRole('heading', { name: texto, exact: true }).or(page.getByText(texto, { exact: true })).first()).toBeVisible()
  }
  await page.goto('/admin/usuarios')
  await expect(page.getByText(EMAIL)).toBeVisible()
  await page.goto('/referencias')
  await page.getByRole('tab', { name: 'Desempenho' }).click()
  await expect(page.locator('table')).toContainText('17 anos')
  expect(erros).toEqual([])
})

const token = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('fitscore.sessao') ?? '{}').token as string)

test('alteração recusada pelo servidor é avisada na hora e pode ser descartada', async ({ page, context, request }) => {
  await entrar(page)
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })
  const escola = (await api<{ id: string; nome: string }[]>(page, '/api/instituicoes')).find(i => i.nome === 'Escola E2E')!
  // Navegação dentro do app carrega as telas usadas offline (nos testes o service worker, que as guardaria, fica desligado).
  await page.goto('/alunos')
  await page.getByText('Maria Exemplo Teste').click()
  await expect(page.getByRole('heading', { name: /Maria Exemplo Teste/ })).toBeVisible()
  await page.getByRole('link', { name: 'Pessoas avaliadas' }).first().click()
  await page.getByRole('button', { name: 'Novo cadastro' }).click()
  await expect(page.getByLabel('Nome completo *')).toBeVisible()
  await context.setOffline(true)

  // Enquanto este aparelho está sem rede, "outro aparelho" cadastra um aluno com a matrícula MAT-77.
  const outro = await request.post('/api/alunos', {
    headers: { Authorization: `Bearer ${await token(page)}` },
    data: { instituicao_id: escola.id, nome: 'Aluno Outro Aparelho', sexo: 'M', data_nascimento: '2013-02-02', matricula: 'MAT-77' },
  })
  expect(outro.status()).toBe(201)

  await page.getByLabel('Nome completo *').fill('Joana Repetida Teste')
  await page.getByLabel('Sexo *').selectOption('F')
  await page.getByLabel('Data de nascimento *').fill('2014-03-03')
  await page.getByLabel('Matrícula').fill('MAT-77')
  await page.getByRole('button', { name: 'Cadastrar', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Joana Repetida Teste/ })).toBeVisible() // salvo no aparelho

  await context.setOffline(false)
  const aviso = page.getByText('Uma alteração não foi aceita pelo servidor.')
  await expect(aviso).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/matrícula nesta instituição/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Resolver' }).click()
  await expect(page).toHaveURL(/\/sincronizacao$/)
  await page.getByRole('button', { name: 'Descartar' }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Descartar' }).click()
  // Espera o descarte terminar de gravar no IndexedDB: recarregar a página no meio interromperia a transação.
  await expect(page.getByText('Alteração descartada.')).toBeVisible()
  await page.goto('/alunos')
  await expect(page.getByText('Aluno Outro Aparelho')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Joana Repetida Teste')).toHaveCount(0)

  // Com o aluno já no aparelho, a mesma duplicidade é barrada no próprio formulário.
  await page.goto('/alunos/novo')
  await page.getByLabel('Nome completo *').fill('Joana Repetida Teste')
  await page.getByLabel('Sexo *').selectOption('F')
  await page.getByLabel('Data de nascimento *').fill('2014-03-03')
  await page.getByLabel('Matrícula').fill('MAT-77')
  await page.getByRole('button', { name: 'Cadastrar', exact: true }).click()
  await expect(page.getByText('Já existe outro cadastro com esta matrícula/código nesta instituição.')).toBeVisible()

  // Exclusão pela interface: some da lista, continua fora após recarregar e o servidor confirma.
  await page.goto('/alunos')
  await page.getByText('Aluno Outro Aparelho').click()
  const alunoId = page.url().split('/').pop()!
  await page.getByRole('tab', { name: 'Cadastro' }).click()
  await page.getByRole('button', { name: 'Excluir cadastro' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir', exact: true }).click()
  await expect(page).toHaveURL(/\/alunos$/)
  await expect(page.getByText('Aluno Outro Aparelho')).toHaveCount(0)
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })
  await page.reload()
  await expect(page.getByText('Maria Exemplo Teste')).toBeVisible()
  await expect(page.getByText('Aluno Outro Aparelho')).toHaveCount(0)
  const r = await request.get(`/api/alunos/${alunoId}`, { headers: { Authorization: `Bearer ${await token(page)}` } })
  expect(r.status()).toBe(404)

  // Painel: indicadores conferidos com o servidor.
  const alunosApi = await api<{ ativo: boolean }[]>(page, '/api/alunos')
  const andamentoApi = await api<unknown[]>(page, '/api/avaliacoes?status=em_andamento')
  await page.goto('/')
  const kpi = (rotulo: string) => page.locator('.cartao', { has: page.getByText(rotulo, { exact: true }) }).locator('p.num')
  await expect(kpi('Pessoas ativas')).toHaveText(String(alunosApi.filter(a => a.ativo).length))
  await expect(kpi('Em andamento')).toHaveText(String(andamentoApi.length))
})

test('avaliador só acessa a instituição vinculada e não vê a administração', async ({ page, request }) => {
  await entrar(page)
  await page.goto('/instituicoes')
  await page.getByRole('button', { name: 'Nova instituição' }).click()
  await page.getByRole('dialog').getByLabel('Nome *').fill('Escola Restrita')
  await page.getByRole('dialog').getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText('Escola Restrita')).toBeVisible()
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })
  const restrita = (await api<{ id: string; nome: string }[]>(page, '/api/instituicoes')).find(i => i.nome === 'Escola Restrita')!

  await page.goto('/admin/usuarios')
  await page.getByRole('button', { name: 'Novo usuário' }).click()
  const dialogo = page.getByRole('dialog')
  await dialogo.getByLabel('Nome').fill('Professora Teste')
  await dialogo.getByLabel('E-mail').fill('prof-e2e@fitscore.example.com')
  await dialogo.getByLabel('Escola E2E').check()
  await dialogo.getByLabel('Senha inicial').fill('SenhaProf12345')
  await dialogo.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByText(/prof-e2e@fitscore\.example\.com/)).toBeVisible()

  await page.getByRole('button', { name: 'Sair' }).first().click()
  await expect(page).toHaveURL(/\/entrar$/)
  await page.getByLabel('E-mail').fill('prof-e2e@fitscore.example.com')
  await page.getByLabel('Senha').fill('SenhaProf12345')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: /Olá, Professora/ })).toBeVisible()
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })

  await page.goto('/instituicoes')
  await expect(page.getByText('Escola E2E')).toBeVisible()
  await expect(page.getByText('Escola Restrita')).toHaveCount(0)
  await page.goto('/alunos')
  await expect(page.getByText('Maria Exemplo Teste')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Usuários' })).toHaveCount(0)
  await page.goto('/admin/usuarios')
  await expect(page).toHaveURL(/\/$/) // rota de administrador redireciona

  // O servidor também recusa, independentemente da interface.
  const h = { Authorization: `Bearer ${await token(page)}` }
  expect((await request.get('/api/usuarios', { headers: h })).status()).toBe(403)
  expect([403, 404]).toContain((await request.get(`/api/instituicoes/${restrita.id}`, { headers: h })).status())
  expect((await request.get('/api/alunos')).status()).toBe(401)
})

test('aluno cria a própria conta e vê somente os próprios resultados', async ({ page, request }) => {
  // A escola cadastra os alunos e uma avaliação (pela API, como administrador).
  const login = await request.post('/api/auth/login', { data: { email: EMAIL, senha: SENHA } })
  const adm = { Authorization: `Bearer ${(await login.json()).access_token}` }
  const inst = await (await request.post('/api/instituicoes', { headers: adm, data: { nome: 'Escola Alunos E2E', tipo: 'escola' } })).json()
  const hoje = new Date()
  // Quem nasceu em 1º de julho e tem `anos` completos hoje (longe do aniversário).
  const nascimento = (anos: number) => `${hoje.getFullYear() - anos - (hoje.getMonth() < 6 ? 1 : 0)}-07-01`
  const novoAluno = async (nome: string, matricula: string, anos: number) => (await (await request.post('/api/alunos', {
    headers: adm, data: { instituicao_id: inst.id, nome, sexo: 'F', data_nascimento: nascimento(anos), matricula },
  })).json()) as { id: string }
  const lia = await novoAluno('Lia Estudante Teste', 'E2E-ALU-1', 13)
  await novoAluno('Bia Pequena Teste', 'E2E-ALU-2', 8)
  await novoAluno('Outra Aluna Teste', 'E2E-ALU-3', 13)
  const av = await request.post('/api/avaliacoes', {
    headers: adm, data: { aluno_id: lia.id, data_avaliacao: `${hoje.getFullYear()}-03-10`, resultados: { abdominais: 31, massa_corporal: 45, estatura: 155 }, nao_realizados: {} },
  })
  expect(av.status()).toBe(201)

  const erros: string[] = []
  page.on('pageerror', e => erros.push(e.message))
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Sou aluno' }).click()
  await expect(page.getByRole('heading', { name: 'Criar conta de aluno' })).toBeVisible()

  // Menor de 12 anos: aparecem os campos do responsável e o botão só libera com o consentimento.
  await page.getByLabel('Matrícula').fill('E2E-ALU-2')
  await page.getByLabel('Data de nascimento do aluno').fill(nascimento(8))
  await expect(page.getByText(/menos de 12 anos/)).toBeVisible()
  await page.getByLabel('Nome do responsável').fill('Carla Responsável Teste')
  await page.getByRole('textbox', { name: 'E-mail' }).fill('carla-e2e@fitscore.example.com')
  await page.getByLabel('Senha', { exact: true }).fill('SenhaAluno2026')
  await page.getByLabel('Repita a senha').fill('SenhaAluno2026')
  const criar = page.getByRole('button', { name: 'Criar conta' })
  await expect(criar).toBeDisabled()
  await page.getByRole('checkbox').check()
  await expect(criar).toBeEnabled()

  // Aluna de 13 anos cria a própria conta; dado errado primeiro → mensagem do servidor.
  await page.getByLabel('Matrícula').fill('E2E-ALU-1')
  await page.getByLabel('Data de nascimento do aluno').fill(nascimento(12))
  await expect(page.getByText(/menos de 12 anos/)).toHaveCount(0)
  await page.getByRole('textbox', { name: 'E-mail' }).fill('lia-e2e@fitscore.example.com')
  await criar.click()
  await expect(page.getByText(/Não encontramos um aluno com esta matrícula/)).toBeVisible()
  await page.getByLabel('Data de nascimento do aluno').fill(nascimento(13))
  await criar.click()

  await expect(page.getByRole('heading', { name: /Lia Estudante Teste/ })).toBeVisible()
  await expect(page.getByText('Escola Alunos E2E', { exact: false })).toBeVisible()
  const tabela = page.locator('table').first()
  await expect(tabela).toContainText('Abdominais em 1 minuto')
  await expect(tabela).toContainText('31 rep')
  await expect(page.getByText('Outra Aluna Teste')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Relatório PDF' }).click()
  expect((await download).suggestedFilename()).toMatch(/^relatorio-avaliacao-.*\.pdf$/)
  await page.getByRole('tab', { name: 'Evolução' }).click()
  await expect(page.getByText(/Evolução de/)).toBeVisible()

  // Nenhuma tela da equipe: menus ausentes, rotas redirecionam e a API recusa.
  await expect(page.getByRole('link', { name: 'Pessoas avaliadas' })).toHaveCount(0)
  await page.goto('/alunos')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: /Lia Estudante Teste/ })).toBeVisible()
  const h = { Authorization: `Bearer ${await token(page)}` }
  expect((await request.get('/api/alunos', { headers: h })).status()).toBe(403)
  expect((await request.get('/api/sync/pull', { headers: h })).status()).toBe(403)
  expect(erros).toEqual([])

  // Sai e entra de novo pela tela normal de login.
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  await page.getByRole('textbox', { name: 'E-mail' }).fill('lia-e2e@fitscore.example.com')
  await page.getByLabel('Senha').fill('SenhaAluno2026')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: /Lia Estudante Teste/ })).toBeVisible()
})

test('professor se cadastra e só entra depois da aprovação do administrador', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', e => erros.push(e.message))
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Sou professor' }).click()
  await expect(page.getByRole('heading', { name: 'Criar conta de professor' })).toBeVisible()
  await page.getByLabel('Nome completo').fill('Rui Professor Teste')
  await page.getByRole('textbox', { name: 'E-mail' }).fill('rui-e2e@fitscore.example.com')
  await page.getByLabel('Escola e função').fill('Escola E2E — Educação Física')
  await page.getByLabel('Senha', { exact: true }).fill('SenhaProf2026')
  await page.getByLabel('Repita a senha').fill('SenhaProf2026')
  await page.getByRole('button', { name: 'Enviar cadastro' }).click()
  await expect(page.getByRole('heading', { name: 'Cadastro enviado' })).toBeVisible()

  // Antes da aprovação: não entra.
  await page.getByRole('button', { name: 'Ir para a tela de entrada' }).click()
  await page.getByLabel('E-mail').fill('rui-e2e@fitscore.example.com')
  await page.getByLabel('Senha').fill('SenhaProf2026')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByText(/aguardando a aprovação do administrador/)).toBeVisible()

  // Administrador vê o pedido no menu, analisa, escolhe a escola e aprova.
  await entrar(page)
  await expect(page.getByRole('link', { name: /Usuários\s*1/ })).toBeVisible()
  await page.getByRole('link', { name: /Usuários/ }).click()
  await expect(page.getByText('Aguardando aprovação', { exact: true })).toBeVisible()
  await expect(page.getByText('“Escola E2E — Educação Física”')).toBeVisible()
  await page.getByRole('button', { name: 'Analisar pedido' }).click()
  const dialogo = page.getByRole('dialog')
  await dialogo.getByLabel('Escola E2E').check()
  await dialogo.getByRole('button', { name: 'Aprovar acesso' }).click()
  await expect(page.getByText(/Acesso de Rui Professor Teste aprovado/)).toBeVisible()
  await expect(page.getByText('Aguardando aprovação', { exact: true })).toHaveCount(0)

  // Depois da aprovação: entra como avaliador e vê os alunos da escola liberada.
  await page.getByRole('button', { name: 'Sair' }).first().click()
  await expect(page).toHaveURL(/\/entrar$/)
  await page.getByLabel('E-mail').fill('rui-e2e@fitscore.example.com')
  await page.getByLabel('Senha').fill('SenhaProf2026')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('heading', { name: /Olá, Rui/ })).toBeVisible()
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })
  await page.goto('/alunos')
  await expect(page.getByText('Maria Exemplo Teste')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Usuários' })).toHaveCount(0)
  expect(erros).toEqual([])
})

test('conta individual/profissional: organização própria, isolada, e avaliação de adulto pelo protocolo da OMS', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', e => erros.push(e.message))
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Uso individual ou profissional' }).click()
  await expect(page.getByRole('heading', { name: 'Criar conta individual ou profissional' })).toBeVisible()
  await page.getByLabel('Nome completo').fill('Ana Personal Teste')
  await page.getByRole('textbox', { name: 'E-mail' }).fill('ana-e2e@fitscore.example.com')
  await page.getByLabel('Modo de uso').selectOption('pessoal')
  await page.getByLabel('Senha', { exact: true }).fill('SenhaAna2026x')
  await page.getByLabel('Repita a senha').fill('SenhaAna2026x')
  await page.getByRole('button', { name: 'Criar conta' }).click()
  await expect(page.getByRole('heading', { name: /Olá, Ana/ })).toBeVisible()
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })

  // Isolamento: só a organização própria; nada das escolas criadas pelo administrador.
  const insts = await api<{ nome: string; tipo: string }[]>(page, '/api/instituicoes')
  expect(insts).toEqual([expect.objectContaining({ nome: 'Avaliações de Ana Personal Teste', tipo: 'pessoal' })])
  expect(await api<unknown[]>(page, '/api/alunos')).toEqual([])

  // Cadastro fora da escola: sem série/turno/matrícula, com grupo e código.
  await page.getByRole('link', { name: 'Pessoas avaliadas' }).first().click()
  await page.getByRole('button', { name: 'Novo cadastro' }).first().click()
  await expect(page.getByRole('heading', { name: 'Nova pessoa avaliada' })).toBeVisible()
  await expect(page.getByLabel('Matrícula')).toHaveCount(0)
  await page.getByLabel('Nome completo *').fill('Bruno Cliente Teste')
  await page.getByLabel('Sexo *').selectOption('M')
  await page.getByLabel('Data de nascimento *').fill('1990-01-15')
  await page.getByLabel('Grupo').fill('Treino funcional')
  await page.getByRole('button', { name: 'Cadastrar', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Bruno Cliente Teste/ })).toBeVisible()

  // Avaliação: protocolo de adultos sugerido pela idade, classificação por faixas com a fonte.
  await page.getByRole('button', { name: 'Nova avaliação' }).last().click()
  await expect(page.getByLabel('Protocolo de avaliação')).toHaveValue('adultos-oms')
  await page.getByRole('button', { name: 'Iniciar avaliação' }).click()
  await expect(page.getByRole('heading', { name: 'Contexto da aplicação' })).toBeVisible()
  await page.getByRole('button', { name: 'Próximo' }).click()
  await page.getByLabel('Massa corporal (peso) (kg)').fill('80')
  await page.getByLabel('Estatura (altura) (cm)').fill('170')
  await page.getByLabel('Estatura (altura) (cm)').press('Enter')
  const cartaoImc = page.locator('.cartao', { hasText: 'Índice de Massa Corporal (IMC)' })
  await expect(cartaoImc).toContainText('27,7')
  await expect(cartaoImc).toContainText('Sobrepeso')
  await expect(indicador(page)).toHaveText(/Sincronizado/, { timeout: 15_000 })
  const avaliacaoId = page.url().match(/avaliacoes\/([0-9a-f-]{36})/)![1]
  const gravados = await api<{ resultados: { item: string; valor: number; faixa: string | null }[] }>(page, `/api/avaliacoes/${avaliacaoId}/resultados`)
  expect(gravados.resultados.find(r => r.item === 'imc')).toMatchObject({ valor: 27.7, faixa: 'sobrepeso' })
  expect(erros).toEqual([])
})

test('layout de celular com navegação inferior @celular', async ({ page }) => {
  await entrar(page)
  await expect(page.getByRole('navigation', { name: 'Navegação rápida' })).toBeVisible()
  await page.getByRole('button', { name: 'Nova avaliação' }).first().click()
  await expect(page.getByRole('heading', { name: 'Nova avaliação' })).toBeVisible()

  // Responsividade: no celular mais estreito comum (360 px) nenhuma tela pode exigir rolagem horizontal da página
  // (tabelas largas rolam dentro do próprio contêiner). Navegação pelo menu do app, sem recarregar.
  const erros: string[] = []
  page.on('pageerror', e => erros.push(e.message))
  for (const largura of [412, 360]) {
    await page.setViewportSize({ width: largura, height: 800 })
    for (const rota of ['/', '/alunos', '/avaliacoes', '/avaliacoes/nova', '/instituicoes', '/referencias', '/orientacoes',
      '/sincronizacao', '/perfil', '/admin/usuarios', '/admin/auditoria', '/admin/sistema']) {
      await page.goto(rota)
      await expect(page.getByRole('heading').first()).toBeVisible()
      const excesso = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(excesso, `${rota} em ${largura}px`).toBeLessThanOrEqual(0)
    }
  }
  expect(erros).toEqual([])
})
