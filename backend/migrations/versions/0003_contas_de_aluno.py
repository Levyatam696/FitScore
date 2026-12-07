"""Contas de aluno.

* usuarios: papel ``aluno`` (somente leitura dos próprios resultados), ligado a exatamente um aluno
  (``aluno_id``, único; eliminado junto com o aluno); nome do responsável e data do consentimento
  quando o aluno tinha menos de 12 anos ao criar a conta (LGPD art. 14).

Revisão: 0003
Anterior: 0002
Criada em: 2026-12-06
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("usuarios") as b:
        b.add_column(sa.Column("aluno_id", sa.String(length=36), nullable=True))
        b.add_column(sa.Column("responsavel_nome", sa.String(length=120), nullable=True))
        b.add_column(sa.Column("consentimento_em", sa.DateTime(timezone=True), nullable=True))
        b.create_foreign_key("fk_usuarios_aluno_id", "alunos", ["aluno_id"], ["id"], ondelete="CASCADE")
        b.drop_constraint("ck_usuarios_papel", type_="check")
        b.create_check_constraint("ck_usuarios_papel", "papel IN ('admin', 'avaliador', 'aluno')")
        b.create_check_constraint("ck_usuarios_aluno_vinculo", "(papel = 'aluno') = (aluno_id IS NOT NULL)")
        b.create_index("uq_usuarios_aluno_id", ["aluno_id"], unique=True)


def downgrade() -> None:
    contas = op.get_bind().execute(sa.text("SELECT COUNT(*) FROM usuarios WHERE papel = 'aluno'")).scalar()
    if contas:
        raise RuntimeError(
            f"Reversão da 0003 interrompida; nada foi alterado: existem {contas} conta(s) de aluno, que a versão "
            "anterior não comporta. Desative-as/remova-as conscientemente antes de reverter."
        )
    with op.batch_alter_table("usuarios") as b:
        b.drop_index("uq_usuarios_aluno_id")
        b.drop_constraint("ck_usuarios_aluno_vinculo", type_="check")
        b.drop_constraint("ck_usuarios_papel", type_="check")
        b.create_check_constraint("ck_usuarios_papel", "papel IN ('admin', 'avaliador')")
        b.drop_constraint("fk_usuarios_aluno_id", type_="foreignkey")
        b.drop_column("consentimento_em")
        b.drop_column("responsavel_nome")
        b.drop_column("aluno_id")
