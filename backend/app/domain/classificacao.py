"""Classificação de saúde e desempenho conforme a tabela de referência ativa.

Regras (ver docs/calculos-e-classificacoes.md):

* Os valores são primeiro arredondados à precisão de registro do protocolo
  (``casas_decimais`` do catálogo) e só então comparados às faixas.
* Saúde: cada critério informa se o risco ocorre ``acima`` ou ``abaixo`` do
  ponto de corte. O valor exatamente igual ao corte segue ``regra_igualdade``.
* Desempenho: testes ``maior_melhor`` usam limites mínimos por categoria;
  testes ``menor_melhor`` (corrida de 20 m e quadrado) usam limites máximos,
  ou seja, a regra é invertida.
* Faixas (protocolos de adultos): lista ordenada de faixas com limite inferior
  ``a_partir_de`` inclusivo (≥) ou exclusivo (>), por sexo ou para todos.
* Fora da faixa etária coberta pelo protocolo o resultado é ``sem_referencia``;
  itens sem critério no protocolo retornam ``nao_aplicavel``.
* Cada avaliação usa o seu protocolo; ``itens_selecionados`` restringe os itens
  que fazem parte dela (índices entram quando todas as dependências entram).
"""
from __future__ import annotations

from datetime import date
from typing import Any

from .calculos import arredondar, calcular_imc, calcular_rce, calcular_rcq, idade_em
from .referencia import CORTES_MAIOR_MELHOR, CORTES_MENOR_MELHOR, Referencia

SEM_REFERENCIA = "sem_referencia"
NAO_APLICAVEL = "nao_aplicavel"


def validar_valor(ref: Referencia, item: str, valor: float) -> float:
    """Confere se o item existe e se o valor é plausível; devolve o valor arredondado."""
    meta = ref.itens.get(item)
    if meta is None:
        raise ValueError(f"Item desconhecido ou fora do protocolo desta avaliação ({ref.tabela['titulo']}): '{item}'.")
    if meta["tipo"] == "indice":
        raise ValueError(f"'{meta['nome']}' é calculado automaticamente e não pode ser informado.")
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        raise ValueError(f"{meta['nome']}: informe um número.")
    limites = meta["validacao"]
    if not limites["min"] <= valor <= limites["max"]:
        raise ValueError(
            f"{meta['nome']}: {valor} {meta['unidade']} está fora do intervalo aceito "
            f"({limites['min']}–{limites['max']} {meta['unidade']}). Confira a digitação."
        )
    # Repetições são contagens: 20,5 abdominais não existe e não deve ser arredondado em silêncio.
    if meta["unidade"] == "rep" and not float(valor).is_integer():
        raise ValueError(f"{meta['nome']}: informe um número inteiro de repetições.")
    return arredondar(valor, int(meta["casas_decimais"]))


def classificar_saude(ref: Referencia, item: str, sexo: str, idade: int, valor: float) -> dict[str, Any]:
    criterio = ref.tabela["saude"]["criterios"].get(item)
    if criterio is None:
        return {"status": NAO_APLICAVEL}
    if not ref.idade_min <= idade <= ref.idade_max:
        return {"status": SEM_REFERENCIA, "motivo": f"Tabela cobre {ref.idade_min} a {ref.idade_max} anos."}
    corte = float(criterio["cortes"][sexo][str(idade)])
    valor = arredondar(valor, int(ref.itens[item]["casas_decimais"]))
    if valor == corte:
        status = ref.tabela["saude"]["regra_igualdade"]
    elif criterio["risco_quando"] == "acima":
        status = "risco" if valor > corte else "saudavel"
    else:
        status = "risco" if valor < corte else "saudavel"
    return {"status": status, "corte": corte, "risco_quando": criterio["risco_quando"]}


def classificar_desempenho(ref: Referencia, item: str, sexo: str, idade: int, valor: float) -> dict[str, Any]:
    criterio = ref.tabela["desempenho"]["criterios"].get(item)
    if criterio is None:
        return {"status": NAO_APLICAVEL}
    if not ref.idade_min <= idade <= ref.idade_max:
        return {"status": SEM_REFERENCIA, "motivo": f"Tabela cobre {ref.idade_min} a {ref.idade_max} anos."}
    cortes = {k: float(v) for k, v in criterio["cortes"][sexo][str(idade)].items()}
    valor = arredondar(valor, int(ref.itens[item]["casas_decimais"]))
    if criterio["sentido"] == "maior_melhor":
        status = "fraco"
        for categoria in CORTES_MAIOR_MELHOR:  # razoavel → excelencia (mínimos crescentes)
            if valor >= cortes[categoria]:
                status = categoria
    else:
        status = "fraco"
        for categoria in reversed(CORTES_MENOR_MELHOR):  # razoavel → excelencia (máximos decrescentes)
            if valor <= cortes[categoria]:
                status = categoria
    return {"status": status, "cortes": cortes, "sentido": criterio["sentido"]}


def faixas_para(ref: Referencia, item: str, sexo: str) -> list[dict[str, Any]] | None:
    criterio = ref.tabela["faixas"].get(item)
    if criterio is None:
        return None
    return criterio["faixas"][sexo if criterio["por_sexo"] else "todos"]


def classificar_faixa(ref: Referencia, item: str, sexo: str, idade: int, valor: float) -> dict[str, Any]:
    """Faixa em que o valor cai; cada faixa começa no seu ``a_partir_de`` (≥ se inclusivo, > se não)."""
    faixas = faixas_para(ref, item, sexo)
    if faixas is None:
        return {"status": NAO_APLICAVEL}
    if not ref.idade_min <= idade <= ref.idade_max:
        return {"status": SEM_REFERENCIA, "motivo": f"Protocolo cobre {ref.idade_min} a {ref.idade_max} anos."}
    valor = arredondar(valor, int(ref.itens[item]["casas_decimais"]))
    escolhida = faixas[0]
    for faixa in faixas[1:]:
        limite = float(faixa["a_partir_de"])
        if valor > limite or (faixa["inclusivo"] and valor == limite):
            escolhida = faixa
    return {"status": escolhida["codigo"], "rotulo": escolhida["rotulo"], "nivel": escolhida["nivel"]}


def classificar(ref: Referencia, item: str, sexo: str, idade: int, valor: float) -> dict[str, Any]:
    return {
        "saude": classificar_saude(ref, item, sexo, idade, valor),
        "desempenho": classificar_desempenho(ref, item, sexo, idade, valor),
        "faixa": classificar_faixa(ref, item, sexo, idade, valor),
    }


def itens_da_avaliacao(ref: Referencia, selecionados: list[str] | None) -> dict[str, Any]:
    """Itens do protocolo que fazem parte da avaliação. Sem seleção: todos.
    Índices entram quando todas as suas dependências entram."""
    if not selecionados:
        return ref.itens
    escolhidos = set(selecionados)
    return {
        c: m for c, m in ref.itens.items()
        if (c in escolhidos if m["tipo"] != "indice" else set(m.get("depende_de", [])) <= escolhidos)
    }


def processar_avaliacao(
    ref: Referencia,
    *,
    sexo: str,
    data_nascimento: date,
    data_avaliacao: date,
    valores: dict[str, float],
    nao_realizados: dict[str, str | None] | None = None,
    itens_selecionados: list[str] | None = None,
) -> dict[str, Any]:
    """Calcula índices e classifica os itens de uma avaliação (completa ou parcial).

    Valores de itens que não fazem parte da avaliação (fora do protocolo ou desmarcados) são
    ignorados aqui; a gravação os recusa antes."""
    nao_realizados = nao_realizados or {}
    itens = itens_da_avaliacao(ref, itens_selecionados)
    idade = idade_em(data_nascimento, data_avaliacao)
    itens_saida: dict[str, Any] = {}

    def registrar(codigo: str, valor: float | None, status: str, **extra: Any) -> None:
        saida: dict[str, Any] = {"valor": valor, "status": status, **extra}
        if valor is not None:
            saida.update(classificar(ref, codigo, sexo, idade, valor))
        itens_saida[codigo] = saida

    for codigo, meta in itens.items():
        if meta["tipo"] == "indice":
            continue
        if codigo in nao_realizados:
            registrar(codigo, None, "nao_realizado", motivo=nao_realizados[codigo])
        elif valores.get(codigo) is not None:
            registrar(codigo, arredondar(valores[codigo], int(meta["casas_decimais"])), "registrado")
        else:
            registrar(codigo, None, "pendente")

    calculadoras = {"imc": calcular_imc, "rce": calcular_rce, "rcq": calcular_rcq}
    for codigo, meta in itens.items():
        if meta["tipo"] != "indice":
            continue
        deps = meta.get("depende_de", [])
        faltando_por_nao_realizado = [d for d in deps if itens_saida.get(d, {}).get("status") == "nao_realizado"]
        if faltando_por_nao_realizado:
            nomes = ", ".join(ref.itens[d]["nome"] for d in faltando_por_nao_realizado)
            registrar(codigo, None, "indisponivel", motivo=f"Depende de item não realizado: {nomes}.")
            continue
        if any(itens_saida.get(d, {}).get("valor") is None for d in deps) or codigo not in calculadoras:
            registrar(codigo, None, "pendente")
            continue
        valor = calculadoras[codigo](*(itens_saida[d]["valor"] for d in deps), casas=int(meta["casas_decimais"]))
        registrar(codigo, valor, "calculado")

    testes = [c for c, m in itens.items() if m["tipo"] != "indice"]
    pendentes = [c for c in testes if itens_saida[c]["status"] == "pendente"]
    zonas = [s["saude"]["status"] for s in itens_saida.values() if "saude" in s]
    return {
        "idade": idade,
        "faixa_etaria_coberta": ref.idade_min <= idade <= ref.idade_max,
        "tabela": ref.tabela_id,
        "protocolo_classifica": ref.classifica,
        "itens": itens_saida,
        "resumo": {
            "total_itens": len(testes),
            "registrados": sum(1 for c in testes if itens_saida[c]["status"] == "registrado"),
            "nao_realizados": sum(1 for c in testes if itens_saida[c]["status"] == "nao_realizado"),
            "pendentes": len(pendentes),
            "completa": not pendentes,
            "saude_risco": zonas.count("risco"),
            "saude_saudavel": zonas.count("saudavel"),
        },
    }
