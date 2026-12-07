"""Senhas (Argon2id) e tokens de acesso (JWT HS256)."""
from __future__ import annotations

import re
from datetime import datetime, timedelta, UTC

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_hasher = PasswordHasher()
ALGORITMO = "HS256"


def hash_senha(senha: str) -> str:
    return _hasher.hash(senha)


def verificar_senha(senha: str, senha_hash: str) -> bool:
    try:
        return _hasher.verify(senha_hash, senha)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def validar_forca_senha(senha: str) -> None:
    if len(senha) < 10:
        raise ValueError("A senha deve ter pelo menos 10 caracteres.")
    if not re.search(r"[A-Za-z]", senha) or not re.search(r"\d", senha):
        raise ValueError("A senha deve conter letras e números.")


def criar_token(usuario_id: str, token_versao: int, chave: str, horas: int) -> tuple[str, datetime]:
    expira = datetime.now(UTC) + timedelta(hours=horas)
    payload = {"sub": usuario_id, "tv": token_versao, "exp": expira, "iat": datetime.now(UTC)}
    return jwt.encode(payload, chave, algorithm=ALGORITMO), expira


def decodificar_token(token: str, chave: str) -> dict:
    return jwt.decode(token, chave, algorithms=[ALGORITMO], options={"require": ["sub", "exp", "tv"]})
