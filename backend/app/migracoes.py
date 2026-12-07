"""Migrações versionadas do banco (Alembic) acionadas pelo aplicativo e pela linha de comando.

* Banco novo (vazio): aplica todas as migrações, da 0001 até a mais recente.
* Banco criado por versões anteriores do FitScore com ``create_all`` (sem a tabela
  ``alembic_version``): é marcado como estando na revisão 0001 — que reproduz
  exatamente aquele esquema — e então recebe as migrações seguintes, preservando os dados.
* Banco já versionado: recebe só as migrações pendentes.

Antes de migrar um banco SQLite existente que tenha migrações pendentes, é feita uma
cópia de segurança (``pre-migracao-*.db``) na pasta de backups.
"""
from __future__ import annotations

import logging
import sqlite3
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import inspect

from .database import criar_engine
from .services.backup import caminho_sqlite

logger = logging.getLogger(__name__)
PASTA_BACKEND = Path(__file__).resolve().parents[1]
REVISAO_ESQUEMA_LEGADO = "0001"


def configuracao(url: str) -> Config:
    cfg = Config(str(PASTA_BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(PASTA_BACKEND / "migrations"))
    cfg.attributes["url"] = url
    return cfg


def revisao_mais_recente(url: str) -> str:
    return ScriptDirectory.from_config(configuracao(url)).get_current_head()


def situacao(url: str) -> dict[str, object]:
    """Versão atual do banco e se ele foi criado antes das migrações versionadas."""
    engine = criar_engine(url)
    try:
        with engine.connect() as c:
            atual = MigrationContext.configure(c).get_current_revision()
            tabelas = set(inspect(c).get_table_names())
    finally:
        engine.dispose()
    return {
        "atual": atual,
        "mais_recente": revisao_mais_recente(url),
        "legado": atual is None and "usuarios" in tabelas,
        "vazio": not (tabelas - {"alembic_version"}),
    }


def _backup_pre_migracao(url: str, backup_dir: Path | None) -> Path | None:
    origem = caminho_sqlite(url)
    if origem is None or backup_dir is None or not origem.exists():
        return None
    backup_dir.mkdir(parents=True, exist_ok=True)
    destino = backup_dir / f"pre-migracao-{datetime.now().strftime('%Y%m%d-%H%M%S-%f')}.db"
    with sqlite3.connect(origem) as src, sqlite3.connect(destino) as dst:
        src.backup(dst)
    logger.info("Cópia de segurança antes da migração: %s", destino)
    return destino


def atualizar_banco(url: str, backup_dir: Path | None = None) -> str:
    """Leva o banco à revisão mais recente. Devolve a revisão final."""
    cfg = configuracao(url)
    estado = situacao(url)
    if estado["atual"] == estado["mais_recente"]:
        return str(estado["atual"])
    if not estado["vazio"]:
        _backup_pre_migracao(url, backup_dir)
    if estado["legado"]:
        logger.warning("Banco sem controle de versão (criado por create_all): marcando como revisão %s.",
                       REVISAO_ESQUEMA_LEGADO)
        command.stamp(cfg, REVISAO_ESQUEMA_LEGADO)
    command.upgrade(cfg, "head")
    logger.info("Banco atualizado para a revisão %s.", estado["mais_recente"])
    return str(estado["mais_recente"])


def reverter(url: str, revisao: str) -> None:
    command.downgrade(configuracao(url), revisao)
