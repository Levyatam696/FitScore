"""Banco de dados: migrações versionadas, integridade, persistência, histórico, isolamento e backup."""
from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, UTC
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import IntegrityError

from app import cli, migracoes
from app.config import get_settings
from app.database import Base, Database
from app.main import create_app
from app.models import Aluno, Avaliacao, Instituicao, Resultado, Usuario, UsuarioInstituicao
from app.services import backup
from conftest import SENHA, criar_usuario, dados_aluno, login

MEDIDAS = {"massa_corporal": 40.0, "estatura": 150.0, "envergadura": 152.0, "perimetro_cintura": 76.0}
DEMAIS_ITENS = ("sentar_alcancar", "abdominais", "corrida_6min", "salto_horizontal", "corrida_20m",
                "medicine_ball", "quadrado")


def _url(caminho: Path) -> str:
    return f"sqlite:///{caminho.as_posix()}"


def _diferencas(url: str) -> list:
    engine = create_engine(url)
    try:
        with engine.connect() as c:
            return compare_metadata(MigrationContext.configure(c, opts={"compare_type": True}), Base.metadata)
    finally:
        engine.dispose()


def _avaliacao(client, h, aluno_id, data="2025-05-09", **extra):
    corpo = {"aluno_id": aluno_id, "data_avaliacao": data, "resultados": {}, "nao_realizados": {}}
    corpo.update(extra)
    r = client.post("/api/avaliacoes", json=corpo, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


# ------------------------------------------------------------------ migrações
def test_migracoes_criam_exatamente_o_esquema_do_modelo(tmp_path):
    url = _url(tmp_path / "novo.db")
    assert migracoes.atualizar_banco(url) == migracoes.revisao_mais_recente(url)
    assert _diferencas(url) == []  # migrações e modelos não divergem
    assert migracoes.situacao(url)["atual"] == migracoes.revisao_mais_recente(url)
    assert migracoes.atualizar_banco(url)  # idempotente


def test_migracao_pode_ser_revertida_e_reaplicada(tmp_path):
    url = _url(tmp_path / "ciclo.db")
    migracoes.atualizar_banco(url)
    migracoes.reverter(url, "0001")
    assert migracoes.situacao(url)["atual"] == "0001"
    migracoes.atualizar_banco(url)
    assert _diferencas(url) == []


def _banco_legado(caminho: Path) -> str:
    """Banco como as versões anteriores criavam (create_all, sem alembic_version), com dados."""
    url = _url(caminho)
    command.upgrade(migracoes.configuracao(url), "0001")
    with sqlite3.connect(caminho) as c:
        c.execute("DROP TABLE alembic_version")
        agora = "2025-01-01 10:00:00.000000"
        c.execute("INSERT INTO usuarios VALUES ('u1','Admin Legado','adm@fitscore.example.com','x','admin',1,0,0,NULL,NULL,?,?)",
                  (agora, agora))
        c.execute("INSERT INTO instituicoes (id,nome,tipo,versao,seq,criado_em,atualizado_em) VALUES ('i1','Escola Legada','escola',1,1,?,?)",
                  (agora, agora))
        c.execute(
            "INSERT INTO alunos (id,instituicao_id,nome,sexo,data_nascimento,turma,matricula,possui_deficiencia,"
            "praticas_esportivas,ativo,versao,seq,criado_em,atualizado_em) "
            "VALUES ('a1','i1','Aluna Legada','F','2014-05-10','A','M1',0,'[]',1,1,2,?,?)", (agora, agora))
        c.execute(
            "INSERT INTO avaliacoes (id,aluno_id,avaliador_id,data_avaliacao,tabela_referencia,versao,seq,criado_em,atualizado_em) "
            "VALUES ('v1','a1','u1','2025-05-09','proesp-br-2021',1,3,?,?)", (agora, agora))
        for item, valor in MEDIDAS.items():
            c.execute("INSERT INTO resultados (avaliacao_id,item,valor,nao_realizado) VALUES ('v1',?,?,0)", (item, valor))
        c.execute("INSERT INTO resultados (avaliacao_id,item,valor,nao_realizado,motivo) VALUES ('v1','quadrado',NULL,1,'chuva')")
    return url


def test_banco_legado_e_migrado_preservando_os_dados(tmp_path, settings):
    caminho = tmp_path / "teste.db"  # mesmo arquivo usado pela fixture settings
    _banco_legado(caminho)
    assert migracoes.situacao(settings.database_url)["legado"] is True

    app = create_app(settings)
    with TestClient(app) as client:  # a inicialização migra e preenche os derivados
        assert migracoes.situacao(settings.database_url)["atual"] == migracoes.revisao_mais_recente(settings.database_url)
        assert _diferencas(settings.database_url) == []
        with app.state.db.SessionLocal() as s:
            av = s.get(Avaliacao, "v1")
            assert av.aluno.nome == "Aluna Legada"
            assert av.idade_na_avaliacao == 10 and av.status == "em_andamento"
            linhas = {r.item: r for r in av.resultados}
            assert linhas["massa_corporal"].valor == 40.0 and linhas["massa_corporal"].unidade == "kg"
            assert linhas["quadrado"].nao_realizado and linhas["quadrado"].motivo == "chuva"
            assert linhas["imc"].origem == "calculado" and linhas["imc"].valor == 17.8
            assert linhas["rce"].valor == 0.51 and linhas["rce"].zona_saude == "risco"
        h = {"Authorization": "Bearer x"}
        assert client.get("/api/alunos", headers=h).status_code == 401  # API funcionando sobre o banco migrado
    assert list(settings.backup_dir.glob("pre-migracao-*.db")), "deveria guardar cópia antes de migrar"


def test_migracao_recusa_dados_que_violariam_restricoes_sem_alterar_nada(tmp_path):
    caminho = tmp_path / "dup.db"
    url = _banco_legado(caminho)
    with sqlite3.connect(caminho) as c:  # segunda aluna ativa com a mesma matrícula na mesma escola
        c.execute(
            "INSERT INTO alunos (id,instituicao_id,nome,sexo,data_nascimento,matricula,possui_deficiencia,"
            "praticas_esportivas,ativo,versao,seq,criado_em,atualizado_em) "
            "VALUES ('a2','i1','Outra Aluna','F','2013-01-01','M1',0,'[]',1,1,4,'2025-01-01','2025-01-01')")
    with pytest.raises(RuntimeError, match="matrícula"):
        migracoes.atualizar_banco(url)
    estado = migracoes.situacao(url)
    assert estado["atual"] == "0001"  # transação desfeita: continua na revisão anterior
    with sqlite3.connect(caminho) as c:
        colunas = {r[1] for r in c.execute("PRAGMA table_info(instituicoes)")}
        assert "codigo" not in colunas and c.execute("SELECT COUNT(*) FROM alunos").fetchone()[0] == 2


# ------------------------------------------------------------------ persistência
def test_dados_persistem_apos_reiniciar_o_aplicativo(settings):
    app1 = create_app(settings)
    with TestClient(app1) as c1:
        criar_usuario(app1, "admin@fitscore.example.com", "admin")
        h = login(c1, "admin@fitscore.example.com")
        inst = c1.post("/api/instituicoes", json={"nome": "Escola Persistente", "codigo": "12345678"}, headers=h).json()
        aluno = c1.post("/api/alunos", json=dados_aluno(inst["id"]), headers=h).json()
        av = _avaliacao(c1, h, aluno["id"], resultados=MEDIDAS)

    app2 = create_app(settings)  # novo processo: nova engine, mesmo arquivo
    with TestClient(app2) as c2:
        h = login(c2, "admin@fitscore.example.com", SENHA)
        assert c2.get(f"/api/instituicoes/{inst['id']}", headers=h).json()["codigo"] == "12345678"
        assert c2.get(f"/api/alunos/{aluno['id']}", headers=h).json()["nome"] == "Maria Teste"
        gravado = c2.get(f"/api/avaliacoes/{av['id']}", headers=h).json()
        assert gravado["resultados"] == MEDIDAS and gravado["versao"] == 1


# ------------------------------------------------------------------ integridade
def test_restricoes_do_banco_recusam_dados_invalidos(app, client, instituicao, aluno):
    casos = [
        ("sexo fora de M/F", lambda s: s.execute(text("UPDATE alunos SET sexo = 'X'"))),
        ("papel desconhecido", lambda s: s.execute(text("UPDATE usuarios SET papel = 'root'"))),
        ("chave estrangeira", lambda s: s.execute(text("UPDATE alunos SET instituicao_id = 'nao-existe'"))),
        ("instituição com alunos (RESTRICT)", lambda s: s.execute(text("DELETE FROM instituicoes"))),
        ("e-mail repetido", lambda s: s.add(Usuario(nome="Dup", email="admin@fitscore.example.com", senha_hash="x"))),
        ("tipo de instituição", lambda s: s.execute(text("UPDATE instituicoes SET tipo = 'banco'"))),
    ]
    for _nome, operacao in casos:
        with app.state.db.SessionLocal() as s:
            with pytest.raises(IntegrityError):
                operacao(s)
                s.flush()
            s.rollback()

    av_id = _avaliacao(client, {"Authorization": login(client, "admin@fitscore.example.com")["Authorization"]},
                       aluno["id"], resultados={"estatura": 150.0})["id"]
    for sql in ("UPDATE resultados SET nao_realizado = 1",  # não realizado com valor
                "UPDATE resultados SET valor = NULL",  # registrado sem valor
                "UPDATE resultados SET origem = 'inventado'",
                "UPDATE avaliacoes SET status = 'aprovada'",
                f"UPDATE avaliacoes SET idade_na_avaliacao = 500 WHERE id = '{av_id}'"):  # noqa: S608 (id gerado no teste)
        with app.state.db.SessionLocal() as s:
            with pytest.raises(IntegrityError):
                s.execute(text(sql))
            s.rollback()


def test_codigo_da_instituicao_e_matricula_nao_se_repetem(client, admin_h):
    a = client.post("/api/instituicoes", json={"nome": "Escola A", "codigo": "27012345", "cep": "57000000",
                                               "endereco": "Rua Um, 10", "responsavel": "Diretora Exemplo",
                                               "telefone": "(82) 3333-4444", "email_contato": "Contato@Escola.example.com"},
                    headers=admin_h)
    assert a.status_code == 201, a.text
    inst = a.json()
    assert inst["cep"] == "57000-000" and inst["email_contato"] == "contato@escola.example.com"
    r = client.post("/api/instituicoes", json={"nome": "Escola B", "codigo": "27012345"}, headers=admin_h)
    assert r.status_code == 422 and "código" in r.json()["detail"]
    for invalido in ({"cep": "123"}, {"telefone": "abc"}, {"email_contato": "nao-e-email"}, {"codigo": "<script>"}):
        assert client.post("/api/instituicoes", json={"nome": "Escola C", **invalido}, headers=admin_h).status_code == 422

    assert client.post("/api/alunos", json=dados_aluno(inst["id"], matricula="2025-001"), headers=admin_h).status_code == 201
    r = client.post("/api/alunos", json=dados_aluno(inst["id"], nome="Outra Aluna", matricula="2025-001"), headers=admin_h)
    assert r.status_code == 422 and "matrícula" in r.json()["detail"]
    outra = client.post("/api/instituicoes", json={"nome": "Escola D"}, headers=admin_h).json()
    assert client.post("/api/alunos", json=dados_aluno(outra["id"], matricula="2025-001"), headers=admin_h).status_code == 201

    # Código de instituição excluída pode ser reutilizado (unicidade só entre as ativas).
    vazia = client.post("/api/instituicoes", json={"nome": "Escola E", "codigo": "99999999"}, headers=admin_h).json()
    assert client.delete(f"/api/instituicoes/{vazia['id']}", headers=admin_h).status_code == 204
    assert client.post("/api/instituicoes", json={"nome": "Escola F", "codigo": "99999999"}, headers=admin_h).status_code == 201


def test_violacao_de_integridade_vira_resposta_409(app, client, admin_h, instituicao, monkeypatch):
    """Se a verificação do serviço for contornada (ex.: corrida entre dois pedidos), o banco recusa."""
    from app.services import registros

    client.post("/api/alunos", json=dados_aluno(instituicao["id"], matricula="X1"), headers=admin_h)
    monkeypatch.setattr(registros, "matricula_em_uso", lambda *a: False)  # simula a checagem prévia falhando
    r = client.post("/api/alunos", json=dados_aluno(instituicao["id"], nome="Outra Aluna", matricula="X1"), headers=admin_h)
    assert r.status_code == 409 and "Nada foi gravado" in r.json()["detail"]
    with app.state.db.SessionLocal() as s:
        assert s.scalar(select(Aluno.id).where(Aluno.nome == "Outra Aluna")) is None


# ------------------------------------------------------------------ resultados gravados
def test_resultados_gravados_com_unidade_origem_e_classificacao_do_momento(client, admin_h, aluno):
    av = _avaliacao(client, admin_h, aluno["id"], resultados={**MEDIDAS, "corrida_6min": 935},
                    nao_realizados={"quadrado": "piso molhado"})
    assert av["idade_na_avaliacao"] == 10 and av["status"] == "em_andamento"
    assert "imc" not in av["resultados"]  # contrato de sincronização: só o que foi medido

    gravados = client.get(f"/api/avaliacoes/{av['id']}/resultados", headers=admin_h).json()
    linhas = {r["item"]: r for r in gravados["resultados"]}
    assert linhas["imc"] == {**linhas["imc"], "valor": 17.8, "unidade": "kg/m²", "origem": "calculado",
                             "zona_saude": "saudavel", "tabela_referencia": "proesp-br-2021"}
    assert linhas["rce"]["valor"] == 0.51 and linhas["rce"]["zona_saude"] == "risco" and linhas["rce"]["unidade"] is None
    assert linhas["corrida_6min"]["categoria_desempenho"] == "muito_bom" and linhas["corrida_6min"]["unidade"] == "m"
    assert linhas["quadrado"]["nao_realizado"] and linhas["quadrado"]["valor"] is None
    assert linhas["estatura"]["zona_saude"] is None and linhas["estatura"]["tabela_referencia"] is None
    assert all(r["registrado_em"] for r in gravados["resultados"])

    # Completar a avaliação muda o status; retirar a cintura remove a RCE gravada.
    resultados = {k: v for k, v in {**av["resultados"], "sentar_alcancar": 30.0, "abdominais": 28,
                                    "salto_horizontal": 130.0, "corrida_20m": 4.1, "medicine_ball": 230.0}.items()
                  if k != "perimetro_cintura"}
    r = client.put(f"/api/avaliacoes/{av['id']}?versao_base=1", headers=admin_h, json={
        "aluno_id": aluno["id"], "data_avaliacao": "2025-05-09", "resultados": resultados,
        "nao_realizados": {"quadrado": "piso molhado", "perimetro_cintura": "aluna recusou"},
    })
    assert r.status_code == 200 and r.json()["status"] == "concluida"
    linhas = {x["item"]: x for x in client.get(f"/api/avaliacoes/{av['id']}/resultados", headers=admin_h).json()["resultados"]}
    assert "rce" not in linhas and linhas["imc"]["valor"] == 17.8
    assert linhas["massa_corporal"]["registrado_em"] == linhas["massa_corporal"]["atualizado_em"]  # valor não mudou


def test_alterar_nascimento_atualiza_idade_gravada_sem_mudar_versao(client, admin_h, aluno):
    av = _avaliacao(client, admin_h, aluno["id"], resultados=MEDIDAS)
    assert av["idade_na_avaliacao"] == 10
    r = client.put(f"/api/alunos/{aluno['id']}?versao_base=1", headers=admin_h,
                   json=dados_aluno(aluno["instituicao_id"], data_nascimento="2013-05-10"))
    assert r.status_code == 200, r.text
    depois = client.get(f"/api/avaliacoes/{av['id']}", headers=admin_h).json()
    assert depois["idade_na_avaliacao"] == 11 and depois["versao"] == 1 and depois["seq"] > av["seq"]


def test_campos_derivados_enviados_pelo_cliente_sao_ignorados(client, admin_h, aluno):
    av = _avaliacao(client, admin_h, aluno["id"], resultados=MEDIDAS, idade_na_avaliacao=99, status="concluida")
    assert av["idade_na_avaliacao"] == 10 and av["status"] == "em_andamento"


# ------------------------------------------------------------------ histórico, consultas e isolamento
def test_consulta_de_resultados_por_turma_item_periodo_e_escopo(app, client, admin_h):
    escola_a = client.post("/api/instituicoes", json={"nome": "Escola A"}, headers=admin_h).json()
    escola_b = client.post("/api/instituicoes", json={"nome": "Escola B"}, headers=admin_h).json()
    a1 = client.post("/api/alunos", json=dados_aluno(escola_a["id"], nome="Ana Turma A", turma="A"), headers=admin_h).json()
    a2 = client.post("/api/alunos", json=dados_aluno(escola_a["id"], nome="Bia Turma B", turma="B"), headers=admin_h).json()
    b1 = client.post("/api/alunos", json=dados_aluno(escola_b["id"], nome="Caio Outra Escola", sexo="M"), headers=admin_h).json()
    for aluno_id in (a1["id"], a2["id"], b1["id"]):
        _avaliacao(client, admin_h, aluno_id, data="2024-05-09", resultados={"corrida_6min": 800})
        _avaliacao(client, admin_h, aluno_id, data="2025-05-09", resultados={"corrida_6min": 900, **MEDIDAS})

    # Histórico de um aluno num teste, em ordem cronológica, com a classificação de cada data.
    hist = client.get("/api/resultados", params={"aluno_id": a1["id"], "item": "corrida_6min"}, headers=admin_h).json()
    assert [(r["data_avaliacao"], r["valor"]) for r in hist["resultados"]] == [("2024-05-09", 800.0), ("2025-05-09", 900.0)]
    assert [r["idade_na_avaliacao"] for r in hist["resultados"]] == [9, 10]
    assert all(r["categoria_desempenho"] for r in hist["resultados"])

    turma_a = client.get("/api/resultados", params={"instituicao_id": escola_a["id"], "turma": "A", "item": "imc"},
                         headers=admin_h).json()["resultados"]
    assert [r["aluno_nome"] for r in turma_a] == ["Ana Turma A"]
    periodo = client.get("/api/resultados", params={"desde": "2025-01-01", "ate": "2025-12-31", "item": "corrida_6min"},
                         headers=admin_h).json()["resultados"]
    assert len(periodo) == 3 and {r["data_avaliacao"] for r in periodo} == {"2025-05-09"}
    assert client.get("/api/resultados", params={"desde": "2025-02-01", "ate": "2025-01-01"}, headers=admin_h).status_code == 422
    avs = client.get("/api/avaliacoes", params={"turma": "B", "status": "em_andamento"}, headers=admin_h).json()
    assert {a["aluno_id"] for a in avs} == {a2["id"]}

    # Avaliador vinculado só à Escola A não vê nada da Escola B, nem filtrando por ela.
    prof_id = criar_usuario(app, "prof@fitscore.example.com")
    with app.state.db.SessionLocal() as s:
        s.add(UsuarioInstituicao(usuario_id=prof_id, instituicao_id=escola_a["id"]))
        s.commit()
    h = login(client, "prof@fitscore.example.com")
    todos = client.get("/api/resultados", headers=h).json()["resultados"]
    assert todos and {r["instituicao_id"] for r in todos} == {escola_a["id"]}
    assert client.get("/api/resultados", params={"instituicao_id": escola_b["id"]}, headers=h).json()["resultados"] == []
    assert client.get("/api/resultados", params={"aluno_id": b1["id"]}, headers=h).json()["resultados"] == []
    av_b = client.get("/api/avaliacoes", params={"aluno_id": b1["id"]}, headers=admin_h).json()[0]
    assert client.get(f"/api/avaliacoes/{av_b['id']}/resultados", headers=h).status_code in (403, 404)
    assert client.get("/api/resultados").status_code == 401  # nada de dados pessoais sem autenticação


def test_avaliacoes_antigas_sao_preservadas(client, admin_h, aluno):
    v1 = _avaliacao(client, admin_h, aluno["id"], data="2024-05-09", resultados={"estatura": 140.0})
    _avaliacao(client, admin_h, aluno["id"], data="2025-05-09", resultados={"estatura": 150.0})
    assert client.get(f"/api/avaliacoes/{v1['id']}", headers=admin_h).json()["resultados"] == {"estatura": 140.0}
    evol = client.get(f"/api/alunos/{aluno['id']}/evolucao", headers=admin_h).json()
    assert [p["valor"] for p in evol["series"]["estatura"]] == [140.0, 150.0]


# ------------------------------------------------------------------ usuários
def test_ultimo_acesso_e_data_de_criacao_do_usuario(app, client, admin_h):
    eu = client.get("/api/auth/me", headers=admin_h)
    assert eu.status_code == 200 and eu.json()["criado_em"] and eu.json()["ultimo_acesso"], eu.text
    with app.state.db.SessionLocal() as s:
        u = s.scalar(select(Usuario).where(Usuario.email == "admin@fitscore.example.com"))
        assert u.ultimo_acesso is not None and u.criado_em is not None
        u.ultimo_acesso = datetime.now(UTC) - timedelta(hours=1)
        s.commit()
    client.get("/api/instituicoes", headers=admin_h)
    with app.state.db.SessionLocal() as s:
        u = s.scalar(select(Usuario).where(Usuario.email == "admin@fitscore.example.com"))
        assert datetime.now(UTC) - u.ultimo_acesso.replace(tzinfo=UTC) < timedelta(minutes=1)


# ------------------------------------------------------------------ backup e restauração
def test_backup_e_restauracao(app, client, admin_h, settings, instituicao):
    copia = backup.criar(settings.database_url, settings.backup_dir, 5)
    depois = client.post("/api/instituicoes", json={"nome": "Criada Depois Do Backup"}, headers=admin_h).json()
    cursor_do_aparelho = client.get("/api/sync/pull", params={"desde": 0}, headers=admin_h).json()["cursor"]
    app.state.db.engine.dispose()

    with pytest.raises(RuntimeError, match="não encontrado"):
        backup.restaurar(settings.database_url, settings.backup_dir / "nao-existe.db", settings.backup_dir)
    lixo = settings.backup_dir / "lixo.db"
    lixo.write_bytes(b"isto nao e um banco")
    with pytest.raises(RuntimeError, match="SQLite"):
        backup.restaurar(settings.database_url, lixo, settings.backup_dir)

    seguranca = backup.restaurar(settings.database_url, copia, settings.backup_dir)
    assert seguranca is not None and seguranca.exists()
    nomes = {i["nome"] for i in client.get("/api/instituicoes", headers=admin_h).json()}
    assert nomes == {"Escola Teste"}
    with sqlite3.connect(seguranca) as c:  # a cópia de segurança guarda o estado anterior à restauração
        assert c.execute("SELECT COUNT(*) FROM instituicoes WHERE nome = 'Criada Depois Do Backup'").fetchone()[0] == 1

    # Um aparelho que já tinha sincronizado converge para o estado restaurado a partir do seu cursor antigo.
    p = client.get("/api/sync/pull", params={"desde": cursor_do_aparelho}, headers=admin_h).json()
    assert [i["id"] for i in p["instituicoes"]] == [instituicao["id"]]
    assert {"entidade": "instituicao", "id": depois["id"]} in p["eliminacoes"]
    novo = client.post("/api/instituicoes", json={"nome": "Criada Após Restaurar"}, headers=admin_h).json()
    assert novo["seq"] > p["cursor"] > cursor_do_aparelho  # alterações novas continuam chegando


def test_cli_de_banco(tmp_path, monkeypatch):
    monkeypatch.setenv("FITSCORE_DATABASE_URL", _url(tmp_path / "cli.db"))
    monkeypatch.setenv("FITSCORE_BACKUP_DIR", str(tmp_path / "backups"))
    get_settings.cache_clear()
    try:
        assert cli.main(["migrar"]) == 0
        assert cli.main(["situacao"]) == 0
        assert cli.main(["criar-admin", "--email", "adm@fitscore.example.com", "--nome", "Adm Teste", "--senha", "SenhaForte123"]) == 0
        assert cli.main(["demo"]) == 0
        assert cli.main(["recalcular"]) == 0
        assert cli.main(["backup"]) == 0
        assert cli.main(["backups"]) == 0
        copia = next((tmp_path / "backups").glob("fitscore-*.db"))
        assert cli.main(["restaurar", str(copia)]) == 1  # exige --confirmar
        assert cli.main(["restaurar", str(copia), "--confirmar"]) == 0
        assert cli.main(["restaurar", str(tmp_path / "nao-existe.db"), "--confirmar"]) == 1
        db = Database(get_settings().database_url)
        with db.SessionLocal() as s:
            assert s.scalar(select(Instituicao.nome)).startswith(cli.PREFIXO_DEMO)
            assert s.scalar(select(Resultado.id).where(Resultado.origem == "calculado")) is not None
            assert s.scalar(select(Avaliacao.id).where(Avaliacao.status.is_(None))) is None
        db.engine.dispose()
    finally:
        get_settings.cache_clear()
