"""Ampliação para o público geral (vários protocolos de avaliação).

* instituicoes.tipo: além de escola/clube/projeto/outro, aceita academia, assessoria (personal trainer,
  consultoria), clinica, universidade, equipe e pessoal (uso individual). Nenhum valor existente muda.
* avaliacoes.itens_selecionados: itens do protocolo escolhidos para a avaliação (NULL = todos, como antes).
* resultados.faixa: classificação por faixas (protocolos de adultos), retrato histórico como zona_saude.

O protocolo de cada avaliação já era gravado em ``avaliacoes.tabela_referencia``; as avaliações existentes
continuam com ``proesp-br-2021``.

Revisão: 0005
Anterior: 0004
Criada em: 2026-12-06
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

TIPOS_ANTIGOS = "('escola', 'clube', 'projeto', 'outro')"
TIPOS_NOVOS = "('escola', 'clube', 'projeto', 'outro', 'academia', 'assessoria', 'clinica', 'universidade', 'equipe', 'pessoal')"


def upgrade() -> None:
    with op.batch_alter_table("instituicoes") as b:
        b.drop_constraint("ck_instituicoes_tipo", type_="check")
        b.create_check_constraint("ck_instituicoes_tipo", f"tipo IN {TIPOS_NOVOS}")
    with op.batch_alter_table("avaliacoes") as b:
        b.add_column(sa.Column("itens_selecionados", sa.JSON(), nullable=True))
    with op.batch_alter_table("resultados") as b:
        b.add_column(sa.Column("faixa", sa.String(length=40), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    tipos = bind.execute(sa.text(f"SELECT COUNT(*) FROM instituicoes WHERE tipo NOT IN {TIPOS_ANTIGOS}")).scalar()  # noqa: S608 (constante)
    outros = bind.execute(sa.text(
        "SELECT COUNT(*) FROM avaliacoes WHERE tabela_referencia <> 'proesp-br-2021' OR itens_selecionados IS NOT NULL"
    )).scalar()
    if tipos or outros:
        raise RuntimeError(
            "Reversão da 0005 interrompida; nada foi alterado: existem "
            f"{tipos} instituição(ões) de tipos novos e {outros} avaliação(ões) com outro protocolo ou seleção de itens, "
            "que a versão anterior não sabe interpretar."
        )
    with op.batch_alter_table("resultados") as b:
        b.drop_column("faixa")
    with op.batch_alter_table("avaliacoes") as b:
        b.drop_column("itens_selecionados")
    with op.batch_alter_table("instituicoes") as b:
        b.drop_constraint("ck_instituicoes_tipo", type_="check")
        b.create_check_constraint("ck_instituicoes_tipo", f"tipo IN {TIPOS_ANTIGOS}")
