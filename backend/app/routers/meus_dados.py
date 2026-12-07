"""Área do aluno: somente leitura dos próprios dados (cadastro, avaliações, classificações, evolução e PDF).

Toda rota recebe o aluno de ``deps.usuario_aluno`` — o vínculo vem da conta, nunca de um id enviado pelo
cliente — e só consulta avaliações desse aluno. Não há rota de escrita.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import get_db, get_ref, usuario_aluno, usuario_autenticado
from ..domain.referencia import ConjuntoReferencias
from ..models import Aluno, Avaliacao, Instituicao, Usuario
from ..services import registros
from .avaliacoes import resposta_pdf

router = APIRouter(prefix="/api/meus-dados", tags=["área do aluno"])


def _avaliacoes(db: Session, aluno: Aluno) -> list[Avaliacao]:
    return list(db.scalars(
        select(Avaliacao).where(Avaliacao.aluno_id == aluno.id, Avaliacao.excluido_em.is_(None))
        .order_by(Avaliacao.data_avaliacao, Avaliacao.criado_em)
    ))


@router.get("")
def meus_dados(aluno: Aluno = Depends(usuario_aluno), db: Session = Depends(get_db),
               ref: ConjuntoReferencias = Depends(get_ref)) -> dict[str, Any]:
    inst = db.get(Instituicao, aluno.instituicao_id)
    avaliacoes = []
    series: dict[str, list[dict[str, Any]]] = {}
    for av in _avaliacoes(db, aluno):
        proc = registros.processar(ref, av)
        avaliacoes.append({
            "id": av.id, "data_avaliacao": av.data_avaliacao.isoformat(), "horario": av.horario, "local": av.local,
            "serie_na_avaliacao": av.serie_na_avaliacao, "turma_na_avaliacao": av.turma_na_avaliacao,
            "status": av.status, "processado": proc,
        })
        for item, dado in proc["itens"].items():
            if dado["valor"] is not None:
                series.setdefault(item, []).append({
                    "avaliacao_id": av.id, "data": av.data_avaliacao.isoformat(), "idade": proc["idade"],
                    "valor": dado["valor"], "saude": (dado.get("saude") or {}).get("status"),
                    "desempenho": (dado.get("desempenho") or {}).get("status"),
                })
    avaliacoes.reverse()  # mais recente primeiro
    return {
        "aluno": {
            "nome": aluno.nome, "sexo": aluno.sexo, "data_nascimento": aluno.data_nascimento.isoformat(),
            "serie": aluno.serie, "turma": aluno.turma, "instituicao": inst.nome if inst else None,
        },
        "avaliacoes": avaliacoes,
        "series": series,
    }


@router.get("/avaliacoes/{avaliacao_id}/relatorio.pdf")
def meu_relatorio(avaliacao_id: str, aluno: Aluno = Depends(usuario_aluno), db: Session = Depends(get_db),
                  ref: ConjuntoReferencias = Depends(get_ref), usuario: Usuario = Depends(usuario_autenticado)) -> Response:
    av = db.get(Avaliacao, avaliacao_id)
    if av is None or av.excluido_em is not None or av.aluno_id != aluno.id:
        # 404 também para avaliações de outros alunos: não revela que existem.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Avaliação não encontrada.")
    return resposta_pdf(db, ref, usuario, av)
