from __future__ import annotations

import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.models import Usuario
from app.security import hash_senha

RAIZ = Path(__file__).resolve().parents[2]
SENHA = "SenhaForte123"


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        ambiente="teste",
        database_url=f"sqlite:///{(tmp_path / 'teste.db').as_posix()}",
        secret_key="chave-de-teste-" + "x" * 40,
        reference_dir=RAIZ / "reference",
        frontend_dist=tmp_path / "sem-frontend",
        backup_dir=tmp_path / "backups",
        login_max_tentativas=3,
    )


@pytest.fixture
def app(settings: Settings):
    return create_app(settings)


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c


def criar_usuario(app, email: str, papel: str = "avaliador", ativo: bool = True, nome: str = "Usuário Teste") -> str:
    with app.state.db.SessionLocal() as s:
        u = Usuario(nome=nome, email=email, senha_hash=hash_senha(SENHA), papel=papel, ativo=ativo)
        s.add(u)
        s.commit()
        return u.id


def login(client: TestClient, email: str, senha: str = SENHA) -> dict[str, str]:
    r = client.post("/api/auth/login", json={"email": email, "senha": senha})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def admin_h(client, app) -> dict[str, str]:
    criar_usuario(app, "admin@fitscore.example.com", "admin", nome="Admin Teste")
    return login(client, "admin@fitscore.example.com")


@pytest.fixture
def instituicao(client, admin_h) -> dict:
    r = client.post("/api/instituicoes", json={"nome": "Escola Teste", "tipo": "escola", "uf": "AL"}, headers=admin_h)
    assert r.status_code == 201, r.text
    return r.json()


def dados_aluno(instituicao_id: str, **extra) -> dict:
    base = {
        "instituicao_id": instituicao_id, "nome": "Maria Teste", "sexo": "F", "data_nascimento": "2014-05-10",
        "serie": "5º ano", "turma": "A",
    }
    base.update(extra)
    return base


@pytest.fixture
def aluno(client, admin_h, instituicao) -> dict:
    r = client.post("/api/alunos", json=dados_aluno(instituicao["id"]), headers=admin_h)
    assert r.status_code == 201, r.text
    return r.json()


def uid() -> str:
    return str(uuid.uuid4())
