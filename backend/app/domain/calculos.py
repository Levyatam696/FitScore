"""Cálculos determinísticos: arredondamento, idade, IMC e RCE.

Todas as contas usam ``Decimal`` para evitar erros de ponto flutuante binário
(ex.: 2.675 arredondado para 2 casas deve resultar 2.68, não 2.67).
"""
from __future__ import annotations

from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation


def _dec(valor: float | int | str | Decimal) -> Decimal:
    if isinstance(valor, Decimal):
        return valor
    try:
        # str() preserva a representação decimal "humana" do float (ex.: 2.675)
        return Decimal(str(valor))
    except InvalidOperation as exc:  # pragma: no cover - entrada já validada
        raise ValueError(f"Valor numérico inválido: {valor!r}") from exc


def arredondar(valor: float | int | str | Decimal, casas: int) -> float:
    """Arredonda "meio para cima" (ROUND_HALF_UP) com o número de casas indicado."""
    quantum = Decimal(1).scaleb(-casas)
    return float(_dec(valor).quantize(quantum, rounding=ROUND_HALF_UP))


def idade_em(data_nascimento: date, data_referencia: date) -> int:
    """Idade em anos completos na data de referência (data da avaliação).

    Quem nasceu em 29/02 completa anos em 01/03 nos anos não bissextos,
    pois só então o par (mês, dia) de referência ultrapassa (2, 29).
    """
    if data_referencia < data_nascimento:
        raise ValueError("A data da avaliação é anterior à data de nascimento.")
    anos = data_referencia.year - data_nascimento.year
    if (data_referencia.month, data_referencia.day) < (data_nascimento.month, data_nascimento.day):
        anos -= 1
    return anos


def calcular_imc(massa_kg: float, estatura_cm: float, casas: int = 1) -> float:
    """IMC = massa (kg) / estatura (m)². Manual PROESP-Br 2021, p. 9."""
    massa, estatura = _dec(massa_kg), _dec(estatura_cm)
    if massa <= 0 or estatura <= 0:
        raise ValueError("Massa corporal e estatura devem ser positivas.")
    estatura_m = estatura / Decimal(100)
    return arredondar(massa / (estatura_m * estatura_m), casas)


def calcular_rce(cintura_cm: float, estatura_cm: float, casas: int = 2) -> float:
    """RCE = perímetro da cintura (cm) / estatura (cm). Manual PROESP-Br 2021, p. 9."""
    cintura, estatura = _dec(cintura_cm), _dec(estatura_cm)
    if cintura <= 0 or estatura <= 0:
        raise ValueError("Perímetro da cintura e estatura devem ser positivos.")
    return arredondar(cintura / estatura, casas)


def calcular_rcq(cintura_cm: float, quadril_cm: float, casas: int = 2) -> float:
    """RCQ = perímetro da cintura (cm) / perímetro do quadril (cm) (OMS, 2008)."""
    cintura, quadril = _dec(cintura_cm), _dec(quadril_cm)
    if cintura <= 0 or quadril <= 0:
        raise ValueError("Perímetros da cintura e do quadril devem ser positivos.")
    return arredondar(cintura / quadril, casas)
