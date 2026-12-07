"""Ambiente do Alembic.

A URL vem de ``config.attributes["url"]`` (passada por ``app.migracoes``) ou, na linha de
comando do Alembic, de ``FITSCORE_DATABASE_URL`` (mesma configuração do aplicativo).

SQLite não altera colunas/restrições com ALTER TABLE; por isso as migrações usam o modo
*batch* (recria a tabela copiando os dados). Durante a migração as chaves estrangeiras
ficam desligadas — senão recriar ``alunos`` apagaria/recusaria as avaliações que apontam
para ela — e, ao final, ``PRAGMA foreign_key_check`` confirma que nenhuma referência quebrou.
"""
from __future__ import annotations

from alembic import context
from sqlalchemy import text

from app import models  # noqa: F401 - registra as tabelas no metadata
from app.database import Base, criar_engine

config = context.config
target_metadata = Base.metadata


def _url() -> str:
    url = config.attributes.get("url")
    if url:
        return url
    from app.config import get_settings

    return get_settings().database_url


def executar_online() -> None:
    engine = criar_engine(_url())
    try:
        with engine.connect() as conexao:
            sqlite = conexao.dialect.name == "sqlite"
            if sqlite:
                # PRAGMA foreign_keys só tem efeito fora de transação; depois abrimos uma
                # transação explícita para que TODA a migração (inclusive a recriação de
                # tabelas do modo batch) seja atômica: ou aplica inteira, ou nada muda.
                conexao.exec_driver_sql("PRAGMA foreign_keys=OFF")
                conexao.exec_driver_sql("BEGIN IMMEDIATE")
            context.configure(
                connection=conexao,
                target_metadata=target_metadata,
                render_as_batch=sqlite,
                compare_type=True,
            )
            try:
                with context.begin_transaction():
                    context.run_migrations()
                    if sqlite:
                        quebradas = conexao.execute(text("PRAGMA foreign_key_check")).fetchall()
                        if quebradas:
                            raise RuntimeError(f"A migração deixaria referências inválidas: {quebradas[:5]}")
                conexao.commit()
            except BaseException:
                conexao.rollback()
                raise
    finally:
        engine.dispose()


if context.is_offline_mode():
    context.configure(url=_url(), target_metadata=target_metadata, literal_binds=True, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    executar_online()
