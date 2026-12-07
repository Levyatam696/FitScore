"""Público geral: conta de uso individual/profissional com organização própria, isolamento entre
organizações, novos tipos de organização, protocolos por avaliação gravados no banco e migração 0005."""
from __future__ import annotations

import pytest
from sqlalchemy import select

from app import migracoes
from app.models import Avaliacao, Instituicao
from conftest import dados_aluno, login

SENHA = "SenhaPersonal2026"
CONTA = {"nome": "Rafa Personal", "email": "rafa@studio.example.com", "senha": SENHA,
         "organizacao_nome": "Studio Rafa", "organizacao_tipo": "assessoria"}


def _criar_conta(client, **extra):
    r = client.post("/api/auth/cadastro-profissional", json={**CONTA, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def test_profissional_cria_conta_e_organizacao_e_ja_trabalha(client, admin_h, instituicao, aluno):
    conta = _criar_conta(client)
    h = {"Authorization": f"Bearer {conta['access_token']}"}
    u = conta["usuario"]
    assert u["papel"] == "avaliador" and u["ativo"] is True and len(u["instituicoes"]) == 1
    orgs = client.get("/api/instituicoes", headers=h).json()
    assert [(o["nome"], o["tipo"]) for o in orgs] == [("Studio Rafa", "assessoria")]  # só a própria
    # cadastra um cliente adulto e avalia com o protocolo de adultos
    cliente = client.post("/api/alunos", json=dados_aluno(orgs[0]["id"], nome="Carlos Cliente", sexo="M",
                                                          data_nascimento="1980-02-02", serie=None, turma=None),
                          headers=h)
    assert cliente.status_code == 201, cliente.text
    r = client.post("/api/avaliacoes", headers=h, json={
        "aluno_id": cliente.json()["id"], "data_avaliacao": "2025-06-10",
        "resultados": {"massa_corporal": 82.0, "estatura": 178.0, "perimetro_cintura": 99.0}})
    assert r.status_code == 201, r.text
    assert r.json()["tabela_referencia"] == "adultos-oms"  # sugerido pela idade
    assert r.json()["processado"]["itens"]["perimetro_cintura"]["faixa"]["status"] == "risco_aumentado"
    # não enxerga a escola nem os alunos dela; a escola também não o enxerga
    assert all(a["id"] != aluno["id"] for a in client.get("/api/alunos", headers=h).json())
    assert client.get(f"/api/alunos/{aluno['id']}", headers=h).status_code in (403, 404)
    pull = client.get("/api/sync/pull", params={"desde": 0}, headers=h)
    if pull.status_code == 200:
        ids_inst = {i["id"] for i in pull.json().get("instituicoes", [])}
        assert instituicao["id"] not in ids_inst
    # o login funciona normalmente depois
    assert login(client, CONTA["email"], SENHA)
    acoes = [i["acao"] for i in client.get("/api/admin/auditoria", headers=admin_h).json()["itens"]]
    assert "criar_conta_profissional" in acoes


def test_dois_profissionais_nao_veem_os_dados_um_do_outro(client):
    a = _criar_conta(client)
    b = _criar_conta(client, email="bia@clinica.example.com", organizacao_nome="Clínica Bia", organizacao_tipo="clinica")
    ha = {"Authorization": f"Bearer {a['access_token']}"}
    hb = {"Authorization": f"Bearer {b['access_token']}"}
    org_a = a["usuario"]["instituicoes"][0]
    pessoa = client.post("/api/alunos", json=dados_aluno(org_a, nome="Pessoa Privada"), headers=ha).json()
    assert client.get("/api/alunos", headers=hb).json() == []
    assert client.get(f"/api/alunos/{pessoa['id']}", headers=hb).status_code in (403, 404)
    # tentar cadastrar alguém na organização do outro é recusado
    r = client.post("/api/alunos", json=dados_aluno(org_a, nome="Intrusa Teste"), headers=hb)
    assert r.status_code in (403, 404)


def test_cadastro_profissional_nao_escolhe_papel_nem_organizacao_alheia(client, instituicao):
    for extra in ({"papel": "admin"}, {"instituicoes": [instituicao["id"]]}, {"organizacao_tipo": "hospital"}):
        assert client.post("/api/auth/cadastro-profissional", json={**CONTA, **extra}).status_code == 422
    assert client.post("/api/auth/cadastro-profissional", json={**CONTA, "senha": "fraca"}).status_code == 422
    r = client.post("/api/auth/cadastro-profissional", json={**CONTA, "email": "admin@fitscore.example.com"})
    assert r.status_code == 409


def test_cadastros_profissionais_em_massa_sao_barrados(client):
    for i in range(5):
        r = client.post("/api/auth/cadastro-profissional", json={**CONTA, "email": f"p{i}@x.example.com"})
        assert r.status_code == 201
    assert client.post("/api/auth/cadastro-profissional", json={**CONTA, "email": "p9@x.example.com"}).status_code == 429


@pytest.mark.parametrize("tipo", ["academia", "assessoria", "clinica", "universidade", "equipe", "pessoal", "escola"])
def test_novos_tipos_de_organizacao(client, admin_h, tipo):
    r = client.post("/api/instituicoes", json={"nome": f"Organização {tipo}", "tipo": tipo}, headers=admin_h)
    assert r.status_code == 201, r.text


def test_protocolo_e_classificacao_por_faixa_gravados_no_banco(client, app, admin_h, instituicao):
    adulto = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento="1990-01-01"),
                         headers=admin_h).json()
    av = client.post("/api/avaliacoes", headers=admin_h, json={
        "aluno_id": adulto["id"], "data_avaliacao": "2025-06-10", "protocolo": "adultos-oms",
        "resultados": {"massa_corporal": 70.0, "estatura": 160.0}}).json()
    with app.state.db.SessionLocal() as s:
        registro = s.get(Avaliacao, av["id"])
        assert registro.tabela_referencia == "adultos-oms"
        imc = next(r for r in registro.resultados if r.item == "imc")
        assert imc.valor == 27.3 and imc.faixa == "sobrepeso" and imc.zona_saude is None
        assert imc.tabela_referencia == "adultos-oms"


def test_csv_traz_o_protocolo_e_as_faixas(client, admin_h, instituicao, aluno):
    adulto = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento="1990-01-01"),
                         headers=admin_h).json()
    client.post("/api/avaliacoes", headers=admin_h, json={
        "aluno_id": adulto["id"], "data_avaliacao": "2025-06-10", "resultados": {"massa_corporal": 70.0, "estatura": 160.0}})
    client.post("/api/avaliacoes", headers=admin_h, json={
        "aluno_id": aluno["id"], "data_avaliacao": "2025-06-10", "resultados": {"massa_corporal": 40.0, "estatura": 150.0}})
    texto = client.get("/api/exportacao/avaliacoes.csv", headers=admin_h).text.lstrip("﻿")
    linhas = [ln.split(";") for ln in texto.strip().splitlines()]
    cab = linhas[0]
    por_protocolo = {ln[cab.index("protocolo")]: dict(zip(cab, ln, strict=True)) for ln in linhas[1:]}
    assert por_protocolo["adultos-oms"]["imc_faixa"] == "sobrepeso"
    assert por_protocolo["adultos-oms"]["imc_saude"] == ""  # PROESP não se aplica ao adulto
    assert por_protocolo["proesp-br-2021"]["imc_saude"] == "saudavel"
    assert por_protocolo["proesp-br-2021"]["imc_faixa"] == ""


def test_pdf_do_protocolo_de_adultos(client, admin_h, instituicao):
    from io import BytesIO

    from pypdf import PdfReader

    adulto = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento="1990-01-01"),
                         headers=admin_h).json()
    av = client.post("/api/avaliacoes", headers=admin_h, json={
        "aluno_id": adulto["id"], "data_avaliacao": "2025-06-10",
        "resultados": {"massa_corporal": 70.0, "estatura": 160.0, "preensao_manual": 28.0}}).json()
    r = client.get(f"/api/avaliacoes/{av['id']}/relatorio.pdf", headers=admin_h)
    assert r.status_code == 200
    texto = " ".join(p.extract_text() for p in PdfReader(BytesIO(r.content)).pages)
    assert "Adultos" in texto and "Sobrepeso" in texto
    assert "Força de preensão manual" in texto and "Sem tabela de referência" in texto
    assert "Zona saudável" not in texto and "PROESP-Br 2021, p. 17" not in texto


def test_reversao_da_0005_recusada_com_dados_novos(client, settings, admin_h):
    client.post("/api/instituicoes", json={"nome": "Academia Teste", "tipo": "academia"}, headers=admin_h)
    with pytest.raises(RuntimeError, match="0005"):
        migracoes.reverter(settings.database_url, "0004")


def test_reversao_da_0005_sem_dados_novos_preserva_registros(client, app, settings, admin_h, instituicao, aluno):
    client.post("/api/avaliacoes", headers=admin_h, json={
        "aluno_id": aluno["id"], "data_avaliacao": "2025-06-10", "resultados": {"abdominais": 30}})
    app.state.db.engine.dispose()
    migracoes.reverter(settings.database_url, "0004")
    migracoes.atualizar_banco(settings.database_url, settings.backup_dir)
    with app.state.db.SessionLocal() as s:
        assert s.scalar(select(Instituicao.nome)) == instituicao["nome"]
        av = s.scalars(select(Avaliacao)).one()
        assert av.tabela_referencia == "proesp-br-2021" and av.itens_selecionados is None
