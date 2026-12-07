"""Carregamento e validação das tabelas de referência (RNF08, RNF09, RNF10).

As tabelas ficam em arquivos JSON fora do código (diretório ``reference/``).
Alterá-las não exige reconstruir o aplicativo: o servidor detecta a mudança
pelo horário de modificação dos arquivos e recarrega automaticamente.

Antes de entrar em uso, toda tabela passa por uma validação estrutural rígida.
Uma tabela inválida é recusada (o servidor mantém a anterior e registra o erro),
para que um erro de edição nunca produza classificações silenciosamente erradas.
"""
from __future__ import annotations

import hashlib
import json
import logging
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

SEXOS = ("M", "F")
CATEGORIAS_DESEMPENHO = ("fraco", "razoavel", "bom", "muito_bom", "excelencia")
CORTES_MAIOR_MELHOR = ("razoavel", "bom", "muito_bom", "excelencia")
CORTES_MENOR_MELHOR = ("excelencia", "muito_bom", "bom", "razoavel")


class ReferenciaInvalida(ValueError):
    """A tabela/catálogo de referência não passou na validação estrutural."""


NIVEIS_FAIXA = ("adequado", "atencao", "alerta", "neutro")


@dataclass(frozen=True)
class Referencia:
    """Um protocolo pronto para uso: ``catalogo`` contém só os itens e a ordem de aplicação dele."""

    catalogo: dict[str, Any]
    tabela: dict[str, Any]
    versao_hash: str
    tabelas_disponiveis: tuple[str, ...] = field(default_factory=tuple)

    @property
    def tabela_id(self) -> str:
        return self.tabela["id"]

    @property
    def classifica(self) -> bool:
        t = self.tabela
        return bool(t["saude"]["criterios"] or t["desempenho"]["criterios"] or t["faixas"])

    @property
    def itens(self) -> dict[str, Any]:
        return self.catalogo["itens"]

    @property
    def idade_min(self) -> int:
        return int(self.tabela["faixa_etaria"]["min"])

    @property
    def idade_max(self) -> int:
        return int(self.tabela["faixa_etaria"]["max"])


@dataclass(frozen=True)
class ConjuntoReferencias:
    """Todos os protocolos disponíveis. Cada avaliação é classificada pelo protocolo gravado nela
    (``avaliacoes.tabela_referencia``); avaliações antigas ficam com o PROESP-Br (protocolo padrão)."""

    catalogo: dict[str, Any]  # catálogo global, com todos os itens
    protocolos: dict[str, Referencia]
    padrao_id: str
    geral_id: str | None
    versao_hash: str

    @property
    def padrao(self) -> Referencia:
        return self.protocolos[self.padrao_id]

    @property
    def tabelas_disponiveis(self) -> tuple[str, ...]:
        return tuple(self.protocolos)

    def existe(self, protocolo_id: str | None) -> bool:
        return protocolo_id in self.protocolos

    def protocolo(self, protocolo_id: str | None) -> Referencia:
        """Protocolo pelo identificador. Um identificador desconhecido (arquivo removido) usa o padrão,
        que era o comportamento anterior à existência de vários protocolos."""
        ref = self.protocolos.get(protocolo_id or "")
        if ref is None:
            if protocolo_id:
                logger.warning("Protocolo '%s' não encontrado; usando '%s'.", protocolo_id, self.padrao_id)
            return self.padrao
        return ref

    def sugerido(self, idade: int | None) -> Referencia:
        """Protocolo sugerido pela idade: o de faixa mais estreita entre os marcados para sugestão
        que cobrem a idade; senão o de uso geral (sem classificação); senão o padrão."""
        if idade is not None:
            candidatos = [
                r for r in self.protocolos.values()
                if (r.tabela.get("sugerir_por_idade") or r.tabela_id == self.padrao_id) and r.idade_min <= idade <= r.idade_max
            ]
            if candidatos:
                return min(candidatos, key=lambda r: (r.idade_max - r.idade_min, r.tabela_id))
        return self.protocolos[self.geral_id] if self.geral_id else self.padrao

    def para_cliente(self) -> dict[str, Any]:
        """Payload enviado ao navegador (que classifica offline com as mesmas regras).

        ``tabela`` repete o protocolo padrão para aparelhos com versão anterior do aplicativo."""
        return {
            "versao": self.versao_hash,
            "catalogo": self.catalogo,
            "tabelas": {pid: r.tabela for pid, r in self.protocolos.items()},
            "padrao": self.padrao_id,
            "geral": self.geral_id,
            "tabela": self.padrao.tabela,
        }


def _validar_catalogo(catalogo: dict[str, Any]) -> None:
    itens = catalogo.get("itens")
    if not isinstance(itens, dict) or not itens:
        raise ReferenciaInvalida("catalogo-testes.json: 'itens' ausente ou vazio.")
    for codigo, item in itens.items():
        for chave in ("nome", "tipo", "unidade", "casas_decimais"):
            if chave not in item:
                raise ReferenciaInvalida(f"catálogo, item '{codigo}': campo obrigatório '{chave}' ausente.")
        if item["tipo"] not in ("medida", "indice", "teste"):
            raise ReferenciaInvalida(f"catálogo, item '{codigo}': tipo inválido '{item['tipo']}'.")
        if item["tipo"] != "indice":
            val = item.get("validacao") or {}
            if not ("min" in val and "max" in val and val["min"] < val["max"]):
                raise ReferenciaInvalida(f"catálogo, item '{codigo}': 'validacao' precisa de min < max.")
        if item["tipo"] == "teste" and item.get("sentido") not in ("maior_melhor", "menor_melhor"):
            raise ReferenciaInvalida(f"catálogo, item '{codigo}': 'sentido' deve ser maior_melhor ou menor_melhor.")
    for dia in catalogo.get("ordem_aplicacao", {}).get("dias", []):
        for codigo in dia["itens"]:
            if codigo not in itens:
                raise ReferenciaInvalida(f"ordem de aplicação cita item inexistente '{codigo}'.")


def _validar_idades(nome: str, por_sexo: dict[str, Any], idade_min: int, idade_max: int) -> None:
    for sexo in SEXOS:
        if sexo not in por_sexo:
            raise ReferenciaInvalida(f"{nome}: faltam os valores para o sexo '{sexo}'.")
        for idade in range(idade_min, idade_max + 1):
            if str(idade) not in por_sexo[sexo]:
                raise ReferenciaInvalida(f"{nome}: falta a idade {idade} para o sexo '{sexo}'.")


def _normalizar_tabela(tabela: dict[str, Any]) -> None:
    """Protocolos podem omitir os blocos de critérios que não usam (ex.: só ``faixas``)."""
    tabela.setdefault("saude", {})
    tabela["saude"].setdefault("rotulos", {"saudavel": "Zona saudável", "risco": "Zona de risco à saúde"})
    tabela["saude"].setdefault("regra_igualdade", "saudavel")
    tabela["saude"].setdefault("criterios", {})
    tabela.setdefault("desempenho", {})
    tabela["desempenho"].setdefault("categorias", [])
    tabela["desempenho"].setdefault("criterios", {})
    tabela.setdefault("faixas", {})


def _validar_faixas(nome: str, lista: Any) -> None:
    if not isinstance(lista, list) or len(lista) < 2:
        raise ReferenciaInvalida(f"{nome}: informe ao menos duas faixas.")
    codigos = set()
    anterior: float | None = None
    for posicao, faixa in enumerate(lista):
        for chave in ("codigo", "rotulo", "nivel"):
            if not isinstance(faixa.get(chave), str) or not faixa[chave]:
                raise ReferenciaInvalida(f"{nome}, faixa {posicao + 1}: campo '{chave}' ausente.")
        if faixa["nivel"] not in NIVEIS_FAIXA:
            raise ReferenciaInvalida(f"{nome}, faixa '{faixa['codigo']}': nível deve ser um de {NIVEIS_FAIXA}.")
        if faixa["codigo"] in codigos:
            raise ReferenciaInvalida(f"{nome}: código de faixa repetido '{faixa['codigo']}'.")
        codigos.add(faixa["codigo"])
        if posicao == 0:
            if "a_partir_de" in faixa:
                raise ReferenciaInvalida(f"{nome}: a primeira faixa não tem limite inferior ('a_partir_de').")
            continue
        limite = faixa.get("a_partir_de")
        if isinstance(limite, bool) or not isinstance(limite, (int, float)):
            raise ReferenciaInvalida(f"{nome}, faixa '{faixa['codigo']}': 'a_partir_de' deve ser um número.")
        if not isinstance(faixa.get("inclusivo"), bool):
            raise ReferenciaInvalida(f"{nome}, faixa '{faixa['codigo']}': 'inclusivo' deve ser true (≥) ou false (>).")
        if anterior is not None and limite <= anterior:
            raise ReferenciaInvalida(f"{nome}: limites das faixas fora de ordem crescente.")
        anterior = float(limite)


def _validar_tabela(tabela: dict[str, Any], catalogo: dict[str, Any]) -> None:
    for chave in ("id", "titulo", "versao", "fonte", "faixa_etaria"):
        if chave not in tabela:
            raise ReferenciaInvalida(f"tabela: campo obrigatório '{chave}' ausente.")
    if not isinstance(tabela["fonte"], dict) or not tabela["fonte"].get("citacao"):
        raise ReferenciaInvalida("tabela: 'fonte.citacao' é obrigatória (documente a origem dos critérios).")
    idade_min, idade_max = int(tabela["faixa_etaria"]["min"]), int(tabela["faixa_etaria"]["max"])
    if not 0 <= idade_min <= idade_max <= 120:
        raise ReferenciaInvalida("tabela: faixa etária inválida.")
    _normalizar_tabela(tabela)
    itens = catalogo["itens"]

    if "itens" in tabela:
        if not isinstance(tabela["itens"], list) or not tabela["itens"]:
            raise ReferenciaInvalida("tabela: 'itens' deve ser uma lista não vazia.")
        for codigo in tabela["itens"]:
            if codigo not in itens:
                raise ReferenciaInvalida(f"tabela: item inexistente no catálogo '{codigo}'.")
        for codigo in tabela["itens"]:
            for dep in itens[codigo].get("depende_de", []):
                if dep not in tabela["itens"]:
                    raise ReferenciaInvalida(f"tabela: o índice '{codigo}' depende de '{dep}', que não está no protocolo.")
    do_protocolo = set(_itens_do_protocolo(tabela, catalogo))
    if "ordem_aplicacao" in tabela:
        for dia in tabela["ordem_aplicacao"].get("dias", []):
            for codigo in dia["itens"]:
                if codigo not in do_protocolo or itens[codigo]["tipo"] == "indice":
                    raise ReferenciaInvalida(f"tabela: ordem de aplicação cita item fora do protocolo '{codigo}'.")
    criterios_por_item: dict[str, int] = {}
    for bloco in ("saude", "desempenho", "faixas"):
        criterios = tabela[bloco]["criterios"] if bloco != "faixas" else tabela["faixas"]
        for codigo in criterios:
            if codigo not in do_protocolo:
                raise ReferenciaInvalida(f"{bloco}/{codigo}: item fora do protocolo ou inexistente no catálogo.")
            criterios_por_item[codigo] = criterios_por_item.get(codigo, 0) + 1
    if any(n > 1 for c, n in criterios_por_item.items() if c in tabela["faixas"]):
        raise ReferenciaInvalida("tabela: um item com 'faixas' não pode ter também critério de saúde ou desempenho.")

    if tabela["saude"].get("regra_igualdade") not in ("saudavel", "risco"):
        raise ReferenciaInvalida("tabela.saude.regra_igualdade deve ser 'saudavel' ou 'risco'.")
    for codigo, crit in tabela["saude"]["criterios"].items():
        nome = f"saúde/{codigo}"
        if crit.get("risco_quando") not in ("acima", "abaixo"):
            raise ReferenciaInvalida(f"{nome}: 'risco_quando' deve ser 'acima' ou 'abaixo'.")
        _validar_idades(nome, crit["cortes"], idade_min, idade_max)
        for sexo in SEXOS:
            for idade, corte in crit["cortes"][sexo].items():
                if not isinstance(corte, (int, float)) or corte <= 0:
                    raise ReferenciaInvalida(f"{nome} {sexo} {idade}: ponto de corte inválido ({corte!r}).")

    if tabela["desempenho"]["criterios"]:
        categorias = [c["codigo"] for c in tabela["desempenho"]["categorias"]]
        if tuple(categorias) != CATEGORIAS_DESEMPENHO:
            raise ReferenciaInvalida(f"desempenho.categorias deve ser exatamente {CATEGORIAS_DESEMPENHO}.")
    for codigo, crit in tabela["desempenho"]["criterios"].items():
        nome = f"desempenho/{codigo}"
        sentido = crit.get("sentido")
        if sentido != itens[codigo].get("sentido"):
            raise ReferenciaInvalida(f"{nome}: sentido '{sentido}' difere do catálogo.")
        ordem = CORTES_MAIOR_MELHOR if sentido == "maior_melhor" else CORTES_MENOR_MELHOR
        _validar_idades(nome, crit["cortes"], idade_min, idade_max)
        for sexo in SEXOS:
            for idade, cortes in crit["cortes"][sexo].items():
                try:
                    valores = [float(cortes[c]) for c in ordem]
                except (KeyError, TypeError, ValueError) as exc:
                    raise ReferenciaInvalida(f"{nome} {sexo} {idade}: precisa de {ordem}.") from exc
                if valores != sorted(valores) or len(set(valores)) != len(valores):
                    raise ReferenciaInvalida(
                        f"{nome} {sexo} {idade}: limites fora de ordem crescente {dict(zip(ordem, valores, strict=True))}."
                    )

    for codigo, crit in tabela["faixas"].items():
        nome = f"faixas/{codigo}"
        if not crit.get("fonte"):
            raise ReferenciaInvalida(f"{nome}: 'fonte' é obrigatória.")
        por_sexo = crit.get("por_sexo")
        if not isinstance(por_sexo, bool) or not isinstance(crit.get("faixas"), dict):
            raise ReferenciaInvalida(f"{nome}: precisa de 'por_sexo' (true/false) e 'faixas'.")
        chaves = SEXOS if por_sexo else ("todos",)
        if set(crit["faixas"]) != set(chaves):
            raise ReferenciaInvalida(f"{nome}: 'faixas' deve ter exatamente as chaves {chaves}.")
        for chave in chaves:
            _validar_faixas(f"{nome} ({chave})", crit["faixas"][chave])


def _itens_do_protocolo(tabela: dict[str, Any], catalogo: dict[str, Any]) -> list[str]:
    """Itens do protocolo na ordem do catálogo. Sem a lista ``itens`` (formato anterior, PROESP-Br),
    valem os itens da ordem de aplicação do catálogo e os índices cujas dependências estão nela."""
    itens = catalogo["itens"]
    if "itens" in tabela:
        escolhidos = set(tabela["itens"])
    else:
        escolhidos = {c for dia in catalogo.get("ordem_aplicacao", {}).get("dias", []) for c in dia["itens"]}
        escolhidos |= {c for c, m in itens.items() if m["tipo"] == "indice" and set(m.get("depende_de", [])) <= escolhidos}
    return [c for c in itens if c in escolhidos]


def _montar(catalogo: dict[str, Any], tabela: dict[str, Any], versao: str, disponiveis: tuple[str, ...]) -> Referencia:
    codigos = _itens_do_protocolo(tabela, catalogo)
    cat = {
        **catalogo,
        "itens": {c: catalogo["itens"][c] for c in codigos},
        "ordem_aplicacao": tabela.get("ordem_aplicacao") or catalogo.get("ordem_aplicacao", {"dias": []}),
    }
    return Referencia(catalogo=cat, tabela=tabela, versao_hash=versao, tabelas_disponiveis=disponiveis)


def carregar_conjunto(diretorio: Path) -> ConjuntoReferencias:
    """Lê e valida o catálogo e todos os protocolos. Lança ``ReferenciaInvalida`` se algo estiver errado
    (um único arquivo inválido recusa o conjunto inteiro, para não classificar com dados parciais)."""
    caminho_catalogo = diretorio / "catalogo-testes.json"
    try:
        bruto_catalogo = caminho_catalogo.read_bytes()
        catalogo = json.loads(bruto_catalogo.decode("utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ReferenciaInvalida(f"Não foi possível ler {caminho_catalogo}: {exc}") from exc
    _validar_catalogo(catalogo)

    tabelas_dir = diretorio / "tabelas"
    caminhos = sorted(tabelas_dir.glob("*.json"))
    disponiveis = tuple(p.stem for p in caminhos)
    padrao_id = catalogo.get("tabela_ativa")
    if padrao_id not in disponiveis:
        raise ReferenciaInvalida(f"Tabela ativa '{padrao_id}' não encontrada em {tabelas_dir}.")
    geral_id = catalogo.get("protocolo_geral")
    if geral_id is not None and geral_id not in disponiveis:
        raise ReferenciaInvalida(f"Protocolo geral '{geral_id}' não encontrado em {tabelas_dir}.")

    hash_ = hashlib.sha256(bruto_catalogo)
    tabelas: dict[str, dict[str, Any]] = {}
    for caminho in caminhos:
        try:
            bruto = caminho.read_bytes()
            tabela = json.loads(bruto.decode("utf-8"))
        except (OSError, json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise ReferenciaInvalida(f"Não foi possível ler {caminho}: {exc}") from exc
        if not isinstance(tabela, dict) or tabela.get("id") != caminho.stem:
            raise ReferenciaInvalida(f"{caminho.name}: o campo 'id' deve ser '{caminho.stem}'.")
        try:
            _validar_tabela(tabela, catalogo)
        except ReferenciaInvalida as exc:
            raise ReferenciaInvalida(f"{caminho.name}: {exc}") from exc
        hash_.update(b"\0" + caminho.name.encode() + b"\0" + bruto)
        tabelas[caminho.stem] = tabela

    versao = hash_.hexdigest()[:16]
    protocolos = {pid: _montar(catalogo, t, versao, disponiveis) for pid, t in tabelas.items()}
    return ConjuntoReferencias(catalogo=catalogo, protocolos=protocolos, padrao_id=padrao_id, geral_id=geral_id,
                               versao_hash=versao)


def carregar(diretorio: Path) -> Referencia:
    """Protocolo padrão (PROESP-Br), validado junto com todos os demais."""
    return carregar_conjunto(diretorio).padrao


class ProvedorReferencia:
    """Mantém a referência em memória e recarrega quando os arquivos mudam."""

    def __init__(self, diretorio: Path):
        self.diretorio = diretorio
        self._lock = threading.Lock()
        self._assinatura: tuple | None = None
        self._atual: ConjuntoReferencias | None = None
        self.ultimo_erro: str | None = None

    def _assinatura_arquivos(self) -> tuple:
        arquivos = [self.diretorio / "catalogo-testes.json", *sorted((self.diretorio / "tabelas").glob("*.json"))]
        return tuple((str(p), p.stat().st_mtime_ns, p.stat().st_size) for p in arquivos if p.exists())

    def obter(self) -> ConjuntoReferencias:
        assinatura = self._assinatura_arquivos()
        if assinatura == self._assinatura and self._atual is not None:
            return self._atual
        with self._lock:
            if assinatura == self._assinatura and self._atual is not None:
                return self._atual
            try:
                nova = carregar_conjunto(self.diretorio)
            except ReferenciaInvalida as exc:
                self.ultimo_erro = str(exc)
                if self._atual is None:
                    raise
                logger.error("Tabela de referência inválida; mantendo a versão anterior: %s", exc)
                self._assinatura = assinatura
                return self._atual
            if self._atual is not None and nova.versao_hash != self._atual.versao_hash:
                logger.info("Referências recarregadas (versão %s).", nova.versao_hash)
            self._atual, self._assinatura, self.ultimo_erro = nova, assinatura, None
            return nova
