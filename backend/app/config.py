"""Configuração via variáveis de ambiente (ver .env.example na raiz do projeto)."""
from __future__ import annotations

import logging
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

RAIZ_PROJETO = Path(__file__).resolve().parents[2]
logger = logging.getLogger(__name__)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="FITSCORE_",
        env_file=(RAIZ_PROJETO / ".env", RAIZ_PROJETO / "backend" / ".env"),
        extra="ignore",
    )

    ambiente: str = Field("desenvolvimento", description="desenvolvimento | producao | teste")
    database_url: str = f"sqlite:///{(RAIZ_PROJETO / 'data' / 'fitscore.db').as_posix()}"
    secret_key: str = ""
    token_horas: int = 12
    reference_dir: Path = RAIZ_PROJETO / "reference"
    frontend_dist: Path = RAIZ_PROJETO / "frontend" / "dist"
    backup_dir: Path = RAIZ_PROJETO / "data" / "backups"
    backup_retencao: int = 14
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    # Quando definido, a API só atende requisições que tragam este valor no cabeçalho X-FitScore-Proxy
    # (enviado pelo Worker da Cloudflare). Impede o uso direto do endereço do servidor na nuvem.
    proxy_segredo: str = ""
    login_max_tentativas: int = 5
    login_bloqueio_minutos: int = 15
    admin_email: str | None = None
    admin_senha: str | None = None
    admin_nome: str = "Administrador"

    @field_validator("ambiente")
    @classmethod
    def _ambiente(cls, v: str) -> str:
        if v not in {"desenvolvimento", "producao", "teste"}:
            raise ValueError("FITSCORE_AMBIENTE deve ser desenvolvimento, producao ou teste")
        return v

    @property
    def producao(self) -> bool:
        return self.ambiente == "producao"

    def chave_jwt(self) -> str:
        """Em produção a chave é obrigatória. Em desenvolvimento é gerada e guardada em data/."""
        if self.secret_key:
            if self.producao and len(self.secret_key) < 32:
                raise RuntimeError("FITSCORE_SECRET_KEY deve ter pelo menos 32 caracteres em produção.")
            return self.secret_key
        if self.producao:
            raise RuntimeError("Defina FITSCORE_SECRET_KEY em produção.")
        arquivo = RAIZ_PROJETO / "data" / ".secret_key"
        arquivo.parent.mkdir(parents=True, exist_ok=True)
        if not arquivo.exists():
            arquivo.write_text(secrets.token_urlsafe(48), encoding="utf-8")
            logger.warning("FITSCORE_SECRET_KEY ausente: chave de desenvolvimento gerada em %s", arquivo)
        self.secret_key = arquivo.read_text(encoding="utf-8").strip()
        return self.secret_key


@lru_cache
def get_settings() -> Settings:
    return Settings()
