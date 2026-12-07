"""Referências, sincronização, auditoria, backups e exportação."""
from __future__ import annotations

import csv
import io
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import Settings
from ..deps import exigir_admin, get_db, get_ref, get_settings, usuario_atual
from ..domain.referencia import ConjuntoReferencias
from ..models import Aluno, Avaliacao, Instituicao, RegistroAuditoria, Usuario
from ..schemas import PushIn, ResultadoMutacao
from ..services import acesso, auditoria, backup, registros, sincronizacao

router = APIRouter(prefix="/api", tags=["sistema"])

# Planilhas executam como fórmula a célula que começa com estes caracteres (injeção de fórmula / CSV injection).
_INICIO_DE_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def _celula(texto: str | None) -> str:
    """Texto digitado por usuários, neutralizado para abrir com segurança no Excel/LibreOffice."""
    if not texto:
        return ""
    return "'" + texto if texto.startswith(_INICIO_DE_FORMULA) else texto


@router.get("/saude")
def saude(request: Request) -> dict[str, Any]:
    prov = request.app.state.referencias
    return {"status": "ok", "referencia": prov.obter().versao_hash, "erro_referencia": prov.ultimo_erro}


@router.get("/referencias")
def referencias(request: Request, response: Response, ref: ConjuntoReferencias = Depends(get_ref)) -> Any:
    """Catálogo + tabela ativa. Pública (não contém dados pessoais) para permitir uso offline desde o primeiro acesso."""
    etag = f'"{ref.versao_hash}"'
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers={"ETag": etag})
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "no-cache"
    return ref.para_cliente()


@router.post("/sync/push", response_model=list[ResultadoMutacao])
def sync_push(
    dados: PushIn, db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual), ref: ConjuntoReferencias = Depends(get_ref)
) -> list[ResultadoMutacao]:
    return sincronizacao.push(db, usuario, ref, dados.mutacoes)


@router.get("/sync/pull")
def sync_pull(
    desde: int = Query(0, ge=0), limite: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual),
) -> dict[str, Any]:
    return sincronizacao.pull(db, usuario, desde, limite)


@router.get("/admin/auditoria")
def listar_auditoria(
    pagina: int = Query(1, ge=1), por_pagina: int = Query(50, ge=1, le=200),
    entidade: str | None = None, usuario_id: str | None = None,
    db: Session = Depends(get_db), _: Usuario = Depends(exigir_admin),
) -> dict[str, Any]:
    consulta = select(RegistroAuditoria).order_by(RegistroAuditoria.momento.desc(), RegistroAuditoria.id.desc())
    if entidade:
        consulta = consulta.where(RegistroAuditoria.entidade == entidade)
    if usuario_id:
        consulta = consulta.where(RegistroAuditoria.usuario_id == usuario_id)
    itens = list(db.scalars(consulta.offset((pagina - 1) * por_pagina).limit(por_pagina + 1)))
    nomes = {u.id: u.nome for u in db.scalars(select(Usuario))}
    return {
        "pagina": pagina,
        "mais": len(itens) > por_pagina,
        "itens": [
            {
                "id": r.id, "momento": r.momento.isoformat(), "usuario_id": r.usuario_id,
                "usuario_nome": nomes.get(r.usuario_id), "acao": r.acao, "entidade": r.entidade,
                "entidade_id": r.entidade_id, "detalhes": r.detalhes,
            }
            for r in itens[:por_pagina]
        ],
    }


@router.get("/admin/sistema")
def info_sistema(request: Request, settings: Settings = Depends(get_settings), _: Usuario = Depends(exigir_admin)) -> dict:
    refs = request.app.state.referencias.obter()
    ref = refs.padrao
    return {
        "ambiente": settings.ambiente,
        "banco": "sqlite" if settings.database_url.startswith("sqlite") else settings.database_url.split(":", 1)[0],
        "referencia": {
            "tabela": ref.tabela_id, "titulo": ref.tabela["titulo"], "versao": ref.tabela["versao"],
            "fonte": ref.tabela["fonte"], "hash": refs.versao_hash, "disponiveis": refs.tabelas_disponiveis,
            "notas_de_transcricao": ref.tabela.get("notas_de_transcricao", []),
            "erro_ultima_recarga": request.app.state.referencias.ultimo_erro,
            "protocolos": [
                {"id": r.tabela_id, "titulo": r.tabela["titulo"], "versao": r.tabela["versao"],
                 "faixa_etaria": [r.idade_min, r.idade_max], "classifica": r.classifica}
                for r in refs.protocolos.values()
            ],
        },
        "backups": backup.listar(settings.backup_dir),
    }


@router.post("/admin/backups", status_code=201)
def criar_backup(settings: Settings = Depends(get_settings), db: Session = Depends(get_db),
                 admin: Usuario = Depends(exigir_admin)) -> dict:
    try:
        caminho = backup.criar(settings.database_url, settings.backup_dir, settings.backup_retencao)
    except RuntimeError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    auditoria.registrar(db, admin.id, "backup", "sistema", None, {"arquivo": caminho.name})
    db.commit()
    return {"arquivo": caminho.name}


@router.get("/exportacao/avaliacoes.csv")
def exportar_csv(instituicao_id: str | None = None, de: date | None = None, ate: date | None = None,
                 turma: str | None = Query(None, max_length=81),
                 situacao: Literal["andamento", "completa", "risco"] | None = None,
                 db: Session = Depends(get_db), usuario: Usuario = Depends(usuario_atual),
                 ref: ConjuntoReferencias = Depends(get_ref)) -> Response:
    """Planilha (CSV ; UTF-8) das avaliações acessíveis ao usuário, com valores e classificações."""
    consulta = (
        select(Avaliacao).join(Aluno, Avaliacao.aluno_id == Aluno.id)
        .where(Avaliacao.excluido_em.is_(None), Aluno.excluido_em.is_(None))
        .order_by(Avaliacao.data_avaliacao, Avaliacao.criado_em)
    )
    if instituicao_id:
        consulta = consulta.where(Aluno.instituicao_id == instituicao_id)
    if de:
        consulta = consulta.where(Avaliacao.data_avaliacao >= de)
    if ate:
        consulta = consulta.where(Avaliacao.data_avaliacao <= ate)
    permitidas = acesso.instituicoes_permitidas(db, usuario)
    if permitidas is not None:
        consulta = consulta.where(Aluno.instituicao_id.in_(permitidas))
    instituicoes = {i.id: i for i in db.scalars(select(Instituicao))}
    # Colunas: todos os itens do catálogo; colunas de classificação para os itens que algum protocolo classifica.
    itens = list(ref.catalogo["itens"])
    protocolos = list(ref.protocolos.values())
    com_saude = {c for r in protocolos for c in r.tabela["saude"]["criterios"]}
    com_desempenho = {c for r in protocolos for c in r.tabela["desempenho"]["criterios"]}
    com_faixa = {c for r in protocolos for c in r.tabela["faixas"]}
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    cab = ["avaliacao_id", "data", "horario", "temperatura_c", "instituicao", "instituicao_codigo", "aluno", "sexo",
           "idade", "serie", "turma", "situacao", "protocolo"]
    for c in itens:
        cab.append(c)
        if c in com_saude:
            cab.append(f"{c}_saude")
        if c in com_desempenho:
            cab.append(f"{c}_desempenho")
        if c in com_faixa:
            cab.append(f"{c}_faixa")
    w.writerow(cab)
    total = 0
    for av in db.scalars(consulta):
        # "turma" do filtro é o rótulo exibido no app: série e turma da data da avaliação (ex.: "5º ano A").
        if turma and " ".join(x for x in (av.serie_na_avaliacao, av.turma_na_avaliacao) if x) != turma:
            continue
        proc = registros.processar(ref, av)
        resumo = proc["resumo"]
        # Mesmos critérios do filtro "Situação" da tela de Avaliações.
        if (situacao == "andamento" and resumo["completa"]) or (situacao == "completa" and not resumo["completa"]) \
                or (situacao == "risco" and not resumo["saude_risco"]):
            continue
        inst = instituicoes.get(av.aluno.instituicao_id)
        linha = [av.id, av.data_avaliacao.isoformat(), _celula(av.horario),
                 "" if av.temperatura_c is None else av.temperatura_c,
                 _celula(inst.nome if inst else None), _celula(inst.codigo if inst else None), _celula(av.aluno.nome),
                 av.aluno.sexo, proc["idade"], _celula(av.serie_na_avaliacao), _celula(av.turma_na_avaliacao),
                 "concluida" if proc["resumo"]["completa"] else "em_andamento", proc["tabela"]]
        protocolo = registros.protocolo_de(ref, av).tabela
        for c in itens:
            d = proc["itens"].get(c)  # None: item fora do protocolo ou não selecionado nesta avaliação
            # Mesma precisão do catálogo (repetições "20", não "20,0"; tempos "4,10"), vírgula decimal.
            casas = int(ref.catalogo["itens"][c]["casas_decimais"])
            linha.append("" if d is None or d["valor"] is None else f"{d['valor']:.{casas}f}".replace(".", ","))
            for bloco, conjunto, criterios in (("saude", com_saude, protocolo["saude"]["criterios"]),
                                               ("desempenho", com_desempenho, protocolo["desempenho"]["criterios"]),
                                               ("faixa", com_faixa, protocolo["faixas"])):
                if c in conjunto:
                    linha.append((d.get(bloco) or {}).get("status", d["status"]) if d is not None and c in criterios else "")
        w.writerow(linha)
        total += 1
    auditoria.registrar(db, usuario.id, "exportar_csv", "avaliacao", None, {"linhas": total})
    db.commit()
    return Response(
        "﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="fitscore-avaliacoes.csv"', "Cache-Control": "no-store"},
    )
