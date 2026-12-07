"""Consulta de resultados gravados por aluno, turma, instituição, item e período (histórico)."""
from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import get_db, usuario_atual
from ..models import Aluno, Avaliacao, Resultado, Usuario
from ..services import acesso, registros
from ..services.erros import ErroValidacao

router = APIRouter(prefix="/api", tags=["consultas"])
LIMITE_MAXIMO = 5000


@router.get("/resultados")
def consultar_resultados(
    item: str | None = Query(None, max_length=40, description="código do catálogo, ex.: corrida_6min ou imc"),
    aluno_id: str | None = None,
    instituicao_id: str | None = None,
    turma: str | None = Query(None, max_length=40),
    serie: str | None = Query(None, max_length=40),
    desde: date | None = None,
    ate: date | None = None,
    limite: int = Query(1000, ge=1, le=LIMITE_MAXIMO),
    db: Session = Depends(get_db),
    usuario: Usuario = Depends(usuario_atual),
) -> dict[str, Any]:
    """Uma linha por resultado, em ordem cronológica — base para acompanhar a evolução de um aluno
    ou de uma turma num teste. Respeita o escopo do usuário (instituições vinculadas)."""
    if desde and ate and desde > ate:
        raise ErroValidacao("desde: a data inicial é posterior à final.")
    consulta = (
        select(Resultado, Avaliacao, Aluno)
        .join(Avaliacao, Resultado.avaliacao_id == Avaliacao.id)
        .join(Aluno, Avaliacao.aluno_id == Aluno.id)
        .where(Avaliacao.excluido_em.is_(None), Aluno.excluido_em.is_(None))
        .order_by(Avaliacao.data_avaliacao, Aluno.nome, Avaliacao.criado_em, Resultado.item)
        .limit(limite + 1)
    )
    permitidas = acesso.instituicoes_permitidas(db, usuario)
    if permitidas is not None:
        consulta = consulta.where(Aluno.instituicao_id.in_(permitidas))
    filtros = [
        (item, lambda: Resultado.item == item), (aluno_id, lambda: Avaliacao.aluno_id == aluno_id),
        (instituicao_id, lambda: Aluno.instituicao_id == instituicao_id),
        (turma, lambda: Avaliacao.turma_na_avaliacao == turma), (serie, lambda: Avaliacao.serie_na_avaliacao == serie),
        (desde, lambda: Avaliacao.data_avaliacao >= desde), (ate, lambda: Avaliacao.data_avaliacao <= ate),
    ]
    for valor, condicao in filtros:
        if valor:
            consulta = consulta.where(condicao())
    linhas = db.execute(consulta).all()
    return {
        "truncado": len(linhas) > limite,
        "resultados": [
            {
                **registros.resultado_dict(r),
                "avaliacao_id": av.id, "data_avaliacao": av.data_avaliacao.isoformat(),
                "idade_na_avaliacao": av.idade_na_avaliacao,
                "serie": av.serie_na_avaliacao, "turma": av.turma_na_avaliacao,
                "aluno_id": al.id, "aluno_nome": al.nome, "sexo": al.sexo, "instituicao_id": al.instituicao_id,
            }
            for r, av, al in linhas[:limite]
        ],
    }
