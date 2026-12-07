from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import exigir_admin, get_db
from ..models import Instituicao, Usuario
from ..schemas import UsuarioAtualizar, UsuarioCriar, UsuarioOut
from ..security import hash_senha, validar_forca_senha
from ..services import auditoria
from .auth import usuario_out

router = APIRouter(prefix="/api/usuarios", tags=["usuários"])


def _instituicoes(db: Session, ids: list[str]) -> list[Instituicao]:
    encontradas = list(db.scalars(select(Instituicao).where(Instituicao.id.in_(ids), Instituicao.excluido_em.is_(None))))
    if len(encontradas) != len(set(ids)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Uma ou mais instituições informadas não existem.")
    return encontradas


def _senha(senha: str) -> str:
    try:
        validar_forca_senha(senha)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return hash_senha(senha)


@router.get("", response_model=list[UsuarioOut])
def listar(db: Session = Depends(get_db), _: Usuario = Depends(exigir_admin)) -> list[UsuarioOut]:
    # Pedidos de cadastro aguardando aprovação primeiro.
    return [usuario_out(u) for u in db.scalars(select(Usuario).order_by(Usuario.aguardando_aprovacao.desc(), Usuario.nome))]


@router.post("", response_model=UsuarioOut, status_code=201)
def criar(dados: UsuarioCriar, db: Session = Depends(get_db), admin: Usuario = Depends(exigir_admin)) -> UsuarioOut:
    if db.scalar(select(Usuario.id).where(func.lower(Usuario.email) == dados.email.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, "Já existe um usuário com este e-mail.")
    u = Usuario(nome=dados.nome, email=dados.email.lower(), senha_hash=_senha(dados.senha), papel=dados.papel)
    u.instituicoes = _instituicoes(db, dados.instituicoes)
    db.add(u)
    db.flush()
    auditoria.registrar(db, admin.id, "criar", "usuario", u.id, {"papel": u.papel})
    db.commit()
    return usuario_out(u)


@router.patch("/{usuario_id}", response_model=UsuarioOut)
def atualizar(
    usuario_id: str, dados: UsuarioAtualizar, db: Session = Depends(get_db), admin: Usuario = Depends(exigir_admin)
) -> UsuarioOut:
    u = db.get(Usuario, usuario_id)
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuário não encontrado.")
    alterados = dados.model_dump(exclude_unset=True)
    if u.papel == "aluno" and ({"papel", "instituicoes"} & {k for k, v in alterados.items() if v is not None}):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "Conta de aluno: só é possível alterar nome, senha e situação (ativa/inativa).")
    if u.id == admin.id and (alterados.get("ativo") is False or alterados.get("papel") == "avaliador"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Você não pode desativar nem rebaixar a própria conta.")
    if "nome" in alterados and dados.nome:
        u.nome = dados.nome
    if "papel" in alterados and dados.papel:
        u.papel = dados.papel
    aprovado = False
    if "ativo" in alterados and dados.ativo is not None:
        if dados.ativo and u.aguardando_aprovacao:  # aprovação do cadastro feito pelo professor
            u.aguardando_aprovacao = False
            aprovado = True
        u.ativo = dados.ativo
        if not dados.ativo:
            u.token_versao += 1  # encerra as sessões ativas
    if "instituicoes" in alterados and dados.instituicoes is not None:
        u.instituicoes = _instituicoes(db, dados.instituicoes)
    if dados.nova_senha:
        u.senha_hash = _senha(dados.nova_senha)
        u.token_versao += 1
        u.tentativas_falhas, u.bloqueado_ate = 0, None
    auditoria.registrar(db, admin.id, "aprovar_professor" if aprovado else "editar", "usuario", u.id,
                        {"campos": sorted(k for k in alterados if k != "nova_senha") + (["senha"] if dados.nova_senha else [])})
    db.commit()
    return usuario_out(u)


@router.delete("/{usuario_id}", status_code=204)
def recusar(usuario_id: str, db: Session = Depends(get_db), admin: Usuario = Depends(exigir_admin)) -> None:
    """Recusa um pedido de cadastro de professor: apaga a conta (nunca usada) e os dados do pedido.
    Contas já aprovadas não são apagadas aqui — use "Conta ativa" para desativá-las."""
    u = db.get(Usuario, usuario_id)
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Usuário não encontrado.")
    if not u.aguardando_aprovacao:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            "Só pedidos de cadastro aguardando aprovação podem ser recusados. Para tirar o acesso de "
                            "uma conta existente, desative-a.")
    db.delete(u)
    auditoria.registrar(db, admin.id, "recusar_professor", "usuario", usuario_id)
    db.commit()
