"""Cadastro de professor com aprovação.

* usuarios: ``aguardando_aprovacao`` (conta criada pelo próprio professor, inativa até o administrador
  aprovar) e ``solicitacao`` (escola/função informadas no pedido). Uma conta aguardando aprovação
  nunca está ativa (CHECK).

Revisão: 0004
Anterior: 0003
Criada em: 2026-12-06
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("usuarios") as b:
        b.add_column(sa.Column("aguardando_aprovacao", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.add_column(sa.Column("solicitacao", sa.String(length=300), nullable=True))
        b.create_check_constraint("ck_usuarios_aprovacao_inativa", "NOT (aguardando_aprovacao AND ativo)")


def downgrade() -> None:
    pendentes = op.get_bind().execute(
        sa.text("SELECT COUNT(*) FROM usuarios WHERE aguardando_aprovacao")).scalar()
    if pendentes:
        raise RuntimeError(
            f"Reversão da 0004 interrompida; nada foi alterado: há {pendentes} cadastro(s) de professor aguardando "
            "aprovação. Aprove ou recuse-os antes de reverter."
        )
    with op.batch_alter_table("usuarios") as b:
        b.drop_constraint("ck_usuarios_aprovacao_inativa", type_="check")
        b.drop_column("solicitacao")
        b.drop_column("aguardando_aprovacao")
