"""Sincronização offline: fila, idempotência, conflitos, cursor, escopo e exclusões (RF38)."""
from __future__ import annotations

from conftest import criar_usuario, dados_aluno, login, uid


def mut(entidade, registro_id, dados=None, versao_base=None, operacao="salvar", forcar=False):
    return {"mutacao_id": uid(), "entidade": entidade, "operacao": operacao, "id": registro_id,
            "versao_base": versao_base, "dados": dados, "forcar": forcar}


def push(client, h, *mutacoes):
    r = client.post("/api/sync/push", json={"mutacoes": list(mutacoes)}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_lote_criado_offline_e_enviado_em_ordem(client, admin_h):
    inst_id, aluno_id, av_id = uid(), uid(), uid()
    res = push(
        client, admin_h,
        mut("instituicao", inst_id, {"nome": "Escola Offline"}),
        mut("aluno", aluno_id, dados_aluno(inst_id)),
        mut("avaliacao", av_id, {"aluno_id": aluno_id, "data_avaliacao": "2025-03-10", "resultados": {"estatura": 140.0}}),
    )
    assert [r["status"] for r in res] == ["aplicada"] * 3
    assert res[2]["registro"]["resultados"] == {"estatura": 140.0}
    assert client.get(f"/api/avaliacoes/{av_id}", headers=admin_h).status_code == 200


def test_reenvio_da_mesma_mutacao_nao_duplica(client, admin_h, instituicao):
    aluno_id = uid()
    m = mut("aluno", aluno_id, dados_aluno(instituicao["id"]))
    assert push(client, admin_h, m)[0]["status"] == "aplicada"
    segundo = push(client, admin_h, m)[0]
    assert segundo["status"] == "duplicada" and segundo["versao"] == 1
    assert len(client.get("/api/alunos", headers=admin_h).json()) == 1


def test_mesma_avaliacao_reenviada_por_nova_mutacao_vira_conflito_e_nao_duplica(client, admin_h, aluno):
    av_id = uid()
    dados = {"aluno_id": aluno["id"], "data_avaliacao": "2025-03-10", "resultados": {"abdominais": 20}}
    push(client, admin_h, mut("avaliacao", av_id, dados))
    r = push(client, admin_h, mut("avaliacao", av_id, dados))[0]  # outro mutacao_id, mesmo registro, sem versão
    assert r["status"] == "conflito"
    assert len(client.get("/api/avaliacoes", params={"aluno_id": aluno["id"]}, headers=admin_h).json()) == 1


def test_conflito_por_versao_desatualizada_e_resolucao(client, admin_h, aluno):
    av_id = uid()
    base = {"aluno_id": aluno["id"], "data_avaliacao": "2025-03-10", "resultados": {"abdominais": 20}}
    push(client, admin_h, mut("avaliacao", av_id, base))
    # dispositivo A edita a partir da versão 1
    a = push(client, admin_h, mut("avaliacao", av_id, {**base, "resultados": {"abdominais": 20, "estatura": 141.0}}, 1))[0]
    assert a["status"] == "aplicada" and a["versao"] == 2
    # dispositivo B (offline) também editou a partir da versão 1
    b = push(client, admin_h, mut("avaliacao", av_id, {**base, "resultados": {"abdominais": 25}}, 1))[0]
    assert b["status"] == "conflito"
    assert b["registro"]["resultados"]["estatura"] == 141.0  # devolve a versão do servidor para decisão
    # o usuário decide manter a sua versão explicitamente
    c = push(client, admin_h, mut("avaliacao", av_id, {**base, "resultados": {"abdominais": 25, "estatura": 141.0}}, 1,
                                  forcar=True))[0]
    assert c["status"] == "aplicada" and c["versao"] == 3


def test_erro_em_uma_mutacao_nao_bloqueia_as_demais(client, admin_h, instituicao):
    ok1, ruim, ok2 = uid(), uid(), uid()
    res = push(
        client, admin_h,
        mut("aluno", ok1, dados_aluno(instituicao["id"], nome="Aluno Um")),
        mut("aluno", ruim, dados_aluno(instituicao["id"], nome="X")),
        mut("aluno", ok2, dados_aluno(instituicao["id"], nome="Aluno Dois")),
    )
    assert [r["status"] for r in res] == ["aplicada", "erro", "aplicada"]
    assert "nome" in res[1]["erro"]


def test_pull_incremental_por_cursor(client, admin_h, instituicao):
    p0 = client.get("/api/sync/pull", params={"desde": 0}, headers=admin_h).json()
    assert [i["id"] for i in p0["instituicoes"]] == [instituicao["id"]]
    cursor = p0["cursor"]
    assert client.get("/api/sync/pull", params={"desde": cursor}, headers=admin_h).json()["instituicoes"] == []
    aluno_id = uid()
    push(client, admin_h, mut("aluno", aluno_id, dados_aluno(instituicao["id"])))
    p1 = client.get("/api/sync/pull", params={"desde": cursor}, headers=admin_h).json()
    assert [a["id"] for a in p1["alunos"]] == [aluno_id]
    assert p1["cursor"] > cursor


def test_pull_paginado(client, admin_h, instituicao):
    for i in range(5):
        push(client, admin_h, mut("aluno", uid(), dados_aluno(instituicao["id"], nome=f"Aluno {'ABCDE'[i]}")))
    vistos, cursor, voltas = [], 0, 0
    while True:
        p = client.get("/api/sync/pull", params={"desde": cursor, "limite": 2}, headers=admin_h).json()
        vistos += [a["id"] for a in p["alunos"]]
        cursor, voltas = p["cursor"], voltas + 1
        if not p["mais"]:
            break
    assert len(set(vistos)) == 5 and voltas >= 3


def test_exclusoes_sao_propagadas(client, admin_h, aluno):
    cursor = client.get("/api/sync/pull", params={"desde": 0}, headers=admin_h).json()["cursor"]
    push(client, admin_h, mut("aluno", aluno["id"], operacao="excluir"))
    p = client.get("/api/sync/pull", params={"desde": cursor}, headers=admin_h).json()
    assert p["alunos"][0]["excluido_em"] is not None
    # excluir de novo é idempotente
    assert push(client, admin_h, mut("aluno", aluno["id"], operacao="excluir"))[0]["status"] == "aplicada"
    # eliminação definitiva gera aviso de remoção
    cursor = p["cursor"]
    client.delete(f"/api/alunos/{aluno['id']}/definitivo", headers=admin_h)
    p = client.get("/api/sync/pull", params={"desde": cursor}, headers=admin_h).json()
    assert {"entidade": "aluno", "id": aluno["id"]} in p["eliminacoes"]


def test_pull_respeita_escopo_do_avaliador(client, app, admin_h, aluno):
    criar_usuario(app, "prof@fitscore.example.com")
    h = login(client, "prof@fitscore.example.com")
    p = client.get("/api/sync/pull", params={"desde": 0}, headers=h).json()
    assert p["alunos"] == [] and p["instituicoes"] == [] and p["escopo_instituicoes"] == []
    # e não consegue gravar dados de instituição alheia via sincronização
    r = push(client, h, mut("aluno", aluno["id"], dados_aluno(aluno["instituicao_id"], turma="Z"), 1))[0]
    assert r["status"] == "erro" and "acesso" in r["erro"]


def test_campos_controlados_pelo_servidor_sao_ignorados(client, app, admin_h, aluno):
    criar_usuario(app, "prof@fitscore.example.com")
    av_id = uid()
    push(client, admin_h, mut("avaliacao", av_id, {
        "aluno_id": aluno["id"], "data_avaliacao": "2025-03-10", "resultados": {},
        "avaliador_id": "forjado", "tabela_referencia": "outra", "versao": 99,
    }))
    av = client.get(f"/api/avaliacoes/{av_id}", headers=admin_h).json()
    assert av["tabela_referencia"] == "proesp-br-2021" and av["versao"] == 1 and av["avaliador_id"] != "forjado"
