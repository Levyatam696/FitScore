"""Cálculos e classificações verificados contra os casos compartilhados (reference/casos-teste.json)."""
from __future__ import annotations

import json
import shutil
from datetime import date
from pathlib import Path

import pytest

from app.domain import classificacao as cl
from app.domain.calculos import arredondar, calcular_imc, calcular_rce, calcular_rcq, idade_em
from app.domain.referencia import ProvedorReferencia, ReferenciaInvalida, carregar, carregar_conjunto

RAIZ = Path(__file__).resolve().parents[2]
REF_DIR = RAIZ / "reference"
CASOS = json.loads((REF_DIR / "casos-teste.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def ref():
    return carregar(REF_DIR)


@pytest.mark.parametrize("caso", CASOS["arredondamento"], ids=lambda c: f"{c['valor']}->{c['casas']}")
def test_arredondamento_meio_para_cima(caso):
    assert arredondar(caso["valor"], caso["casas"]) == caso["esperado"]


@pytest.mark.parametrize("caso", CASOS["idade"], ids=lambda c: f"{c['nascimento']}@{c['avaliacao']}")
def test_idade_na_data_da_avaliacao(caso):
    nasc, aval = date.fromisoformat(caso["nascimento"]), date.fromisoformat(caso["avaliacao"])
    assert idade_em(nasc, aval) == caso["idade"]


def test_idade_rejeita_avaliacao_antes_do_nascimento():
    with pytest.raises(ValueError):
        idade_em(date(2015, 1, 1), date(2014, 12, 31))


@pytest.mark.parametrize("caso", CASOS["indices"], ids=lambda c: json.dumps(c, ensure_ascii=False)[:60])
def test_indices(caso):
    if "imc" in caso:
        assert calcular_imc(caso["massa_corporal"], caso["estatura"]) == caso["imc"]
    if "rce" in caso:
        assert calcular_rce(caso["perimetro_cintura"], caso["estatura"]) == caso["rce"]
    if "rcq" in caso:
        assert calcular_rcq(caso["perimetro_cintura"], caso["perimetro_quadril"]) == caso["rcq"]


@pytest.fixture(scope="module")
def refs():
    return carregar_conjunto(REF_DIR)


@pytest.mark.parametrize("caso", CASOS["faixas"], ids=lambda c: f"{c['item']}-{c['sexo']}{c['idade']}-{c['valor']}")
def test_faixas_conforme_fontes(refs, caso):
    r = cl.classificar(refs.protocolo(caso["protocolo"]), caso["item"], caso["sexo"], caso["idade"], caso["valor"])
    assert r["faixa"]["status"] == caso["faixa"], caso.get("nota")
    assert r["saude"]["status"] == "nao_aplicavel" and r["desempenho"]["status"] == "nao_aplicavel"


@pytest.mark.parametrize("caso", CASOS["protocolo_sugerido"], ids=lambda c: str(c["idade"]))
def test_protocolo_sugerido_pela_idade(refs, caso):
    assert refs.sugerido(caso["idade"]).tabela_id == caso["protocolo"]


def test_protocolos_carregados_e_isolados(refs):
    assert set(refs.protocolos) == {"proesp-br-2021", "adultos-oms", "registro-livre"}
    assert refs.padrao.tabela_id == "proesp-br-2021"
    # PROESP-Br continua com exatamente os itens do manual (formato anterior, sem lista de itens)
    assert list(refs.padrao.itens) == ["massa_corporal", "estatura", "envergadura", "perimetro_cintura", "imc", "rce",
                                       "sentar_alcancar", "abdominais", "corrida_6min", "corrida_20m",
                                       "salto_horizontal", "medicine_ball", "quadrado"]
    assert refs.protocolo("registro-livre").classifica is False
    # identificador desconhecido (arquivo removido) volta ao padrão, como antes de existirem protocolos
    assert refs.protocolo("nao-existe").tabela_id == "proesp-br-2021"
    # toda classificação de adultos documenta a fonte
    for crit in refs.protocolo("adultos-oms").tabela["faixas"].values():
        assert crit["fonte"]


def test_indices_rejeitam_valores_nao_positivos():
    with pytest.raises(ValueError):
        calcular_imc(0, 150)
    with pytest.raises(ValueError):
        calcular_rce(70, 0)


def _id(caso):
    return f"{caso['item']}-{caso['sexo']}{caso['idade']}-{caso['valor']}"


@pytest.mark.parametrize("caso", CASOS["classificacao"], ids=_id)
def test_classificacao_conforme_manual(ref, caso):
    r = cl.classificar(ref, caso["item"], caso["sexo"], caso["idade"], caso["valor"])
    if "saude" in caso:
        assert r["saude"]["status"] == caso["saude"], caso.get("nota")
    if "desempenho" in caso:
        assert r["desempenho"]["status"] == caso["desempenho"], caso.get("nota")


def test_regra_invertida_menor_tempo_e_melhor(ref):
    """Na corrida de 20 m e no quadrado, um tempo menor deve ter classificação igual ou superior."""
    ordem = {c: i for i, c in enumerate(["fraco", "razoavel", "bom", "muito_bom", "excelencia"])}
    for item in ("corrida_20m", "quadrado"):
        for sexo in ("M", "F"):
            for idade in range(6, 18):
                anterior = -1
                for centesimos in range(2000, 200, -1):  # de 20,00 s a 2,01 s
                    status = cl.classificar_desempenho(ref, item, sexo, idade, centesimos / 100)["status"]
                    assert ordem[status] >= anterior
                    anterior = ordem[status]
                assert anterior == ordem["excelencia"]


def test_toda_categoria_e_alcancavel(ref):
    """Para cada teste/sexo/idade, as cinco categorias de desempenho devem ser atingíveis."""
    for item, crit in ref.tabela["desempenho"]["criterios"].items():
        casas = ref.itens[item]["casas_decimais"]
        passo = 10 ** -casas
        for sexo in ("M", "F"):
            for idade in range(6, 18):
                cortes = crit["cortes"][sexo][str(idade)]
                vistos = set()
                for limite in cortes.values():
                    vistos.add(cl.classificar_desempenho(ref, item, sexo, idade, limite)["status"])
                fora = cortes["razoavel"] - passo if crit["sentido"] == "maior_melhor" else cortes["razoavel"] + passo
                vistos.add(cl.classificar_desempenho(ref, item, sexo, idade, round(fora, casas))["status"])
                assert vistos == {"fraco", "razoavel", "bom", "muito_bom", "excelencia"}, (item, sexo, idade)


def test_validar_valor(ref):
    assert cl.validar_valor(ref, "estatura", 150.04) == 150.0
    with pytest.raises(ValueError, match="fora do intervalo"):
        cl.validar_valor(ref, "estatura", 15)
    with pytest.raises(ValueError, match="calculado automaticamente"):
        cl.validar_valor(ref, "imc", 20)
    with pytest.raises(ValueError, match="desconhecido"):
        cl.validar_valor(ref, "supino", 20)
    with pytest.raises(ValueError, match="número"):
        cl.validar_valor(ref, "estatura", True)


def test_processar_avaliacao_parcial_e_dependencias(ref):
    r = cl.processar_avaliacao(
        ref,
        sexo="F",
        data_nascimento=date(2014, 5, 10),
        data_avaliacao=date(2025, 5, 9),  # véspera do aniversário: 10 anos
        valores={"massa_corporal": 40.0, "estatura": 150.0, "sentar_alcancar": 30.0},
        nao_realizados={"perimetro_cintura": "aluna recusou"},
    )
    assert r["idade"] == 10
    assert r["itens"]["imc"]["status"] == "calculado"
    assert r["itens"]["imc"]["valor"] == 17.8
    assert r["itens"]["imc"]["saude"]["status"] == "saudavel"  # corte F10 = 20,9
    assert r["itens"]["rce"]["status"] == "indisponivel"
    assert r["itens"]["perimetro_cintura"]["status"] == "nao_realizado"
    assert r["itens"]["sentar_alcancar"]["saude"]["status"] == "risco"  # corte F10 = 36,5
    assert r["itens"]["sentar_alcancar"]["desempenho"]["status"] == "fraco"  # < 31,3
    assert r["itens"]["abdominais"]["status"] == "pendente"
    assert r["resumo"]["completa"] is False
    assert r["resumo"]["nao_realizados"] == 1


def test_avaliacao_completa(ref):
    valores = {c: m["validacao"]["min"] + 1 for c, m in ref.itens.items() if m["tipo"] != "indice"}
    valores.update({"massa_corporal": 35, "estatura": 140, "perimetro_cintura": 60})
    r = cl.processar_avaliacao(ref, sexo="M", data_nascimento=date(2015, 1, 1), data_avaliacao=date(2026, 6, 1), valores=valores)
    assert r["resumo"]["completa"] is True
    assert r["resumo"]["pendentes"] == 0


# --- Robustez da carga de tabelas (RNF09/RNF13) -------------------------------------------------

def _copia_ref(tmp_path: Path) -> Path:
    destino = tmp_path / "reference"
    shutil.copytree(REF_DIR, destino)
    return destino


def test_tabela_com_faixas_fora_de_ordem_e_rejeitada(tmp_path):
    d = _copia_ref(tmp_path)
    arq = d / "tabelas" / "proesp-br-2021.json"
    t = json.loads(arq.read_text(encoding="utf-8"))
    t["desempenho"]["criterios"]["quadrado"]["cortes"]["M"]["10"]["bom"] = 1.0
    arq.write_text(json.dumps(t), encoding="utf-8")
    with pytest.raises(ReferenciaInvalida, match="ordem crescente"):
        carregar(d)


def test_tabela_sem_uma_idade_e_rejeitada(tmp_path):
    d = _copia_ref(tmp_path)
    arq = d / "tabelas" / "proesp-br-2021.json"
    t = json.loads(arq.read_text(encoding="utf-8"))
    del t["saude"]["criterios"]["imc"]["cortes"]["F"]["12"]
    arq.write_text(json.dumps(t), encoding="utf-8")
    with pytest.raises(ReferenciaInvalida, match="idade 12"):
        carregar(d)


def test_provedor_recarrega_sem_reiniciar_e_mantem_versao_valida(tmp_path):
    d = _copia_ref(tmp_path)
    prov = ProvedorReferencia(d)
    v1 = prov.obter()
    arq = d / "tabelas" / "proesp-br-2021.json"
    t = json.loads(arq.read_text(encoding="utf-8"))

    t["saude"]["criterios"]["imc"]["cortes"]["M"]["10"] = 21.5  # atualização legítima
    arq.write_text(json.dumps(t, ensure_ascii=False), encoding="utf-8")
    v2 = prov.obter()
    assert v2.versao_hash != v1.versao_hash
    assert cl.classificar_saude(v2.padrao, "imc", "M", 10, 21.0)["status"] == "saudavel"

    t["saude"]["criterios"]["imc"]["cortes"]["M"]["10"] = -1  # edição inválida
    arq.write_text(json.dumps(t, ensure_ascii=False), encoding="utf-8")
    v3 = prov.obter()
    assert v3.versao_hash == v2.versao_hash  # manteve a última válida
    assert prov.ultimo_erro and "ponto de corte inválido" in prov.ultimo_erro


@pytest.mark.parametrize(("alteracao", "mensagem"), [
    (lambda t: t["faixas"]["imc"]["faixas"]["todos"][2].update(a_partir_de=10), "ordem crescente"),
    (lambda t: t["faixas"]["imc"]["faixas"]["todos"][1].pop("inclusivo"), "inclusivo"),
    (lambda t: t["faixas"]["imc"].pop("fonte"), "fonte"),
    (lambda t: t["faixas"]["rcq"]["faixas"].pop("F"), "chaves"),
    (lambda t: t["faixas"]["imc"]["faixas"]["todos"][0].update(nivel="otimo"), "nível"),
    (lambda t: t["itens"].remove("perimetro_quadril"), "depende de 'perimetro_quadril'"),
    (lambda t: t["fonte"].pop("citacao"), "fonte.citacao"),
])
def test_protocolo_com_faixas_malformadas_e_recusado(tmp_path, alteracao, mensagem):
    d = _copia_ref(tmp_path)
    arq = d / "tabelas" / "adultos-oms.json"
    t = json.loads(arq.read_text(encoding="utf-8"))
    alteracao(t)
    arq.write_text(json.dumps(t, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ReferenciaInvalida, match=mensagem):
        carregar_conjunto(d)
