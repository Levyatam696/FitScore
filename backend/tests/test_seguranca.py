"""Autenticação, autorização, proteção de dados e auditoria."""
from __future__ import annotations

from app.models import RegistroAuditoria
from conftest import SENHA, criar_usuario, dados_aluno, login


def test_login_e_perfil(client, app):
    criar_usuario(app, "prof@fitscore.example.com", nome="Professora Ana")
    r = client.post("/api/auth/login", json={"email": "PROF@fitscore.example.com", "senha": SENHA})
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["usuario"]["papel"] == "avaliador" and "senha_hash" not in corpo["usuario"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {corpo['access_token']}"})
    assert me.json()["nome"] == "Professora Ana"


def test_credenciais_invalidas_nao_revelam_se_email_existe(client, app):
    criar_usuario(app, "prof@fitscore.example.com")
    a = client.post("/api/auth/login", json={"email": "prof@fitscore.example.com", "senha": "errada"})
    b = client.post("/api/auth/login", json={"email": "ninguem@fitscore.example.com", "senha": "errada"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()


def test_bloqueio_apos_tentativas(client, app):
    criar_usuario(app, "prof@fitscore.example.com")
    for _ in range(3):  # login_max_tentativas=3 na configuração de teste
        assert client.post("/api/auth/login", json={"email": "prof@fitscore.example.com", "senha": "errada"}).status_code == 401
    r = client.post("/api/auth/login", json={"email": "prof@fitscore.example.com", "senha": SENHA})
    assert r.status_code == 429


def test_conta_inativa(client, app):
    criar_usuario(app, "inativo@fitscore.example.com", ativo=False)
    r = client.post("/api/auth/login", json={"email": "inativo@fitscore.example.com", "senha": SENHA})
    assert r.status_code == 403 and "inativa" in r.json()["detail"]


def test_requisicoes_sem_token_ou_com_token_invalido(client):
    assert client.get("/api/alunos").status_code == 401
    assert client.get("/api/alunos", headers={"Authorization": "Bearer abc.def.ghi"}).status_code == 401


def test_troca_de_senha_invalida_sessoes_antigas(client, app):
    criar_usuario(app, "prof@fitscore.example.com")
    h = login(client, "prof@fitscore.example.com")
    r = client.post("/api/auth/trocar-senha", json={"senha_atual": SENHA, "nova_senha": "curta"}, headers=h)
    assert r.status_code == 422
    r = client.post("/api/auth/trocar-senha", json={"senha_atual": SENHA, "nova_senha": "NovaSenhaSegura9"}, headers=h)
    assert r.status_code == 204
    assert client.get("/api/auth/me", headers=h).status_code == 401
    login(client, "prof@fitscore.example.com", "NovaSenhaSegura9")


def test_rotas_administrativas_exigem_admin(client, app, admin_h):
    criar_usuario(app, "prof@fitscore.example.com")
    h = login(client, "prof@fitscore.example.com")
    for metodo, rota in (("get", "/api/usuarios"), ("get", "/api/admin/auditoria"), ("get", "/api/admin/sistema"),
                         ("post", "/api/admin/backups")):
        assert getattr(client, metodo)(rota, headers=h).status_code == 403, rota


def test_gestao_de_usuarios(client, admin_h, instituicao):
    r = client.post("/api/usuarios", json={"nome": "Novo Prof", "email": "novo@fitscore.example.com", "senha": "fraca",
                                           "papel": "avaliador"}, headers=admin_h)
    assert r.status_code == 422
    r = client.post("/api/usuarios", json={"nome": "Novo Prof", "email": "novo@fitscore.example.com", "senha": "SenhaBoa12345",
                                           "instituicoes": [instituicao["id"]]}, headers=admin_h)
    assert r.status_code == 201
    novo = r.json()
    assert novo["instituicoes"] == [instituicao["id"]]
    h = login(client, "novo@fitscore.example.com", "SenhaBoa12345")
    assert len(client.get("/api/instituicoes", headers=h).json()) == 1
    # desativar encerra a sessão imediatamente
    assert client.patch(f"/api/usuarios/{novo['id']}", json={"ativo": False}, headers=admin_h).status_code == 200
    assert client.get("/api/auth/me", headers=h).status_code == 401
    assert client.post("/api/usuarios", json={"nome": "Dup", "email": "NOVO@fitscore.example.com", "senha": "SenhaBoa12345"},
                       headers=admin_h).status_code == 409


def test_cabecalhos_de_seguranca(client, admin_h):
    r = client.get("/api/instituicoes", headers=admin_h)
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert "default-src 'self'" in r.headers["content-security-policy"]
    assert r.headers["cache-control"] == "no-store"


def test_auditoria_registra_alteracoes_sem_dados_pessoais(client, app, admin_h, instituicao):
    aluno = client.post("/api/alunos", json=dados_aluno(instituicao["id"], nome="Joana Sigilosa"), headers=admin_h).json()
    client.put(f"/api/alunos/{aluno['id']}?versao_base=1",
               json=dados_aluno(instituicao["id"], nome="Joana Sigilosa", turma="B"), headers=admin_h)
    with app.state.db.SessionLocal() as s:
        registros = s.query(RegistroAuditoria).filter_by(entidade="aluno").all()
    assert [r.acao for r in registros] == ["criar", "editar"]
    assert registros[1].detalhes == {"campos": ["turma"]}
    assert "Joana" not in str([r.detalhes for r in registros])
    pagina = client.get("/api/admin/auditoria", headers=admin_h).json()
    assert pagina["itens"][0]["acao"] == "editar"


def test_backup_sqlite(client, admin_h, settings):
    r = client.post("/api/admin/backups", headers=admin_h)
    assert r.status_code == 201
    assert (settings.backup_dir / r.json()["arquivo"]).exists()
    info = client.get("/api/admin/sistema", headers=admin_h).json()
    assert info["backups"][0]["arquivo"] == r.json()["arquivo"]
    assert info["referencia"]["fonte"]["isbn"] == "978-65-86232-70-7"


def test_referencias_publicas_com_etag(client):
    r = client.get("/api/referencias")
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["tabela"]["id"] == "proesp-br-2021" and "corrida_20m" in corpo["catalogo"]["itens"]
    r2 = client.get("/api/referencias", headers={"If-None-Match": r.headers["etag"]})
    assert r2.status_code == 304


def test_segredo_do_proxy_bloqueia_acesso_direto(settings):
    from fastapi.testclient import TestClient

    from app.main import create_app

    settings.proxy_segredo = "segredo-do-worker-" + "y" * 30
    app = create_app(settings)
    with TestClient(app) as c:
        criar_usuario(app, "prof@fitscore.example.com")
        corpo = {"email": "prof@fitscore.example.com", "senha": SENHA}
        assert c.get("/api/saude").status_code == 200  # verificação de disponibilidade do provedor continua livre
        assert c.post("/api/auth/login", json=corpo).status_code == 403
        assert c.post("/api/auth/login", json=corpo, headers={"X-FitScore-Proxy": "errado"}).status_code == 403
        ok = c.post("/api/auth/login", json=corpo, headers={"X-FitScore-Proxy": settings.proxy_segredo})
        assert ok.status_code == 200
