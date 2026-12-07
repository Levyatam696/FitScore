"""Modelo de dados (ver docs/banco-de-dados.md)."""
from __future__ import annotations

import uuid
from datetime import date, datetime, UTC
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def agora() -> datetime:
    return datetime.now(UTC)


def novo_id() -> str:
    return str(uuid.uuid4())


class Usuario(Base):
    __tablename__ = "usuarios"
    __table_args__ = (
        CheckConstraint("papel IN ('admin', 'avaliador', 'aluno')", name="ck_usuarios_papel"),
        # Conta de aluno é sempre ligada a exatamente um aluno; contas da equipe nunca são.
        CheckConstraint("(papel = 'aluno') = (aluno_id IS NOT NULL)", name="ck_usuarios_aluno_vinculo"),
        Index("uq_usuarios_aluno_id", "aluno_id", unique=True),  # uma conta por aluno
        # Cadastro feito pelo próprio professor fica inativo até o administrador aprovar.
        CheckConstraint("NOT (aguardando_aprovacao AND ativo)", name="ck_usuarios_aprovacao_inativa"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=novo_id)
    nome: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    senha_hash: Mapped[str] = mapped_column(String(255))  # Argon2id; a senha nunca é guardada
    papel: Mapped[str] = mapped_column(String(20), default="avaliador")  # admin | avaliador | aluno
    # Conta de aluno (só leitura dos próprios dados). Uma conta por aluno; eliminada junto com o aluno (LGPD).
    aluno_id: Mapped[str | None] = mapped_column(ForeignKey("alunos.id", ondelete="CASCADE", name="fk_usuarios_aluno_id"))
    # Consentimento de pai/mãe/responsável (LGPD art. 14) quando o aluno tinha menos de 12 anos ao criar a conta.
    responsavel_nome: Mapped[str | None] = mapped_column(String(120))
    consentimento_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Professor que se cadastrou sozinho: sem acesso até o administrador aprovar (e escolher as instituições).
    aguardando_aprovacao: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    solicitacao: Mapped[str | None] = mapped_column(String(300))  # escola/função informadas no pedido
    ativo: Mapped[bool] = mapped_column(Boolean, default=True)  # status da conta
    token_versao: Mapped[int] = mapped_column(Integer, default=0)  # invalida tokens antigos
    tentativas_falhas: Mapped[int] = mapped_column(Integer, default=0)
    bloqueado_ate: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ultimo_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ultimo_acesso: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # última requisição autenticada
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=agora)
    atualizado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=agora, onupdate=agora)

    instituicoes: Mapped[list[Instituicao]] = relationship(
        secondary="usuario_instituicao", back_populates="usuarios", lazy="selectin"
    )


class UsuarioInstituicao(Base):
    """Vínculo que define quais instituições (e, portanto, quais alunos) um avaliador acessa."""

    __tablename__ = "usuario_instituicao"

    usuario_id: Mapped[str] = mapped_column(ForeignKey("usuarios.id", ondelete="CASCADE"), primary_key=True)
    instituicao_id: Mapped[str] = mapped_column(ForeignKey("instituicoes.id", ondelete="CASCADE"), primary_key=True)


class Sincronizavel:
    """Campos comuns às entidades replicadas para o navegador (modo offline)."""

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=novo_id)
    versao: Mapped[int] = mapped_column(Integer, default=1)
    seq: Mapped[int] = mapped_column(Integer, index=True, default=0)  # ordem global de alterações
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=agora)
    atualizado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=agora)
    excluido_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    criado_por: Mapped[str | None] = mapped_column(String(36))
    atualizado_por: Mapped[str | None] = mapped_column(String(36))


ATIVO = "excluido_em IS NULL"


# Tipos de instituição/organização. "pessoal" é a organização criada para uso individual ou de um
# profissional autônomo; nenhuma pessoa avaliada precisa estar ligada a uma escola.
TIPOS_INSTITUICAO = ("escola", "clube", "projeto", "outro", "academia", "assessoria", "clinica", "universidade",
                     "equipe", "pessoal")
TIPOS_INSTITUICAO_SQL = "(" + ", ".join(f"'{t}'" for t in TIPOS_INSTITUICAO) + ")"


class Instituicao(Sincronizavel, Base):
    __tablename__ = "instituicoes"
    __table_args__ = (
        # Código (ex.: INEP) único entre as instituições não excluídas.
        Index("uq_instituicoes_codigo", "codigo", unique=True,
              sqlite_where=text(f"codigo IS NOT NULL AND {ATIVO}"),
              postgresql_where=text(f"codigo IS NOT NULL AND {ATIVO}")),
        CheckConstraint(f"tipo IN {TIPOS_INSTITUICAO_SQL}", name="ck_instituicoes_tipo"),
    )

    nome: Mapped[str] = mapped_column(String(160))
    codigo: Mapped[str | None] = mapped_column(String(20))  # código identificador (ex.: INEP)
    tipo: Mapped[str] = mapped_column(String(30), default="escola")  # ver TIPOS_INSTITUICAO
    rede: Mapped[str | None] = mapped_column(String(30))  # publica | privada | outra
    endereco: Mapped[str | None] = mapped_column(String(200))
    cep: Mapped[str | None] = mapped_column(String(9))
    cidade: Mapped[str | None] = mapped_column(String(100))
    uf: Mapped[str | None] = mapped_column(String(2))
    responsavel: Mapped[str | None] = mapped_column(String(160))  # diretor(a) ou coordenador(a)
    telefone: Mapped[str | None] = mapped_column(String(20))
    email_contato: Mapped[str | None] = mapped_column(String(254))
    observacoes: Mapped[str | None] = mapped_column(Text)

    usuarios: Mapped[list[Usuario]] = relationship(
        secondary="usuario_instituicao", back_populates="instituicoes", lazy="selectin"
    )


class Aluno(Sincronizavel, Base):
    __tablename__ = "alunos"
    __table_args__ = (
        Index("ix_alunos_instituicao_nome", "instituicao_id", "nome"),
        Index("ix_alunos_instituicao_turma", "instituicao_id", "serie", "turma"),
        # Mesma matrícula não pode ser usada por dois alunos ativos da mesma instituição.
        Index("uq_alunos_instituicao_matricula", "instituicao_id", "matricula", unique=True,
              sqlite_where=text(f"matricula IS NOT NULL AND {ATIVO}"),
              postgresql_where=text(f"matricula IS NOT NULL AND {ATIVO}")),
        CheckConstraint("sexo IN ('M', 'F')", name="ck_alunos_sexo"),
    )

    instituicao_id: Mapped[str] = mapped_column(ForeignKey("instituicoes.id", ondelete="RESTRICT"), index=True)
    nome: Mapped[str] = mapped_column(String(160))
    sexo: Mapped[str] = mapped_column(String(1))  # M | F (conforme as tabelas de referência)
    data_nascimento: Mapped[date] = mapped_column(Date)
    serie: Mapped[str | None] = mapped_column(String(40))
    turma: Mapped[str | None] = mapped_column(String(40))
    turno: Mapped[str | None] = mapped_column(String(20))
    matricula: Mapped[str | None] = mapped_column(String(40))
    possui_deficiencia: Mapped[bool] = mapped_column(Boolean, default=False)
    deficiencia_descricao: Mapped[str | None] = mapped_column(Text)
    praticas_esportivas: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    observacoes: Mapped[str | None] = mapped_column(Text)
    ativo: Mapped[bool] = mapped_column(Boolean, default=True)  # status do cadastro


STATUS_AVALIACAO = ("em_andamento", "concluida")


class Avaliacao(Sincronizavel, Base):
    __tablename__ = "avaliacoes"
    __table_args__ = (
        Index("ix_avaliacoes_aluno_data", "aluno_id", "data_avaliacao"),
        Index("ix_avaliacoes_data", "data_avaliacao"),
        Index("ix_avaliacoes_status", "status"),
        CheckConstraint("status IS NULL OR status IN ('em_andamento', 'concluida')", name="ck_avaliacoes_status"),
        CheckConstraint("idade_na_avaliacao IS NULL OR idade_na_avaliacao BETWEEN 0 AND 120",
                        name="ck_avaliacoes_idade"),
    )

    aluno_id: Mapped[str] = mapped_column(ForeignKey("alunos.id", ondelete="RESTRICT"), index=True)
    avaliador_id: Mapped[str | None] = mapped_column(ForeignKey("usuarios.id", ondelete="SET NULL"))
    data_avaliacao: Mapped[date] = mapped_column(Date)
    horario: Mapped[str | None] = mapped_column(String(5))
    temperatura_c: Mapped[float | None] = mapped_column(Float)
    local: Mapped[str | None] = mapped_column(String(160))
    observacoes: Mapped[str | None] = mapped_column(Text)
    serie_na_avaliacao: Mapped[str | None] = mapped_column(String(40))
    turma_na_avaliacao: Mapped[str | None] = mapped_column(String(40))
    tabela_referencia: Mapped[str] = mapped_column(String(60))  # protocolo da avaliação (escolhido ao criar)
    # Itens do protocolo escolhidos para esta avaliação; None = todos os itens do protocolo.
    itens_selecionados: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True))  # None → NULL de verdade
    # Derivados, calculados pelo servidor a cada gravação (nunca aceitos do cliente):
    idade_na_avaliacao: Mapped[int | None] = mapped_column(Integer)  # anos completos na data da avaliação
    status: Mapped[str | None] = mapped_column(String(20))  # em_andamento | concluida

    resultados: Mapped[list[Resultado]] = relationship(
        back_populates="avaliacao", cascade="all, delete-orphan", lazy="selectin", order_by="Resultado.item"
    )
    aluno: Mapped[Aluno] = relationship(lazy="joined")


class Resultado(Base):
    """Valor de uma medida, teste ou índice numa avaliação (uma linha por item).

    Formato chave-valor para aceitar novos testes pelo catálogo sem alterar o banco (RNF08).
    ``origem`` distingue o que foi medido (``informado``) do que o servidor calculou a partir
    das medidas (``calculado``: IMC e RCE). ``unidade``, ``zona_saude``, ``categoria_desempenho``
    e ``tabela_referencia`` registram a unidade e a classificação obtidas com a tabela vigente
    no momento da gravação — um retrato histórico; as telas classificam com a tabela ativa.
    """

    __tablename__ = "resultados"
    __table_args__ = (
        UniqueConstraint("avaliacao_id", "item", name="uq_resultado_item"),
        Index("ix_resultados_item", "item"),
        CheckConstraint("origem IN ('informado', 'calculado')", name="ck_resultados_origem"),
        CheckConstraint("(nao_realizado AND valor IS NULL) OR (NOT nao_realizado AND valor IS NOT NULL)",
                        name="ck_resultados_valor_ou_nao_realizado"),
        CheckConstraint("origem = 'informado' OR NOT nao_realizado", name="ck_resultados_calculado_tem_valor"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    avaliacao_id: Mapped[str] = mapped_column(ForeignKey("avaliacoes.id", ondelete="CASCADE"), index=True)
    item: Mapped[str] = mapped_column(String(40))
    valor: Mapped[float | None] = mapped_column(Float)
    nao_realizado: Mapped[bool] = mapped_column(Boolean, default=False)
    motivo: Mapped[str | None] = mapped_column(String(300))
    origem: Mapped[str] = mapped_column(String(10), default="informado", server_default="informado")
    unidade: Mapped[str | None] = mapped_column(String(20))
    zona_saude: Mapped[str | None] = mapped_column(String(20))  # saudavel | risco | sem_referencia
    categoria_desempenho: Mapped[str | None] = mapped_column(String(20))  # fraco … excelencia | sem_referencia
    faixa: Mapped[str | None] = mapped_column(String(40))  # código da faixa (protocolos com "faixas") | sem_referencia
    tabela_referencia: Mapped[str | None] = mapped_column(String(60))
    registrado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    avaliacao: Mapped[Avaliacao] = relationship(back_populates="resultados")


class RegistroAuditoria(Base):
    """Rastreabilidade de alterações relevantes. Não guarda dados pessoais, apenas o que mudou."""

    __tablename__ = "auditoria"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    momento: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=agora, index=True)
    usuario_id: Mapped[str | None] = mapped_column(String(36), index=True)
    acao: Mapped[str] = mapped_column(String(40))
    entidade: Mapped[str] = mapped_column(String(40))
    entidade_id: Mapped[str | None] = mapped_column(String(36))
    detalhes: Mapped[dict[str, Any] | None] = mapped_column(JSON)


class MutacaoSincronizada(Base):
    """Garante idempotência: uma mutação reenviada pelo navegador não é aplicada duas vezes."""

    __tablename__ = "mutacoes_sincronizadas"

    mutacao_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    usuario_id: Mapped[str] = mapped_column(String(36))
    recebida_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=agora)
    resultado: Mapped[dict[str, Any]] = mapped_column(JSON)


class Eliminacao(Base):
    """Marca de eliminação definitiva (LGPD): avisa os navegadores para apagar a cópia local."""

    __tablename__ = "eliminacoes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    entidade: Mapped[str] = mapped_column(String(20))
    registro_id: Mapped[str] = mapped_column(String(36))
    seq: Mapped[int] = mapped_column(Integer, index=True)
    momento: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=agora)


class Contador(Base):
    __tablename__ = "contadores"

    nome: Mapped[str] = mapped_column(String(40), primary_key=True)
    valor: Mapped[int] = mapped_column(Integer, default=0)
