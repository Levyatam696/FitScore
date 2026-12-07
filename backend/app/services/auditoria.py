"""Registro de auditoria. Nunca inclua nomes, datas de nascimento ou valores de alunos nos detalhes."""
from __future__ import annotations

import logging
from typing import Any

from sqlalchemy.orm import Session

from ..models import RegistroAuditoria

logger = logging.getLogger("fitscore.auditoria")


def registrar(
    db: Session,
    usuario_id: str | None,
    acao: str,
    entidade: str,
    entidade_id: str | None = None,
    detalhes: dict[str, Any] | None = None,
) -> None:
    db.add(RegistroAuditoria(usuario_id=usuario_id, acao=acao, entidade=entidade, entidade_id=entidade_id, detalhes=detalhes))
    # Log de aplicação apenas com identificadores opacos (sem dados pessoais).
    logger.info("acao=%s entidade=%s id=%s usuario=%s", acao, entidade, entidade_id, usuario_id)
