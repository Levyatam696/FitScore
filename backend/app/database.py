"""Conexão com o banco de dados (SQLite em desenvolvimento; PostgreSQL recomendado em produção)."""
from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


class Base(DeclarativeBase):
    pass


def criar_engine(url: str) -> Engine:
    kwargs: dict = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        caminho = url.split("///", 1)[-1]
        if caminho and caminho != ":memory:":
            Path(caminho).parent.mkdir(parents=True, exist_ok=True)
        kwargs["connect_args"] = {"check_same_thread": False}
    engine = create_engine(url, **kwargs)

    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _pragmas(dbapi_conn, _):  # pragma: no cover - configuração de driver
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")  # integridade referencial (RNF13)
            cur.execute("PRAGMA journal_mode=WAL")  # leituras concorrentes e escrita segura
            cur.execute("PRAGMA synchronous=NORMAL")
            cur.close()

    return engine


class Database:
    def __init__(self, url: str):
        self.url = url
        self.engine = criar_engine(url)
        self.SessionLocal = sessionmaker(bind=self.engine, autoflush=False, expire_on_commit=False)

    def migrar(self, backup_dir: Path | None = None) -> str:
        """Cria/atualiza o esquema pelas migrações versionadas (Alembic). Ver app/migracoes.py."""
        from .migracoes import atualizar_banco

        return atualizar_banco(self.url, backup_dir)

    def sessao(self) -> Iterator[Session]:
        db = self.SessionLocal()
        try:
            yield db
        finally:
            db.close()
