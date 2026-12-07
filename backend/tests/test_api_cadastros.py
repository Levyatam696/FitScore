"""Cadastro e edição de instituições e alunos (RF01–RF04, RF35, RF36) e controle de acesso."""
from __future__ import annotations

from datetime import date, timedelta

from conftest import criar_usuario, dados_aluno, login


def test_cadastrar_instituicao_e_listar(client, admin_h):
    r = client.post("/api/instituicoes", json={"nome": "  Escola   Municipal X ", "tipo": "escola", "rede": "publica",
                                               "cidade": "Maceió", "uf": "al"}, headers=admin_h)
    assert r.status_code == 201
    inst = r.json()
    assert inst["nome"] == "Escola Municipal X"  # espaços normalizados
    assert inst["uf"] == "AL" and inst["versao"] == 1
    assert [i["id"] for i in client.get("/api/instituicoes", headers=admin_h).json()] == [inst["id"]]


def test_instituicao_valida_campos(client, admin_h):
    r = client.post("/api/instituicoes", json={"nome": "E", "uf": "XX"}, headers=admin_h)
    assert r.status_code == 422
    assert "nome" in r.json()["detail"] and "UF inválida" in r.json()["detail"]
    r = client.post("/api/instituicoes", json={"nome": "Escola", "campo_estranho": 1}, headers=admin_h)
    assert r.status_code == 422


def test_cadastrar_aluno_completo(client, admin_h, instituicao):
    dados = dados_aluno(
        instituicao["id"], turno="manha", matricula="2024-001", possui_deficiencia=True,
        deficiencia_descricao="Deficiência visual (baixa visão)",
        praticas_esportivas=[{"modalidade": "Natação", "frequencia_semanal": 3, "duracao_minutos": 50, "tempo_pratica_meses": 24}],
    )
    r = client.post("/api/alunos", json=dados, headers=admin_h)
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["sexo"] == "F" and a["data_nascimento"] == "2014-05-10"
    assert a["possui_deficiencia"] is True and "baixa visão" in a["deficiencia_descricao"]
    assert a["praticas_esportivas"][0]["modalidade"] == "Natação"
    assert client.get(f"/api/alunos/{a['id']}", headers=admin_h).json()["turma"] == "A"


def test_aluno_validacoes(client, admin_h, instituicao):
    futuro = (date.today() + timedelta(days=2)).isoformat()
    casos = [
        (dados_aluno(instituicao["id"], nome="Maria 123"), "nome"),
        (dados_aluno(instituicao["id"], data_nascimento=futuro), "futura"),
        (dados_aluno(instituicao["id"], sexo="X"), "sexo"),
        ({k: v for k, v in dados_aluno(instituicao["id"]).items() if k != "data_nascimento"}, "data_nascimento"),
        (dados_aluno(instituicao["id"], praticas_esportivas=[{"modalidade": "Judô", "frequencia_semanal": 40}]), "frequencia_semanal"),
        (dados_aluno("00000000-0000-4000-8000-000000000000"), "instituição não encontrada"),
    ]
    for dados, esperado in casos:
        r = client.post("/api/alunos", json=dados, headers=admin_h)
        assert r.status_code == 422, (dados, r.text)
        assert esperado in r.json()["detail"], r.json()


def test_descricao_de_deficiencia_e_descartada_quando_nao_possui(client, admin_h, instituicao):
    r = client.post("/api/alunos", json=dados_aluno(instituicao["id"], possui_deficiencia=False,
                                                     deficiencia_descricao="texto"), headers=admin_h)
    assert r.json()["deficiencia_descricao"] is None


def test_editar_aluno_com_controle_de_versao(client, admin_h, aluno):
    r = client.put(f"/api/alunos/{aluno['id']}?versao_base=1", json=dados_aluno(aluno["instituicao_id"], turma="B"), headers=admin_h)
    assert r.status_code == 200 and r.json()["turma"] == "B" and r.json()["versao"] == 2
    # edição baseada em versão antiga é recusada (não sobrescreve silenciosamente)
    r = client.put(f"/api/alunos/{aluno['id']}?versao_base=1", json=dados_aluno(aluno["instituicao_id"], turma="C"), headers=admin_h)
    assert r.status_code == 409
    assert r.json()["registro"]["turma"] == "B"


def test_excluir_aluno_oculta_da_lista(client, admin_h, aluno):
    assert client.delete(f"/api/alunos/{aluno['id']}", headers=admin_h).status_code == 204
    assert client.get("/api/alunos", headers=admin_h).json() == []
    assert client.get(f"/api/alunos/{aluno['id']}", headers=admin_h).status_code == 404


def test_instituicao_com_alunos_nao_pode_ser_excluida(client, admin_h, aluno):
    r = client.delete(f"/api/instituicoes/{aluno['instituicao_id']}", headers=admin_h)
    assert r.status_code == 422 and "possui alunos" in r.json()["detail"]


def test_busca_de_alunos(client, admin_h, instituicao):
    for nome in ("Ana Souza", "Bruno Lima", "Ana Clara Dias"):
        client.post("/api/alunos", json=dados_aluno(instituicao["id"], nome=nome), headers=admin_h)
    nomes = [a["nome"] for a in client.get("/api/alunos", params={"busca": "ana"}, headers=admin_h).json()]
    assert nomes == ["Ana Clara Dias", "Ana Souza"]
    # entrada maliciosa é tratada como texto comum
    assert client.get("/api/alunos", params={"busca": "' OR 1=1 --"}, headers=admin_h).json() == []
    # curingas do LIKE digitados também são texto: "%" e "_" não listam todos os alunos
    for curinga in ("%", "_", "a%a", "\\"):
        assert client.get("/api/alunos", params={"busca": curinga}, headers=admin_h).json() == [], curinga


def test_avaliador_so_acessa_instituicoes_vinculadas(client, app, admin_h, aluno):
    criar_usuario(app, "prof@fitscore.example.com")
    prof = login(client, "prof@fitscore.example.com")
    assert client.get("/api/alunos", headers=prof).json() == []
    assert client.get(f"/api/alunos/{aluno['id']}", headers=prof).status_code == 403
    r = client.post("/api/alunos", json=dados_aluno(aluno["instituicao_id"], nome="Outro Aluno"), headers=prof)
    assert r.status_code == 403

    # instituição criada pelo avaliador fica vinculada a ele automaticamente
    r = client.post("/api/instituicoes", json={"nome": "Escola do Professor"}, headers=prof)
    assert r.status_code == 201
    minha = r.json()["id"]
    assert [i["id"] for i in client.get("/api/instituicoes", headers=prof).json()] == [minha]
    assert client.post("/api/alunos", json=dados_aluno(minha, nome="Aluno Do Prof"), headers=prof).status_code == 201

    # somente administradores excluem instituições
    assert client.delete(f"/api/instituicoes/{minha}", headers=prof).status_code == 403


def test_eliminacao_definitiva_lgpd(client, app, admin_h, aluno):
    criar_usuario(app, "prof2@fitscore.example.com")
    prof = login(client, "prof2@fitscore.example.com")
    assert client.delete(f"/api/alunos/{aluno['id']}/definitivo", headers=prof).status_code == 403
    assert client.delete(f"/api/alunos/{aluno['id']}/definitivo", headers=admin_h).status_code == 204
    with app.state.db.SessionLocal() as s:
        from app.models import Aluno

        assert s.get(Aluno, aluno["id"]) is None
