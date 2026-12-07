"""Instituições e alunos (RF01–RF04, RF35, RF36)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..deps import get_db, get_ref, usuario_atual
from ..domain.referencia import ConjuntoReferencias
from ..models import Aluno, Avaliacao, Instituicao, Usuario, novo_id
from ..services import acesso, registros

router = APIRouter(prefix="/api", tags=["cadastros"])


# ------------------------------------------------------------------ instituições
@router.get("/instituicoes")
def listar_instituicoes(db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> list[dict[str, Any]]:
    consulta = select(Instituicao).where(Instituicao.excluido_em.is_(None)).order_by(Instituicao.nome)
    permitidas = acesso.instituicoes_permitidas(db, usuario)
    if permitidas is not None:
        consulta = consulta.where(Instituicao.id.in_(permitidas))
    return [registros.instituicao_dict(i) for i in db.scalars(consulta)]


@router.get("/instituicoes/{instituicao_id}")
def obter_instituicao(instituicao_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> dict:
    return registros.instituicao_dict(acesso.obter_instituicao(db, usuario, instituicao_id))


@router.post("/instituicoes", status_code=201)
def criar_instituicao(dados: dict[str, Any], db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> dict:
    inst = registros.salvar_instituicao(db, usuario, novo_id(), dados, None)
    db.commit()
    return registros.instituicao_dict(inst)


@router.put("/instituicoes/{instituicao_id}")
def editar_instituicao(
    instituicao_id: str, dados: dict[str, Any], versao_base: int = Query(..., ge=1),
    db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual),
) -> dict:
    acesso.obter_instituicao(db, usuario, instituicao_id)
    inst = registros.salvar_instituicao(db, usuario, instituicao_id, dados, versao_base)
    db.commit()
    return registros.instituicao_dict(inst)


@router.delete("/instituicoes/{instituicao_id}", status_code=204)
def excluir_instituicao(instituicao_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> None:
    acesso.obter_instituicao(db, usuario, instituicao_id)
    registros.excluir_instituicao(db, usuario, instituicao_id)
    db.commit()


# ------------------------------------------------------------------ alunos
@router.get("/alunos")
def listar_alunos(
    instituicao_id: str | None = None,
    busca: str | None = Query(None, max_length=100),
    turma: str | None = Query(None, max_length=40),
    db: Session = Depends(get_db),
    usuario: Usuario = Depends(usuario_atual),
) -> list[dict[str, Any]]:
    consulta = select(Aluno).where(Aluno.excluido_em.is_(None)).order_by(Aluno.nome)
    permitidas = acesso.instituicoes_permitidas(db, usuario)
    if permitidas is not None:
        consulta = consulta.where(Aluno.instituicao_id.in_(permitidas))
    if instituicao_id:
        consulta = consulta.where(Aluno.instituicao_id == instituicao_id)
    if turma:
        consulta = consulta.where(Aluno.turma == turma)
    if busca:
        # "%" e "_" digitados são texto, não curingas do LIKE ("_" sozinho não pode listar todos os alunos).
        literal = busca.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        termo = f"%{literal}%"
        consulta = consulta.where(or_(func.lower(Aluno.nome).like(termo, escape="\\"),
                                      func.lower(Aluno.matricula).like(termo, escape="\\")))
    return [registros.aluno_dict(a) for a in db.scalars(consulta)]


@router.get("/alunos/{aluno_id}")
def obter_aluno(aluno_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> dict:
    return registros.aluno_dict(acesso.obter_aluno(db, usuario, aluno_id))


@router.post("/alunos", status_code=201)
def criar_aluno(dados: dict[str, Any], db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> dict:
    aluno = registros.salvar_aluno(db, usuario, novo_id(), dados, None)
    db.commit()
    return registros.aluno_dict(aluno)


@router.put("/alunos/{aluno_id}")
def editar_aluno(
    aluno_id: str, dados: dict[str, Any], versao_base: int = Query(..., ge=1),
    db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual), ref: ConjuntoReferencias = Depends(get_ref),
) -> dict:
    acesso.obter_aluno(db, usuario, aluno_id)
    aluno = registros.salvar_aluno(db, usuario, aluno_id, dados, versao_base, refs=ref)
    db.commit()
    return registros.aluno_dict(aluno)


@router.delete("/alunos/{aluno_id}", status_code=204)
def excluir_aluno(aluno_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> None:
    acesso.obter_aluno(db, usuario, aluno_id)
    registros.excluir_aluno(db, usuario, aluno_id)
    db.commit()


@router.delete("/alunos/{aluno_id}/definitivo", status_code=204)
def eliminar_aluno(aluno_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> None:
    """Eliminação definitiva a pedido do titular (LGPD). Somente administradores."""
    registros.eliminar_aluno_definitivamente(db, usuario, aluno_id)
    db.commit()


@router.get("/alunos/{aluno_id}/evolucao")
def evolucao(
    aluno_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual), ref: ConjuntoReferencias = Depends(get_ref)
) -> dict[str, Any]:
    """Série histórica de cada item, com classificação em cada data (RF26, RF27)."""
    aluno = acesso.obter_aluno(db, usuario, aluno_id)
    avaliacoes = list(db.scalars(
        select(Avaliacao).where(Avaliacao.aluno_id == aluno.id, Avaliacao.excluido_em.is_(None))
        .order_by(Avaliacao.data_avaliacao, Avaliacao.criado_em)
    ))
    series: dict[str, list[dict[str, Any]]] = {}
    for av in avaliacoes:
        proc = registros.processar(ref, av)
        for item, dado in proc["itens"].items():
            if dado["valor"] is None:
                continue
            series.setdefault(item, []).append({
                "avaliacao_id": av.id,
                "data": av.data_avaliacao.isoformat(),
                "idade": proc["idade"],
                "valor": dado["valor"],
                "saude": (dado.get("saude") or {}).get("status"),
                "desempenho": (dado.get("desempenho") or {}).get("status"),
            })
    return {"aluno_id": aluno.id, "avaliacoes": len(avaliacoes), "series": series}
