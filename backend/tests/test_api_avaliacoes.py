"""Registro de avaliações em etapas, classificação, histórico, comparação, PDF e CSV."""
from __future__ import annotations

import csv
import io

from pypdf import PdfReader

from conftest import dados_aluno

MEDIDAS = {"massa_corporal": 40.0, "estatura": 150.0, "envergadura": 152.0, "perimetro_cintura": 76.0}


def criar_avaliacao(client, h, aluno_id, data="2025-05-09", **extra):
    corpo = {"aluno_id": aluno_id, "data_avaliacao": data, "horario": "08:15", "temperatura_c": 24.5,
             "local": "Quadra coberta", "resultados": {}, "nao_realizados": {}}
    corpo.update(extra)
    return client.post("/api/avaliacoes", json=corpo, headers=h)


def test_avaliacao_em_etapas_com_contexto(client, admin_h, aluno):
    # Dia 1: medidas + flexibilidade (RF05–RF09, RF37, RF40)
    r = criar_avaliacao(client, admin_h, aluno["id"], resultados={**MEDIDAS, "sentar_alcancar": 30.0})
    assert r.status_code == 201, r.text
    av = r.json()
    assert av["horario"] == "08:15" and av["temperatura_c"] == 24.5 and av["local"] == "Quadra coberta"
    p = av["processado"]
    assert p["idade"] == 10  # aluna nasceu em 10/05/2014; avaliação em 09/05/2025
    assert p["itens"]["imc"]["valor"] == 17.8 and p["itens"]["imc"]["saude"]["status"] == "saudavel"
    assert p["itens"]["rce"]["valor"] == 0.51 and p["itens"]["rce"]["saude"]["status"] == "risco"  # RF16
    assert p["itens"]["sentar_alcancar"]["saude"]["status"] == "risco"  # corte F10 = 36,5
    assert p["resumo"]["completa"] is False and p["resumo"]["pendentes"] == 6

    # Dias 2–4 em outro momento (RF10–RF15)
    resultados = {**av["resultados"], "abdominais": 28, "corrida_6min": 935, "salto_horizontal": 130.0,
                  "corrida_20m": 4.10, "medicine_ball": 230.0}
    r = client.put(f"/api/avaliacoes/{av['id']}?versao_base=1", json={
        "aluno_id": aluno["id"], "data_avaliacao": "2025-05-09", "horario": "08:15", "temperatura_c": 24.5,
        "local": "Quadra coberta", "resultados": resultados, "nao_realizados": {"quadrado": "piso molhado"},
    }, headers=admin_h)
    assert r.status_code == 200, r.text
    p = r.json()["processado"]
    assert p["resumo"]["completa"] is True and p["resumo"]["nao_realizados"] == 1
    assert p["itens"]["quadrado"]["status"] == "nao_realizado" and p["itens"]["quadrado"]["motivo"] == "piso molhado"
    assert p["itens"]["abdominais"]["desempenho"]["status"] == "bom"  # F10: Bom 28–33
    assert p["itens"]["corrida_6min"]["desempenho"]["status"] == "muito_bom"  # F10: M. Bom 932–1199
    assert p["itens"]["corrida_20m"]["desempenho"]["status"] == "bom"  # F10 invertido: Bom 3,98–4,25
    assert p["itens"]["corrida_20m"]["saude"]["status"] == "saudavel"  # corte F10 4,44 (acima = risco)


def test_valores_invalidos_sao_recusados(client, admin_h, aluno):
    casos = [
        ({"estatura": 15}, "fora do intervalo"),
        ({"supino": 30}, "desconhecido"),
        ({"imc": 20}, "calculado automaticamente"),
        ({"corrida_20m": -1}, "fora do intervalo"),
        ({"abdominais": 20.5}, "número inteiro de repetições"),
    ]
    for resultados, msg in casos:
        r = criar_avaliacao(client, admin_h, aluno["id"], resultados=resultados)
        assert r.status_code == 422 and msg in r.json()["detail"], r.text
    r = criar_avaliacao(client, admin_h, aluno["id"], resultados={"abdominais": 20}, nao_realizados={"abdominais": "dor"})
    assert r.status_code == 422
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2010-01-01")
    assert r.status_code == 422 and "anterior à data de nascimento" in r.json()["detail"]
    r = criar_avaliacao(client, admin_h, aluno["id"], horario="25:00")
    assert r.status_code == 422


def test_teste_nao_realizado_impede_calculo_dependente(client, admin_h, aluno):
    r = criar_avaliacao(client, admin_h, aluno["id"], resultados={"estatura": 150.0},
                        nao_realizados={"massa_corporal": "balança indisponível"})
    p = r.json()["processado"]
    assert p["itens"]["imc"]["status"] == "indisponivel"
    assert "Massa corporal" in p["itens"]["imc"]["motivo"]


def test_idade_considerada_e_a_da_data_da_avaliacao(client, admin_h, instituicao):
    aluno = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento="2010-03-01"), headers=admin_h).json()
    # em 2020 a aluna tinha 10 anos (mesmo que hoje tenha mais)
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2020-06-01", resultados={"abdominais": 26})
    p = r.json()["processado"]
    assert p["idade"] == 10
    assert p["itens"]["abdominais"]["saude"]["status"] == "saudavel"  # F10 corte 26
    assert p["itens"]["abdominais"]["saude"]["corte"] == 26


def test_fora_da_faixa_etaria_nao_classifica(client, admin_h, instituicao):
    aluno = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento="2000-01-01"), headers=admin_h).json()
    # PROESP-Br escolhido explicitamente para um adulto de 20 anos: registra, mas não classifica.
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2020-01-02", resultados={"abdominais": 30},
                        protocolo="proesp-br-2021")
    av = r.json()
    p = av["processado"]
    assert av["tabela_referencia"] == "proesp-br-2021"
    assert p["faixa_etaria_coberta"] is False
    assert p["itens"]["abdominais"]["saude"]["status"] == "sem_referencia"
    assert p["itens"]["abdominais"]["desempenho"]["status"] == "sem_referencia"


def test_protocolo_sugerido_pela_idade(client, admin_h, instituicao):
    def protocolo_para(nascimento: str) -> str:
        aluno = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento=nascimento),
                            headers=admin_h).json()
        r = criar_avaliacao(client, admin_h, aluno["id"], data="2025-06-01", resultados={"estatura": 160.0})
        assert r.status_code == 201, r.text
        return r.json()["tabela_referencia"]

    assert protocolo_para("2015-01-01") == "proesp-br-2021"  # 10 anos
    assert protocolo_para("2000-01-01") == "adultos-oms"  # 25 anos
    assert protocolo_para("2006-06-01") == "registro-livre"  # 19 anos: nenhum protocolo com classificação
    assert protocolo_para("2021-01-01") == "registro-livre"  # 4 anos


def test_protocolo_de_adultos_classifica_por_faixas(client, admin_h, instituicao):
    aluno = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento="1990-03-01", sexo="M"),
                        headers=admin_h).json()
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2025-06-01", protocolo="adultos-oms", resultados={
        "massa_corporal": 90.0, "estatura": 180.0, "perimetro_cintura": 94.0, "perimetro_quadril": 104.4,
        "preensao_manual": 42.5, "flexao_bracos": 25,
    })
    assert r.status_code == 201, r.text
    av = r.json()
    p = av["processado"]
    assert av["tabela_referencia"] == "adultos-oms" and p["protocolo_classifica"] is True
    assert p["itens"]["imc"]["valor"] == 27.8 and p["itens"]["imc"]["faixa"]["status"] == "sobrepeso"
    # cintura > 94 é risco aumentado (OMS); exatamente 94,0 ainda não
    assert p["itens"]["perimetro_cintura"]["faixa"]["status"] == "abaixo_do_corte"
    assert p["itens"]["rcq"]["valor"] == 0.90 and p["itens"]["rcq"]["faixa"]["status"] == "risco_substancialmente_aumentado"
    assert p["itens"]["rce"]["valor"] == 0.52 and p["itens"]["rce"]["faixa"]["status"] == "risco_precoce"
    # testes de aptidão: registrados, sem classificação (o FitScore não inventa normas para adultos)
    assert p["itens"]["preensao_manual"]["valor"] == 42.5
    assert p["itens"]["preensao_manual"]["faixa"]["status"] == "nao_aplicavel"
    assert p["itens"]["preensao_manual"]["desempenho"]["status"] == "nao_aplicavel"
    # PROESP não é aplicado ao adulto: nenhum resultado com zona de saúde
    assert all(i.get("saude", {}).get("status") in (None, "nao_aplicavel") for i in p["itens"].values())

    # O protocolo não pode ser trocado depois de criada a avaliação
    r = client.put(f"/api/avaliacoes/{av['id']}?versao_base=1", json={
        "aluno_id": aluno["id"], "data_avaliacao": "2025-06-01", "resultados": {"estatura": 180.0},
        "nao_realizados": {}, "protocolo": "proesp-br-2021"}, headers=admin_h)
    assert r.status_code == 422 and "protocolo" in r.json()["detail"]


def test_selecao_de_itens_da_avaliacao(client, admin_h, instituicao):
    aluno = client.post("/api/alunos", json=dados_aluno(instituicao["id"], data_nascimento="1985-01-01"),
                        headers=admin_h).json()
    selecao = ["massa_corporal", "estatura", "preensao_manual"]
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2025-06-01", protocolo="registro-livre",
                        itens_selecionados=selecao,
                        resultados={"massa_corporal": 60.0, "estatura": 165.0, "preensao_manual": 30.0})
    assert r.status_code == 201, r.text
    av = r.json()
    p = av["processado"]
    assert av["itens_selecionados"] == selecao
    assert set(p["itens"]) == {"massa_corporal", "estatura", "preensao_manual", "imc"}  # IMC entra: dependências presentes
    assert p["resumo"]["completa"] is True and p["resumo"]["total_itens"] == 3
    assert p["protocolo_classifica"] is False
    assert {p["itens"]["imc"][k]["status"] for k in ("saude", "desempenho", "faixa")} == {"nao_aplicavel"}
    # valor de item não selecionado é recusado
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2025-06-01", protocolo="registro-livre",
                        itens_selecionados=selecao, resultados={"flexao_bracos": 10})
    assert r.status_code == 422 and "não foi selecionado" in r.json()["detail"]
    # item fora do protocolo (PROESP não tem preensão manual) e protocolo inexistente
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2025-06-01", protocolo="proesp-br-2021",
                        resultados={"preensao_manual": 30.0})
    assert r.status_code == 422 and "fora do protocolo" in r.json()["detail"]
    r = criar_avaliacao(client, admin_h, aluno["id"], data="2025-06-01", protocolo="inexistente")
    assert r.status_code == 422 and "protocolo desconhecido" in r.json()["detail"]


def test_historico_e_comparacao_ao_longo_do_tempo(client, admin_h, aluno):
    datas = [("2023-04-10", 700), ("2024-04-10", 800), ("2025-04-10", 950)]
    ids = [criar_avaliacao(client, admin_h, aluno["id"], data=d, resultados={"corrida_6min": v}).json()["id"] for d, v in datas]
    historico = client.get("/api/avaliacoes", params={"aluno_id": aluno["id"]}, headers=admin_h).json()
    assert [h["id"] for h in historico] == list(reversed(ids))  # mais recente primeiro (RF24–RF26)

    evo = client.get(f"/api/alunos/{aluno['id']}/evolucao", headers=admin_h).json()
    serie = evo["series"]["corrida_6min"]
    assert [s["valor"] for s in serie] == [700, 800, 950]
    assert [s["idade"] for s in serie] == [8, 9, 10]
    # F8: Fraco < 707 → F9: Razoável 720–805 → F10: M. Bom 932–1199 (RF27)
    assert [s["desempenho"] for s in serie] == ["fraco", "razoavel", "muito_bom"]


def _texto_pdf(conteudo: bytes) -> str:
    return "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(conteudo)).pages)


def test_relatorio_pdf(client, admin_h, aluno):
    criar_avaliacao(client, admin_h, aluno["id"], data="2024-05-01", resultados={**MEDIDAS, "corrida_6min": 800})
    av = criar_avaliacao(client, admin_h, aluno["id"], resultados={**MEDIDAS, "sentar_alcancar": 30.0, "corrida_6min": 935,
                                                                   "corrida_20m": 4.1}).json()
    r = client.get(f"/api/avaliacoes/{av['id']}/relatorio.pdf", headers=admin_h)
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["cache-control"] == "no-store"
    assert r.content.startswith(b"%PDF")
    texto = _texto_pdf(r.content)
    for esperado in ("Maria Teste", "Feminino", "10 anos", "Escola Teste", "Zona de risco", "Zona saudável",
                     "Muito bom", "Corrida de 20 metros", "menor é melhor", "Anterior", "800", "GAYA",
                     "08:15", "24,5 °C"):
        assert esperado in texto, esperado


def test_relatorio_sem_resultados_e_recusado(client, admin_h, aluno):
    av = criar_avaliacao(client, admin_h, aluno["id"]).json()
    r = client.get(f"/api/avaliacoes/{av['id']}/relatorio.pdf", headers=admin_h)
    assert r.status_code == 400


def test_exportacao_csv(client, admin_h, aluno):
    criar_avaliacao(client, admin_h, aluno["id"], resultados={**MEDIDAS, "corrida_20m": 4.1})
    r = client.get("/api/exportacao/avaliacoes.csv", headers=admin_h)
    assert r.status_code == 200
    linhas = r.content.decode("utf-8-sig").splitlines()
    cab = linhas[0].split(";")
    assert "rce_saude" in cab and "corrida_20m_desempenho" in cab
    valores = dict(zip(cab, linhas[1].split(";"), strict=True))
    assert valores["rce"] == "0,51" and valores["rce_saude"] == "risco"
    assert valores["corrida_20m_desempenho"] == "bom"


def test_exportacao_csv_filtros(client, admin_h, aluno):
    criar_avaliacao(client, admin_h, aluno["id"], data="2025-03-10", resultados={"abdominais": 20})
    criar_avaliacao(client, admin_h, aluno["id"], data="2025-06-10", resultados={"abdominais": 25})

    def linhas(q: str) -> list[str]:
        r = client.get(f"/api/exportacao/avaliacoes.csv{q}", headers=admin_h)
        assert r.status_code == 200
        return r.content.decode("utf-8-sig").splitlines()[1:]

    assert len(linhas("")) == 2
    assert len(linhas("?de=2025-04-01")) == 1
    assert len(linhas("?ate=2025-04-01")) == 1
    assert len(linhas(f"?instituicao_id={aluno['instituicao_id']}")) == 2
    assert linhas("?instituicao_id=00000000-0000-4000-8000-000000000000") == []
    assert len(linhas("?turma=5º ano A")) == 2 and linhas("?turma=5º ano B") == []
    assert all(linha.split(";")[11] == "em_andamento" for linha in linhas(""))  # coluna "situacao"
    # Filtro "Situação" igual ao da tela: a planilha corresponde à lista exibida.
    assert len(linhas("?situacao=andamento")) == 2 and linhas("?situacao=completa") == []
    avs = client.get("/api/avaliacoes", params={"aluno_id": aluno["id"]}, headers=admin_h).json()
    em_risco = {a["id"] for a in avs
                if client.get(f"/api/avaliacoes/{a['id']}", headers=admin_h).json()["processado"]["resumo"]["saude_risco"]}
    assert {linha.split(";")[0] for linha in linhas("?situacao=risco")} == em_risco
    assert client.get("/api/exportacao/avaliacoes.csv?situacao=outra", headers=admin_h).status_code == 422


def test_exportacao_csv_neutraliza_formulas(client, admin_h):
    """Texto digitado que começa com = + - @ não pode virar fórmula ao abrir a planilha (CSV injection)."""
    inst = client.post("/api/instituicoes", json={"nome": '=HYPERLINK("http://x.invalid","clique")', "tipo": "escola",
                                                  "codigo": "E-55", "uf": "AL"}, headers=admin_h)
    assert inst.status_code == 201, inst.text
    al = client.post("/api/alunos", json=dados_aluno(inst.json()["id"], nome="-Maria Teste", serie="@SOMA(A1)",
                                                      turma="=1+1"), headers=admin_h)
    assert al.status_code == 201, al.text
    criar_avaliacao(client, admin_h, al.json()["id"], resultados={"abdominais": 20})
    r = client.get("/api/exportacao/avaliacoes.csv", headers=admin_h)
    linhas = r.content.decode("utf-8-sig").splitlines()
    cab, valores = list(csv.reader(linhas[:2], delimiter=";"))
    v = dict(zip(cab, valores, strict=True))
    assert v["instituicao"] == '\'=HYPERLINK("http://x.invalid","clique")'
    assert v["instituicao_codigo"] == "E-55"  # o código sempre começa com letra ou número
    assert v["aluno"] == "'-Maria Teste"
    assert v["serie"] == "'@SOMA(A1)" and v["turma"] == "'=1+1"
    assert v["abdominais"] == "20"  # números não são alterados


def test_excluir_avaliacao(client, admin_h, aluno):
    av = criar_avaliacao(client, admin_h, aluno["id"], resultados={"abdominais": 20}).json()
    assert client.delete(f"/api/avaliacoes/{av['id']}", headers=admin_h).status_code == 204
    assert client.get(f"/api/avaliacoes/{av['id']}", headers=admin_h).status_code == 404
