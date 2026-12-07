"""Controle de acesso por instituição: o avaliador só acessa dados das instituições vinculadas a ele."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Aluno, Avaliacao, Instituicao, Usuario, UsuarioInstituicao
from .erros import AcessoNegado, NaoEncontrado


def eh_admin(usuario: Usuario) -> bool:
    return usuario.papel == "admin"


def instituicoes_permitidas(db: Session, usuario: Usuario) -> set[str] | None:
    """Conjunto de IDs acessíveis; ``None`` significa acesso total (administrador)."""
    if eh_admin(usuario):
        return None
    if usuario.papel == "aluno":  # defesa em profundidade: contas de aluno já são barradas em deps.usuario_atual
        return set()
    ids = db.scalars(select(UsuarioInstituicao.instituicao_id).where(UsuarioInstituicao.usuario_id == usuario.id))
    return set(ids)


def escopo_ids(db: Session, usuario: Usuario) -> set[str]:
    permitidas = instituicoes_permitidas(db, usuario)
    if permitidas is None:
        # inclui instituições excluídas para que as marcas de exclusão cheguem aos navegadores
        return set(db.scalars(select(Instituicao.id)))
    return permitidas


def checar_instituicao(db: Session, usuario: Usuario, instituicao_id: str) -> None:
    permitidas = instituicoes_permitidas(db, usuario)
    if permitidas is not None and instituicao_id not in permitidas:
        raise AcessoNegado("Você não tem acesso a esta instituição.")


def obter_instituicao(db: Session, usuario: Usuario, instituicao_id: str, incluir_excluidos: bool = False) -> Instituicao:
    inst = db.get(Instituicao, instituicao_id)
    if inst is None or (inst.excluido_em and not incluir_excluidos):
        raise NaoEncontrado("Instituição não encontrada.")
    checar_instituicao(db, usuario, inst.id)
    return inst


def obter_aluno(db: Session, usuario: Usuario, aluno_id: str, incluir_excluidos: bool = False) -> Aluno:
    aluno = db.get(Aluno, aluno_id)
    if aluno is None or (aluno.excluido_em and not incluir_excluidos):
        raise NaoEncontrado("Aluno não encontrado.")
    checar_instituicao(db, usuario, aluno.instituicao_id)
    return aluno


def obter_avaliacao(db: Session, usuario: Usuario, avaliacao_id: str, incluir_excluidos: bool = False) -> Avaliacao:
    av = db.get(Avaliacao, avaliacao_id)
    if av is None or (av.excluido_em and not incluir_excluidos):
        raise NaoEncontrado("Avaliação não encontrada.")
    checar_instituicao(db, usuario, av.aluno.instituicao_id)
    return av
