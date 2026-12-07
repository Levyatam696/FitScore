"""Aperfeiçoamento do banco.

* instituicoes: código identificador (único entre as ativas), endereço, CEP, responsável e contato;
  restrição dos tipos aceitos.
* alunos: matrícula única por instituição (entre os ativos); sexo restrito a M/F; índice por turma.
* avaliacoes: idade na data da avaliação e status (em andamento/concluída), calculados pelo servidor;
  índices por data e status.
* resultados: origem (informado/calculado — IMC e RCE passam a ser gravados), unidade, classificação
  no momento da gravação (zona de saúde, categoria de desempenho e tabela usada) e datas de registro;
  coerência entre valor e "não realizado".
* usuarios: último acesso; papel restrito a admin/avaliador.

Os campos derivados das avaliações já existentes ficam nulos aqui e são preenchidos pelo aplicativo
na inicialização (``registros.recalcular_pendentes``), com a mesma lógica usada nas gravações.

Revisão: 0002
Anterior: 0001
Criada em: 2026-12-06
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

ATIVOS_MATRICULA = sa.text("matricula IS NOT NULL AND excluido_em IS NULL")
ATIVAS_CODIGO = sa.text("codigo IS NOT NULL AND excluido_em IS NULL")


def _verificar_dados() -> None:
    """Recusa a migração (sem alterar nada) se houver dados que violariam as novas restrições."""
    c = op.get_bind()
    problemas = []
    dup = c.execute(sa.text(
        "SELECT instituicao_id, matricula, COUNT(*) FROM alunos "
        "WHERE matricula IS NOT NULL AND excluido_em IS NULL GROUP BY instituicao_id, matricula HAVING COUNT(*) > 1"
    )).fetchall()
    if dup:
        problemas.append(f"{len(dup)} matrícula(s) repetida(s) entre alunos ativos da mesma instituição")
    if c.execute(sa.text("SELECT COUNT(*) FROM alunos WHERE sexo NOT IN ('M', 'F')")).scalar():
        problemas.append("alunos com sexo diferente de M/F")
    if c.execute(sa.text("SELECT COUNT(*) FROM usuarios WHERE papel NOT IN ('admin', 'avaliador')")).scalar():
        problemas.append("usuários com papel desconhecido")
    if c.execute(sa.text(
        "SELECT COUNT(*) FROM resultados WHERE (nao_realizado AND valor IS NOT NULL) OR (NOT nao_realizado AND valor IS NULL)"
    )).scalar():
        problemas.append("resultados com valor e 'não realizado' incoerentes")
    if problemas:
        raise RuntimeError(
            "Migração 0002 interrompida; nada foi alterado. Corrija antes: " + "; ".join(problemas) + "."
        )


def upgrade() -> None:
    _verificar_dados()

    with op.batch_alter_table("usuarios") as b:
        b.add_column(sa.Column("ultimo_acesso", sa.DateTime(timezone=True), nullable=True))
        b.create_check_constraint("ck_usuarios_papel", "papel IN ('admin', 'avaliador')")

    with op.batch_alter_table("instituicoes") as b:
        b.add_column(sa.Column("codigo", sa.String(length=20), nullable=True))
        b.add_column(sa.Column("endereco", sa.String(length=200), nullable=True))
        b.add_column(sa.Column("cep", sa.String(length=9), nullable=True))
        b.add_column(sa.Column("responsavel", sa.String(length=160), nullable=True))
        b.add_column(sa.Column("telefone", sa.String(length=20), nullable=True))
        b.add_column(sa.Column("email_contato", sa.String(length=254), nullable=True))
        b.create_check_constraint("ck_instituicoes_tipo", "tipo IN ('escola', 'clube', 'projeto', 'outro')")
        b.create_index("uq_instituicoes_codigo", ["codigo"], unique=True,
                       sqlite_where=ATIVAS_CODIGO, postgresql_where=ATIVAS_CODIGO)

    with op.batch_alter_table("alunos") as b:
        b.create_check_constraint("ck_alunos_sexo", "sexo IN ('M', 'F')")
        b.create_index("ix_alunos_instituicao_turma", ["instituicao_id", "serie", "turma"])
        b.create_index("uq_alunos_instituicao_matricula", ["instituicao_id", "matricula"], unique=True,
                       sqlite_where=ATIVOS_MATRICULA, postgresql_where=ATIVOS_MATRICULA)

    with op.batch_alter_table("avaliacoes") as b:
        b.add_column(sa.Column("idade_na_avaliacao", sa.Integer(), nullable=True))
        b.add_column(sa.Column("status", sa.String(length=20), nullable=True))
        b.create_check_constraint("ck_avaliacoes_status", "status IS NULL OR status IN ('em_andamento', 'concluida')")
        b.create_check_constraint("ck_avaliacoes_idade", "idade_na_avaliacao IS NULL OR idade_na_avaliacao BETWEEN 0 AND 120")
        b.create_index("ix_avaliacoes_data", ["data_avaliacao"])
        b.create_index("ix_avaliacoes_status", ["status"])

    with op.batch_alter_table("resultados") as b:
        b.add_column(sa.Column("origem", sa.String(length=10), server_default="informado", nullable=False))
        b.add_column(sa.Column("unidade", sa.String(length=20), nullable=True))
        b.add_column(sa.Column("zona_saude", sa.String(length=20), nullable=True))
        b.add_column(sa.Column("categoria_desempenho", sa.String(length=20), nullable=True))
        b.add_column(sa.Column("tabela_referencia", sa.String(length=60), nullable=True))
        b.add_column(sa.Column("registrado_em", sa.DateTime(timezone=True), nullable=True))
        b.add_column(sa.Column("atualizado_em", sa.DateTime(timezone=True), nullable=True))
        b.create_check_constraint("ck_resultados_origem", "origem IN ('informado', 'calculado')")
        b.create_check_constraint(
            "ck_resultados_valor_ou_nao_realizado",
            "(nao_realizado AND valor IS NULL) OR (NOT nao_realizado AND valor IS NOT NULL)",
        )
        b.create_check_constraint("ck_resultados_calculado_tem_valor", "origem = 'informado' OR NOT nao_realizado")
        b.create_index("ix_resultados_item", ["item"])


def downgrade() -> None:
    # Os índices calculados (IMC/RCE) não existiam na 0001.
    op.execute("DELETE FROM resultados WHERE origem = 'calculado'")

    with op.batch_alter_table("resultados") as b:
        b.drop_index("ix_resultados_item")
        b.drop_constraint("ck_resultados_calculado_tem_valor", type_="check")
        b.drop_constraint("ck_resultados_valor_ou_nao_realizado", type_="check")
        b.drop_constraint("ck_resultados_origem", type_="check")
        for col in ("atualizado_em", "registrado_em", "tabela_referencia", "categoria_desempenho",
                    "zona_saude", "unidade", "origem"):
            b.drop_column(col)

    with op.batch_alter_table("avaliacoes") as b:
        b.drop_index("ix_avaliacoes_status")
        b.drop_index("ix_avaliacoes_data")
        b.drop_constraint("ck_avaliacoes_idade", type_="check")
        b.drop_constraint("ck_avaliacoes_status", type_="check")
        b.drop_column("status")
        b.drop_column("idade_na_avaliacao")

    with op.batch_alter_table("alunos") as b:
        b.drop_index("uq_alunos_instituicao_matricula")
        b.drop_index("ix_alunos_instituicao_turma")
        b.drop_constraint("ck_alunos_sexo", type_="check")

    with op.batch_alter_table("instituicoes") as b:
        b.drop_index("uq_instituicoes_codigo")
        b.drop_constraint("ck_instituicoes_tipo", type_="check")
        for col in ("email_contato", "telefone", "responsavel", "cep", "endereco", "codigo"):
            b.drop_column(col)

    with op.batch_alter_table("usuarios") as b:
        b.drop_constraint("ck_usuarios_papel", type_="check")
        b.drop_column("ultimo_acesso")
