"""Sincronização offline (RF38): envio de mutações enfileiradas e recebimento de alterações.

Protocolo (ver docs/sincronizacao.md):

* ``push``: o navegador envia mutações na ordem em que foram feitas. Cada uma tem
  um ``mutacao_id`` único; reenviar a mesma mutação não a aplica duas vezes.
  Toda edição informa a ``versao_base``; se o servidor tiver uma versão mais nova,
  responde ``conflito`` com o registro atual para o usuário (ou o navegador,
  quando os campos alterados não se sobrepõem) decidir.
* ``pull``: devolve tudo o que mudou desde o cursor ``desde`` (número de
  sequência global), já filtrado pelas instituições que o usuário pode acessar.
"""
from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..domain.referencia import ConjuntoReferencias
from ..models import Aluno, Avaliacao, Eliminacao, Instituicao, MutacaoSincronizada, Usuario
from ..schemas import Mutacao, ResultadoMutacao
from . import acesso, registros
from .erros import Conflito, ErroNegocio

logger = logging.getLogger(__name__)


def _aplicar(db: Session, usuario: Usuario, ref: ConjuntoReferencias, m: Mutacao) -> Any:
    if m.operacao == "excluir":
        funcoes = {
            "instituicao": registros.excluir_instituicao,
            "aluno": registros.excluir_aluno,
            "avaliacao": registros.excluir_avaliacao,
        }
        return funcoes[m.entidade](db, usuario, m.id)
    dados = registros.sem_campos_do_servidor(m.dados or {})
    if m.entidade == "instituicao":
        return registros.salvar_instituicao(db, usuario, m.id, dados, m.versao_base, m.forcar)
    if m.entidade == "aluno":
        return registros.salvar_aluno(db, usuario, m.id, dados, m.versao_base, m.forcar, refs=ref)
    return registros.salvar_avaliacao(db, usuario, ref, m.id, dados, m.versao_base, m.forcar)


def push(db: Session, usuario: Usuario, ref: ConjuntoReferencias, mutacoes: list[Mutacao]) -> list[ResultadoMutacao]:
    resultados: list[ResultadoMutacao] = []
    for m in mutacoes:
        anterior = db.get(MutacaoSincronizada, m.mutacao_id)
        if anterior is not None:
            if anterior.usuario_id != usuario.id:
                resultados.append(ResultadoMutacao(mutacao_id=m.mutacao_id, status="erro", entidade=m.entidade, id=m.id,
                                                   erro="Identificador de mutação já utilizado."))
                continue
            resultados.append(ResultadoMutacao(**{**anterior.resultado, "status": "duplicada"}))
            continue
        try:
            registro = _aplicar(db, usuario, ref, m)
            serial = registros.SERIALIZADORES[m.entidade](registro) if registro is not None else None
            res = ResultadoMutacao(
                mutacao_id=m.mutacao_id, status="aplicada", entidade=m.entidade, id=m.id,
                versao=serial["versao"] if serial else None, registro=serial,
            )
            db.add(MutacaoSincronizada(mutacao_id=m.mutacao_id, usuario_id=usuario.id, resultado=res.model_dump(mode="json")))
            db.commit()
        except Conflito as exc:
            db.rollback()
            res = ResultadoMutacao(mutacao_id=m.mutacao_id, status="conflito", entidade=m.entidade, id=m.id,
                                   versao=(exc.registro or {}).get("versao"), registro=exc.registro, erro=exc.mensagem)
        except ErroNegocio as exc:
            db.rollback()
            res = ResultadoMutacao(mutacao_id=m.mutacao_id, status="erro", entidade=m.entidade, id=m.id, erro=exc.mensagem)
        except IntegrityError:
            db.rollback()
            logger.warning("Mutação %s (%s) violou uma restrição de integridade.", m.mutacao_id, m.entidade)
            res = ResultadoMutacao(mutacao_id=m.mutacao_id, status="erro", entidade=m.entidade, id=m.id,
                                   erro=registros.MENSAGEM_INTEGRIDADE)
        except Exception:
            db.rollback()
            logger.exception("Falha inesperada ao aplicar mutação %s (%s)", m.mutacao_id, m.entidade)
            res = ResultadoMutacao(mutacao_id=m.mutacao_id, status="erro", entidade=m.entidade, id=m.id,
                                   erro="Erro interno ao processar este registro. Tente novamente mais tarde.")
        resultados.append(res)
    return resultados


def pull(db: Session, usuario: Usuario, desde: int, limite: int = 500) -> dict[str, Any]:
    escopo = acesso.escopo_ids(db, usuario)
    consultas = {
        "instituicoes": (
            select(Instituicao).where(Instituicao.seq > desde, Instituicao.id.in_(escopo)),
            Instituicao, registros.instituicao_dict,
        ),
        "alunos": (
            select(Aluno).where(Aluno.seq > desde, Aluno.instituicao_id.in_(escopo)),
            Aluno, registros.aluno_dict,
        ),
        "avaliacoes": (
            select(Avaliacao).join(Aluno, Avaliacao.aluno_id == Aluno.id).where(Avaliacao.seq > desde, Aluno.instituicao_id.in_(escopo)),
            Avaliacao, registros.avaliacao_dict,
        ),
    }
    linhas: dict[str, list[Any]] = {}
    teto: int | None = None
    for chave, (consulta, modelo, _) in consultas.items():
        itens = list(db.scalars(consulta.order_by(modelo.seq).limit(limite)))
        linhas[chave] = itens
        if len(itens) == limite:
            teto = itens[-1].seq if teto is None else min(teto, itens[-1].seq)
    elim = list(db.scalars(select(Eliminacao).where(Eliminacao.seq > desde).order_by(Eliminacao.seq).limit(limite)))
    if len(elim) == limite:
        teto = elim[-1].seq if teto is None else min(teto, elim[-1].seq)

    def dentro(seq: int) -> bool:
        return teto is None or seq <= teto

    saida: dict[str, Any] = {}
    cursor = desde
    for chave, (_, _, serial) in consultas.items():
        selecionados = [r for r in linhas[chave] if dentro(r.seq)]
        saida[chave] = [serial(r) for r in selecionados]
        cursor = max([cursor, *(r.seq for r in selecionados)])
    selecionadas = [e for e in elim if dentro(e.seq)]
    saida["eliminacoes"] = [{"entidade": e.entidade, "id": e.registro_id} for e in selecionadas]
    cursor = max([cursor, *(e.seq for e in selecionadas)])
    saida["cursor"] = cursor
    saida["mais"] = teto is not None
    saida["escopo_instituicoes"] = sorted(escopo)
    return saida
