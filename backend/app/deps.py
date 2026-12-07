from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime, timedelta, UTC

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import Settings
from .domain.referencia import ConjuntoReferencias
from .models import Aluno, Usuario
from .security import decodificar_token

_bearer = HTTPBearer(auto_error=False)


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_db(request: Request) -> Iterator[Session]:
    yield from request.app.state.db.sessao()


def get_ref(request: Request) -> ConjuntoReferencias:
    return request.app.state.referencias.obter()


def usuario_autenticado(
    request: Request,
    cred: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> Usuario:
    """Qualquer conta válida (equipe ou aluno). Só para rotas comuns a todos: perfil e troca de senha."""
    nao_autenticado = HTTPException(
        status.HTTP_401_UNAUTHORIZED, "Sessão expirada ou inválida. Entre novamente.", headers={"WWW-Authenticate": "Bearer"}
    )
    if cred is None:
        raise nao_autenticado
    try:
        payload = decodificar_token(cred.credentials, request.app.state.settings.chave_jwt())
    except jwt.PyJWTError:
        raise nao_autenticado from None
    usuario = db.get(Usuario, payload["sub"])
    if usuario is None or not usuario.ativo or usuario.token_versao != payload["tv"]:
        raise nao_autenticado
    _registrar_acesso(db, usuario)
    return usuario


def usuario_atual(usuario: Usuario = Depends(usuario_autenticado)) -> Usuario:
    """Conta da equipe (administrador ou avaliador). Todas as rotas de cadastro, avaliação, sincronização,
    exportação e administração usam esta dependência: uma conta de aluno nunca chega a elas."""
    if usuario.papel == "aluno":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Contas de aluno acessam apenas os próprios resultados.")
    return usuario


def usuario_aluno(usuario: Usuario = Depends(usuario_autenticado), db: Session = Depends(get_db)) -> Aluno:
    """Conta de aluno → o próprio cadastro (e nada além dele)."""
    if usuario.papel != "aluno" or usuario.aluno_id is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Área exclusiva para contas de aluno.")
    aluno = db.get(Aluno, usuario.aluno_id)
    if aluno is None or aluno.excluido_em is not None or not aluno.ativo:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "Seu cadastro de aluno não está disponível. Procure o professor ou a escola.")
    return aluno


INTERVALO_ULTIMO_ACESSO = timedelta(minutes=5)


def _registrar_acesso(db: Session, usuario: Usuario) -> None:
    """Atualiza ``ultimo_acesso`` no máximo a cada 5 minutos (evita uma escrita por requisição)."""
    agora = datetime.now(UTC)
    anterior = usuario.ultimo_acesso
    if anterior is not None and anterior.tzinfo is None:
        anterior = anterior.replace(tzinfo=UTC)  # SQLite devolve datas sem fuso
    if anterior is None or agora - anterior >= INTERVALO_ULTIMO_ACESSO:
        usuario.ultimo_acesso = agora
        db.commit()


def exigir_admin(usuario: Usuario = Depends(usuario_atual)) -> Usuario:
    if usuario.papel != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Acesso restrito a administradores.")
    return usuario
