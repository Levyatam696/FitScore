"""Cadastro de professor feito por ele mesmo: nasce sem acesso e só funciona depois da aprovação do administrador."""
from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app import migracoes
from conftest import dados_aluno, login

SENHA_PROF = "SenhaProf2026"
PEDIDO = {"nome": "Paula Professora", "email": "paula@escola.example.com", "senha": SENHA_PROF,
          "solicitacao": "Escola Teste — Educação Física, turmas do 5º ano"}


def _entrar(client, senha=SENHA_PROF):
    return client.post("/api/auth/login", json={"email": PEDIDO["email"], "senha": senha})


def test_professor_pede_conta_e_so_entra_depois_da_aprovacao(client, admin_h, instituicao, aluno):
    r = client.post("/api/auth/cadastro-professor", json=PEDIDO)
    assert r.status_code == 201, r.text
    assert "access_token" not in r.json()  # pedir conta não dá acesso

    r = _entrar(client)
    assert r.status_code == 403 and "aguardando a aprovação" in r.json()["detail"]
    assert _entrar(client, "SenhaErrada123").status_code == 401  # sem a senha, nem revela que o pedido existe

    usuarios = client.get("/api/usuarios", headers=admin_h).json()
    pedido = usuarios[0]  # pedidos pendentes aparecem primeiro
    assert pedido["email"] == PEDIDO["email"] and pedido["aguardando_aprovacao"] is True
    assert pedido["ativo"] is False and pedido["papel"] == "avaliador" and pedido["instituicoes"] == []
    assert pedido["solicitacao"] == PEDIDO["solicitacao"]

    # Aprovação: o administrador ativa e escolhe as instituições.
    r = client.patch(f"/api/usuarios/{pedido['id']}", json={"ativo": True, "instituicoes": [instituicao["id"]]},
                     headers=admin_h)
    assert r.status_code == 200 and r.json()["aguardando_aprovacao"] is False and r.json()["ativo"] is True
    h = login(client, PEDIDO["email"], SENHA_PROF)
    assert [a["id"] for a in client.get("/api/alunos", headers=h).json()] == [aluno["id"]]
    assert client.get("/api/usuarios", headers=h).status_code == 403  # avaliador, não administrador
    acoes = [i["acao"] for i in client.get("/api/admin/auditoria", headers=admin_h).json()["itens"]]
    assert "pedir_conta_professor" in acoes and "aprovar_professor" in acoes


def test_pedido_nao_escolhe_papel_nem_instituicoes(client, admin_h, instituicao):
    for extra in ({"papel": "admin"}, {"instituicoes": [instituicao["id"]]}, {"ativo": True}):
        assert client.post("/api/auth/cadastro-professor", json={**PEDIDO, **extra}).status_code == 422


def test_admin_recusa_pedido_e_os_dados_sao_apagados(client, app, admin_h):
    client.post("/api/auth/cadastro-professor", json=PEDIDO)
    pedido = client.get("/api/usuarios", headers=admin_h).json()[0]
    assert client.delete(f"/api/usuarios/{pedido['id']}", headers=admin_h).status_code == 204
    assert all(u["email"] != PEDIDO["email"] for u in client.get("/api/usuarios", headers=admin_h).json())
    assert _entrar(client).status_code == 401
    # contas já aprovadas não são apagadas por essa rota (desativar é o caminho)
    eu = client.get("/api/auth/me", headers=admin_h).json()
    assert client.delete(f"/api/usuarios/{eu['id']}", headers=admin_h).status_code == 400


def test_validacoes_do_pedido(client, admin_h):
    assert client.post("/api/auth/cadastro-professor", json={**PEDIDO, "senha": "fraca"}).status_code == 422
    assert client.post("/api/auth/cadastro-professor", json={**PEDIDO, "nome": "P4ula <b>"}).status_code == 422
    assert client.post("/api/auth/cadastro-professor", json={**PEDIDO, "solicitacao": ""}).status_code == 422
    r = client.post("/api/auth/cadastro-professor", json={**PEDIDO, "email": "admin@fitscore.example.com"})
    assert r.status_code == 409


def test_pedidos_em_massa_sao_barrados(client):
    for i in range(5):
        r = client.post("/api/auth/cadastro-professor", json={**PEDIDO, "email": f"p{i}@escola.example.com"})
        assert r.status_code == 201
    r = client.post("/api/auth/cadastro-professor", json={**PEDIDO, "email": "p9@escola.example.com"})
    assert r.status_code == 429


def test_professor_pendente_nao_acessa_nada_mesmo_com_conta_criada(client, app, admin_h, instituicao):
    client.post("/api/auth/cadastro-professor", json=PEDIDO)
    client.post("/api/alunos", json=dados_aluno(instituicao["id"]), headers=admin_h)
    # Mesmo que alguém tente "ativar" a conta pelo banco sem tirar a pendência, o banco recusa.
    with app.state.db.SessionLocal() as s:
        with pytest.raises(IntegrityError):
            s.execute(text("UPDATE usuarios SET ativo = 1 WHERE aguardando_aprovacao"))
            s.flush()


def test_reversao_da_migracao_nao_apaga_pedidos_pendentes(client, settings):
    client.post("/api/auth/cadastro-professor", json=PEDIDO)
    with pytest.raises(RuntimeError, match="aguardando"):
        migracoes.reverter(settings.database_url, "0003")
