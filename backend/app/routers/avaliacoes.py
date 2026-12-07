"""Avaliações, processamento/classificação e relatório (RF05–RF34, RF37, RF40)."""
from __future__ import annotations

from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import get_db, get_ref, usuario_atual
from ..domain.referencia import ConjuntoReferencias
from ..models import Aluno, Avaliacao, Instituicao, Usuario, novo_id
from ..services import acesso, auditoria, registros
from ..services.erros import ErroNegocio
from ..services.relatorio_pdf import gerar_pdf

router = APIRouter(prefix="/api/avaliacoes", tags=["avaliações"])


def _com_processamento(ref: ConjuntoReferencias, av: Avaliacao) -> dict[str, Any]:
    return {**registros.avaliacao_dict(av), "processado": registros.processar(ref, av)}


@router.get("")
def listar(
    aluno_id: str | None = None,
    instituicao_id: str | None = None,
    desde: date | None = None,
    ate: date | None = None,
    turma: str | None = Query(None, max_length=40),
    serie: str | None = Query(None, max_length=40),
    status: Literal["em_andamento", "concluida"] | None = None,
    db: Session = Depends(get_db),
    usuario: Usuario = Depends(usuario_atual),
) -> list[dict[str, Any]]:
    consulta = (
        select(Avaliacao).join(Aluno, Avaliacao.aluno_id == Aluno.id)
        .where(Avaliacao.excluido_em.is_(None), Aluno.excluido_em.is_(None))
        .order_by(Avaliacao.data_avaliacao.desc(), Avaliacao.criado_em.desc())
    )
    permitidas = acesso.instituicoes_permitidas(db, usuario)
    if permitidas is not None:
        consulta = consulta.where(Aluno.instituicao_id.in_(permitidas))
    if aluno_id:
        consulta = consulta.where(Avaliacao.aluno_id == aluno_id)
    if instituicao_id:
        consulta = consulta.where(Aluno.instituicao_id == instituicao_id)
    if desde:
        consulta = consulta.where(Avaliacao.data_avaliacao >= desde)
    if ate:
        consulta = consulta.where(Avaliacao.data_avaliacao <= ate)
    if turma:  # turma/série registradas na data da avaliação (histórico não muda se o aluno trocar de turma)
        consulta = consulta.where(Avaliacao.turma_na_avaliacao == turma)
    if serie:
        consulta = consulta.where(Avaliacao.serie_na_avaliacao == serie)
    if status:
        consulta = consulta.where(Avaliacao.status == status)
    return [registros.avaliacao_dict(av) for av in db.scalars(consulta)]


@router.get("/{avaliacao_id}/resultados")
def resultados_gravados(avaliacao_id: str, db: Session = Depends(get_db),
                        usuario: Usuario = Depends(usuario_atual)) -> dict[str, Any]:
    """Resultados como estão gravados: valor, unidade, origem, classificação do momento e datas."""
    av = acesso.obter_avaliacao(db, usuario, avaliacao_id)
    return {
        "avaliacao_id": av.id, "data_avaliacao": av.data_avaliacao.isoformat(),
        "idade_na_avaliacao": av.idade_na_avaliacao, "status": av.status,
        "resultados": [registros.resultado_dict(r) for r in av.resultados],
    }


@router.get("/{avaliacao_id}")
def obter(avaliacao_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual),
          ref: ConjuntoReferencias = Depends(get_ref)) -> dict[str, Any]:
    return _com_processamento(ref, acesso.obter_avaliacao(db, usuario, avaliacao_id))


@router.post("", status_code=201)
def criar(dados: dict[str, Any], db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual),
          ref: ConjuntoReferencias = Depends(get_ref)) -> dict[str, Any]:
    av = registros.salvar_avaliacao(db, usuario, ref, novo_id(), dados, None)
    db.commit()
    return _com_processamento(ref, av)


@router.put("/{avaliacao_id}")
def editar(
    avaliacao_id: str, dados: dict[str, Any], versao_base: int = Query(..., ge=1),
    db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual), ref: ConjuntoReferencias = Depends(get_ref),
) -> dict[str, Any]:
    acesso.obter_avaliacao(db, usuario, avaliacao_id)
    av = registros.salvar_avaliacao(db, usuario, ref, avaliacao_id, dados, versao_base)
    db.commit()
    return _com_processamento(ref, av)


@router.delete("/{avaliacao_id}", status_code=204)
def excluir(avaliacao_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual)) -> None:
    acesso.obter_avaliacao(db, usuario, avaliacao_id)
    registros.excluir_avaliacao(db, usuario, avaliacao_id)
    db.commit()


@router.get("/{avaliacao_id}/relatorio.pdf")
def relatorio_pdf(
    avaliacao_id: str, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual), ref: ConjuntoReferencias = Depends(get_ref)
) -> Response:
    return resposta_pdf(db, ref, usuario, acesso.obter_avaliacao(db, usuario, avaliacao_id))


def resposta_pdf(db: Session, ref: ConjuntoReferencias, usuario: Usuario, av: Avaliacao) -> Response:
    """Relatório individual em PDF de uma avaliação cujo acesso já foi conferido por quem chama."""
    proc = registros.processar(ref, av)
    if proc["resumo"]["registrados"] == 0:
        raise ErroNegocio("A avaliação ainda não tem nenhum resultado registrado; não há relatório a gerar.")
    anterior = db.scalars(
        select(Avaliacao)
        .where(Avaliacao.aluno_id == av.aluno_id, Avaliacao.excluido_em.is_(None), Avaliacao.id != av.id,
               Avaliacao.data_avaliacao <= av.data_avaliacao)
        .order_by(Avaliacao.data_avaliacao.desc(), Avaliacao.criado_em.desc())
        .limit(1)
    ).first()
    if anterior is not None and anterior.data_avaliacao == av.data_avaliacao and anterior.criado_em > av.criado_em:
        anterior = None
    inst = db.get(Instituicao, av.aluno.instituicao_id)
    avaliador = db.get(Usuario, av.avaliador_id) if av.avaliador_id else None
    pdf = gerar_pdf(
        registros.protocolo_de(ref, av),
        aluno=registros.aluno_dict(av.aluno),
        instituicao=registros.instituicao_dict(inst) if inst else None,
        avaliacao=registros.avaliacao_dict(av),
        processado=proc,
        anterior=registros.avaliacao_dict(anterior) if anterior else None,
        anterior_processado=registros.processar(ref, anterior) if anterior else None,
        avaliador_nome=avaliador.nome if avaliador else None,
    )
    auditoria.registrar(db, usuario.id, "exportar_pdf", "avaliacao", av.id)
    db.commit()
    nome = f"relatorio-avaliacao-{av.data_avaliacao.isoformat()}.pdf"
    return Response(
        pdf, media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{nome}"', "Cache-Control": "no-store"},
    )
