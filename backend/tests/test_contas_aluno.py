"""Contas de aluno: criação pela matrícula + nascimento, consentimento do responsável (< 12 anos),
somente leitura dos próprios dados e isolamento total das rotas da equipe."""
from __future__ import annotations

from datetime import date

import pytest

from app import migracoes
from app.models import Usuario
from conftest import dados_aluno, login

SENHA_ALUNO = "SenhaAluno2026"


def _nascimento(anos: int) -> str:
    """Data de nascimento de quem tem ``anos`` completos hoje (meio do ano, longe do aniversário)."""
    hoje = date.today()
    return date(hoje.year - anos - (1 if hoje.month < 7 else 0), 7, 1).isoformat()


@pytest.fixture
def adolescente(client, admin_h, instituicao) -> dict:
    r = client.post("/api/alunos", json=dados_aluno(instituicao["id"], nome="Joana Teste", matricula="AB-123",
                                                   data_nascimento=_nascimento(14)), headers=admin_h)
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture
def crianca(client, admin_h, instituicao) -> dict:
    r = client.post("/api/alunos", json=dados_aluno(instituicao["id"], nome="Pedro Teste", sexo="M", matricula="CD-456",
                                                   data_nascimento=_nascimento(9)), headers=admin_h)
    assert r.status_code == 201, r.text
    return r.json()


def _cadastro(client, aluno: dict, **extra):
    corpo = {"matricula": aluno["matricula"], "data_nascimento": aluno["data_nascimento"],
             "email": "joana@aluno.example.com", "senha": SENHA_ALUNO}
    corpo.update(extra)
    return client.post("/api/auth/cadastro-aluno", json=corpo)


def _h(r) -> dict[str, str]:
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_aluno_cria_conta_e_ve_somente_os_proprios_resultados(client, admin_h, adolescente, aluno):
    av = client.post("/api/avaliacoes", json={"aluno_id": adolescente["id"], "data_avaliacao": "2025-05-09",
                                              "resultados": {"massa_corporal": 50.0, "estatura": 160.0,
                                                             "abdominais": 30}}, headers=admin_h).json()
    client.post("/api/avaliacoes", json={"aluno_id": aluno["id"], "data_avaliacao": "2025-05-09",
                                         "resultados": {"abdominais": 10}}, headers=admin_h)

    r = _cadastro(client, adolescente, matricula="ab-123")  # matrícula sem diferenciar maiúsculas
    assert r.status_code == 201, r.text
    conta = r.json()["usuario"]
    assert conta["papel"] == "aluno" and conta["aluno_id"] == adolescente["id"]
    assert conta["nome"] == "Joana Teste"  # nome vem do cadastro da escola, não do formulário
    h = _h(r)
    assert client.get("/api/auth/me", headers=h).json()["papel"] == "aluno"

    dados = client.get("/api/meus-dados", headers=h).json()
    assert dados["aluno"]["nome"] == "Joana Teste" and dados["aluno"]["instituicao"] == "Escola Teste"
    assert [a["id"] for a in dados["avaliacoes"]] == [av["id"]]  # só a avaliação dela
    proc = dados["avaliacoes"][0]["processado"]
    assert proc["itens"]["imc"]["valor"] == 19.5 and proc["itens"]["abdominais"]["valor"] == 30
    assert [p["valor"] for p in dados["series"]["abdominais"]] == [30]
    assert "avaliador_id" not in dados["avaliacoes"][0]  # nada de dados internos da equipe

    pdf = client.get(f"/api/meus-dados/avaliacoes/{av['id']}/relatorio.pdf", headers=h)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")

    # E entra depois com e-mail e senha normalmente.
    assert client.post("/api/auth/login", json={"email": "joana@aluno.example.com", "senha": SENHA_ALUNO}).status_code == 200


def test_dados_que_nao_conferem_sao_recusados_sem_revelar_qual_campo(client, adolescente):
    errado_data = _cadastro(client, adolescente, data_nascimento="2000-01-01")
    errado_matricula = _cadastro(client, adolescente, matricula="ZZ-999")
    assert errado_data.status_code == errado_matricula.status_code == 422
    assert errado_data.json() == errado_matricula.json()
    assert _cadastro(client, adolescente, senha="curta").status_code == 422
    assert _cadastro(client, adolescente, senha="12345").status_code == 422  # mínimo de 6 caracteres


def test_menor_de_12_exige_responsavel_e_consentimento(client, app, crianca):
    corpo = {"email": "mae.pedro@example.com"}
    r = _cadastro(client, crianca, **corpo)
    assert r.status_code == 422 and "responsável" in r.json()["detail"]
    r = _cadastro(client, crianca, **corpo, responsavel_nome="Ana Responsável")  # sem marcar o consentimento
    assert r.status_code == 422
    r = _cadastro(client, crianca, **corpo, responsavel_nome="Ana Responsável", consentimento_responsavel=True)
    assert r.status_code == 201, r.text
    with app.state.db.SessionLocal() as s:
        u = s.get(Usuario, r.json()["usuario"]["id"])
        assert u.responsavel_nome == "Ana Responsável" and u.consentimento_em is not None
    trilha = client.get("/api/admin/auditoria", headers=login(client, "admin@fitscore.example.com")).json()["itens"]
    registro = next(i for i in trilha if i["acao"] == "criar_conta_aluno")
    assert registro["detalhes"] == {"consentimento_responsavel": True}
    assert "Ana" not in str(registro)  # auditoria sem dados pessoais


def test_uma_conta_por_aluno_e_email_unico(client, adolescente, crianca):
    assert _cadastro(client, adolescente).status_code == 201
    r = _cadastro(client, adolescente, email="outro@aluno.example.com")
    assert r.status_code == 409 and "já tem uma conta" in r.json()["detail"]
    r = _cadastro(client, crianca, responsavel_nome="Ana Responsável", consentimento_responsavel=True)
    assert r.status_code == 409 and "e-mail" in r.json()["detail"]
    assert _cadastro(client, crianca, email="admin@fitscore.example.com", responsavel_nome="Ana Responsável",
                     consentimento_responsavel=True).status_code == 409


def test_conta_de_aluno_nao_acessa_nenhuma_rota_da_equipe(client, app, admin_h, adolescente):
    av = client.post("/api/avaliacoes", json={"aluno_id": adolescente["id"], "data_avaliacao": "2025-05-09",
                                              "resultados": {"abdominais": 30}}, headers=admin_h).json()
    h = _h(_cadastro(client, adolescente))
    permitidas = {"/api/auth/login", "/api/auth/cadastro-aluno", "/api/auth/cadastro-professor",
                  "/api/auth/cadastro-profissional", "/api/auth/me", "/api/auth/trocar-senha",
                  "/api/saude", "/api/referencias", "/api/meus-dados", "/api/meus-dados/avaliacoes/{avaliacao_id}/relatorio.pdf"}
    ids = {"aluno_id": adolescente["id"], "avaliacao_id": av["id"], "instituicao_id": adolescente["instituicao_id"],
           "usuario_id": "00000000-0000-4000-8000-000000000000", "nome": "x"}
    verificadas = 0
    for rota, operacoes in app.openapi()["paths"].items():  # todas as rotas da API, inclusive as futuras
        if rota in permitidas:
            continue
        caminho = rota
        for nome, valor in ids.items():
            caminho = caminho.replace("{" + nome + "}", valor)
        assert "{" not in caminho, f"parâmetro sem valor de teste em {rota}"
        for metodo in operacoes:
            r = client.request(metodo.upper(), caminho, headers=h, json={})
            assert r.status_code == 403, f"{metodo.upper()} {rota} → {r.status_code}"
            verificadas += 1
    assert verificadas >= 20
    # inclusive dados do próprio aluno pelas rotas da equipe (que permitiriam editar)
    assert client.put(f"/api/avaliacoes/{av['id']}?versao_base=1", headers=h, json={}).status_code == 403


def test_aluno_nao_baixa_pdf_de_outro_aluno(client, admin_h, adolescente, aluno):
    outra = client.post("/api/avaliacoes", json={"aluno_id": aluno["id"], "data_avaliacao": "2025-05-09",
                                                 "resultados": {"abdominais": 10}}, headers=admin_h).json()
    h = _h(_cadastro(client, adolescente))
    assert client.get(f"/api/meus-dados/avaliacoes/{outra['id']}/relatorio.pdf", headers=h).status_code == 404


def test_equipe_nao_usa_area_do_aluno(client, admin_h):
    assert client.get("/api/meus-dados", headers=admin_h).status_code == 403
    assert client.get("/api/meus-dados").status_code == 401


def test_aluno_excluido_ou_inativo_perde_o_acesso(client, admin_h, adolescente):
    h = _h(_cadastro(client, adolescente))
    corpo = {k: v for k, v in adolescente.items() if k in dados_aluno("x") or k == "matricula"}
    r = client.put(f"/api/alunos/{adolescente['id']}?versao_base={adolescente['versao']}",
                   json={**corpo, "ativo": False}, headers=admin_h)
    assert r.status_code == 200, r.text
    assert client.get("/api/meus-dados", headers=h).status_code == 403
    r = client.post("/api/auth/login", json={"email": "joana@aluno.example.com", "senha": SENHA_ALUNO})
    assert r.status_code == 403 and "não está disponível" in r.json()["detail"]


def test_eliminacao_lgpd_apaga_tambem_a_conta(client, app, admin_h, adolescente):
    conta_id = _cadastro(client, adolescente).json()["usuario"]["id"]
    assert client.delete(f"/api/alunos/{adolescente['id']}/definitivo", headers=admin_h).status_code == 204
    with app.state.db.SessionLocal() as s:
        assert s.get(Usuario, conta_id) is None


def test_admin_gerencia_conta_de_aluno_sem_mudar_o_papel(client, admin_h, adolescente):
    conta_id = _cadastro(client, adolescente).json()["usuario"]["id"]
    contas = {u["id"]: u for u in client.get("/api/usuarios", headers=admin_h).json()}
    assert contas[conta_id]["papel"] == "aluno"
    r = client.patch(f"/api/usuarios/{conta_id}", json={"papel": "admin"}, headers=admin_h)
    assert r.status_code == 422
    r = client.patch(f"/api/usuarios/{conta_id}", json={"nova_senha": "NovaSenha2026x"}, headers=admin_h)
    assert r.status_code == 200
    assert client.post("/api/auth/login", json={"email": "joana@aluno.example.com", "senha": "NovaSenha2026x"}).status_code == 200
    assert client.patch(f"/api/usuarios/{conta_id}", json={"ativo": False}, headers=admin_h).status_code == 200
    r = client.post("/api/auth/login", json={"email": "joana@aluno.example.com", "senha": "NovaSenha2026x"})
    assert r.status_code == 403


def test_tentativas_repetidas_sao_barradas(client, adolescente):
    for _ in range(10):
        assert _cadastro(client, adolescente, data_nascimento="2000-01-01").status_code == 422
    r = _cadastro(client, adolescente)  # até os dados corretos esperam o fim do bloqueio
    assert r.status_code == 429 and "Muitas tentativas" in r.json()["detail"]


def test_reversao_da_migracao_nao_apaga_contas_de_aluno(client, settings, adolescente):
    assert _cadastro(client, adolescente).status_code == 201
    with pytest.raises(RuntimeError, match="conta"):
        migracoes.reverter(settings.database_url, "0002")
    assert migracoes.situacao(settings.database_url)["atual"] == migracoes.revisao_mais_recente(settings.database_url)
