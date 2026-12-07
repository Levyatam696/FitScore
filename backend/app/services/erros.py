from __future__ import annotations

from typing import Any


class ErroNegocio(Exception):
    status_http = 400

    def __init__(self, mensagem: str):
        super().__init__(mensagem)
        self.mensagem = mensagem


class ErroValidacao(ErroNegocio):
    status_http = 422


class NaoEncontrado(ErroNegocio):
    status_http = 404


class AcessoNegado(ErroNegocio):
    status_http = 403


class Conflito(ErroNegocio):
    """A edição foi feita sobre uma versão desatualizada do registro."""

    status_http = 409

    def __init__(self, mensagem: str, registro: dict[str, Any] | None):
        super().__init__(mensagem)
        self.registro = registro
