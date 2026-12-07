from __future__ import annotations

from datetime import date, datetime, timedelta, UTC

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import Settings
from ..deps import get_db, get_settings, usuario_autenticado
from ..domain.calculos import idade_em
from ..models import Aluno, Usuario, novo_id
from ..schemas import CadastroAlunoIn, CadastroProfessorIn, CadastroProfissionalIn, LoginIn, TokenOut, TrocarSenhaIn, UsuarioOut
from ..security import criar_token, hash_senha, validar_forca_senha, verificar_senha
from ..services import auditoria, registros

router = APIRouter(prefix="/api/auth", tags=["autenticação"])
_HASH_FICTICIO = hash_senha("senha-ficticia-para-tempo-constante-1")


def usuario_out(u: Usuario) -> UsuarioOut:
    return UsuarioOut(
        id=u.id, nome=u.nome, email=u.email, papel=u.papel, ativo=u.ativo,
        instituicoes=[i.id for i in u.instituicoes], aluno_id=u.aluno_id,
        aguardando_aprovacao=u.aguardando_aprovacao, solicitacao=u.solicitacao, ultimo_login=u.ultimo_login,
        ultimo_acesso=u.ultimo_acesso, criado_em=u.criado_em,
    )


@router.post("/login", response_model=TokenOut)
def login(dados: LoginIn, db: Session = Depends(get_db), settings: Settings = Depends(get_settings)) -> TokenOut:
    invalido = HTTPException(status.HTTP_401_UNAUTHORIZED, "E-mail ou senha incorretos.")
    usuario = db.scalar(select(Usuario).where(func.lower(Usuario.email) == dados.email.lower()))
    if usuario is None:
        verificar_senha(dados.senha, _HASH_FICTICIO)  # tempo de resposta semelhante: não revela e-mails cadastrados
        raise invalido
    agora = datetime.now(UTC)
    bloqueio = usuario.bloqueado_ate
    if bloqueio is not None and bloqueio.tzinfo is None:
        bloqueio = bloqueio.replace(tzinfo=UTC)
    if bloqueio and bloqueio > agora:
        minutos = max(1, int((bloqueio - agora).total_seconds() // 60) + 1)
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"Muitas tentativas. Tente novamente em {minutos} min.")
    if not verificar_senha(dados.senha, usuario.senha_hash):
        usuario.tentativas_falhas += 1
        if usuario.tentativas_falhas >= settings.login_max_tentativas:
            usuario.bloqueado_ate = agora + timedelta(minutes=settings.login_bloqueio_minutos)
            usuario.tentativas_falhas = 0
            auditoria.registrar(db, usuario.id, "login_bloqueado", "usuario", usuario.id)
        else:
            auditoria.registrar(db, usuario.id, "login_falha", "usuario", usuario.id)
        db.commit()
        raise invalido
    if usuario.aguardando_aprovacao:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "Seu cadastro ainda está aguardando a aprovação do administrador da instituição.")
    if not usuario.ativo:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Sua conta está inativa. Procure o administrador do sistema.")
    if usuario.papel == "aluno":
        aluno = db.get(Aluno, usuario.aluno_id)
        if aluno is None or aluno.excluido_em is not None or not aluno.ativo:
            raise HTTPException(status.HTTP_403_FORBIDDEN,
                                "Seu cadastro de aluno não está disponível. Procure o professor ou a escola.")
    usuario.tentativas_falhas = 0
    usuario.bloqueado_ate = None
    usuario.ultimo_login = agora
    auditoria.registrar(db, usuario.id, "login", "usuario", usuario.id)
    db.commit()
    token, expira = criar_token(usuario.id, usuario.token_versao, settings.chave_jwt(), settings.token_horas)
    return TokenOut(access_token=token, expira_em=expira, usuario=usuario_out(usuario))


IDADE_CONSENTIMENTO = 12  # LGPD art. 14 + ECA art. 2º: criança = até 12 anos incompletos


@router.post("/cadastro-aluno", response_model=TokenOut, status_code=201)
def cadastro_aluno(dados: CadastroAlunoIn, request: Request, db: Session = Depends(get_db),
                   settings: Settings = Depends(get_settings)) -> TokenOut:
    """Conta de aluno, só leitura dos próprios resultados. O vínculo é feito pela matrícula e pela data de
    nascimento já cadastradas pela escola; abaixo de 12 anos, quem cria é o responsável, com consentimento."""
    limite = request.app.state.limite_cadastro_aluno
    origem = request.client.host if request.client else "desconhecida"
    espera = limite.segundos_bloqueado(origem)
    if espera:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"Muitas tentativas. Tente novamente em {max(1, espera // 60)} min.")

    matricula = dados.matricula.lower()
    candidatos = list(db.scalars(select(Aluno).where(
        func.lower(Aluno.matricula) == matricula, Aluno.data_nascimento == dados.data_nascimento,
        Aluno.excluido_em.is_(None), Aluno.ativo.is_(True),
    )))
    if not candidatos:
        limite.registrar_falha(origem)
        # Mensagem única: não revela se a matrícula existe com outra data de nascimento.
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "Não encontramos um aluno com esta matrícula e data de nascimento. Confira os dados "
                            "ou procure o professor de Educação Física.")
    if len(candidatos) > 1:
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "Há mais de um aluno com estes dados em escolas diferentes. Procure o professor "
                            "para que ele confira o cadastro.")
    aluno = candidatos[0]
    if db.scalar(select(Usuario.id).where(Usuario.aluno_id == aluno.id)):
        raise HTTPException(status.HTTP_409_CONFLICT,
                            "Este aluno já tem uma conta. Se esqueceu a senha, peça ao professor ou à escola para "
                            "redefini-la.")
    if db.scalar(select(Usuario.id).where(func.lower(Usuario.email) == dados.email.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, "Este e-mail já é usado por outra conta.")

    agora = datetime.now(UTC)
    menor_de_12 = idade_em(aluno.data_nascimento, date.today()) < IDADE_CONSENTIMENTO
    if menor_de_12 and not (dados.responsavel_nome and dados.consentimento_responsavel):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "Como o aluno tem menos de 12 anos, a conta deve ser criada pelo pai, mãe ou responsável, "
                            "informando o nome e confirmando o consentimento.")
    try:
        validar_forca_senha(dados.senha)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc

    usuario = Usuario(
        nome=aluno.nome, email=dados.email.lower(), senha_hash=hash_senha(dados.senha), papel="aluno",
        aluno_id=aluno.id, ultimo_login=agora,
        responsavel_nome=dados.responsavel_nome if menor_de_12 else None,
        consentimento_em=agora if menor_de_12 else None,
    )
    db.add(usuario)
    db.flush()
    auditoria.registrar(db, usuario.id, "criar_conta_aluno", "usuario", usuario.id,
                        {"consentimento_responsavel": menor_de_12})
    db.commit()
    token, expira = criar_token(usuario.id, usuario.token_versao, settings.chave_jwt(), settings.token_horas)
    return TokenOut(access_token=token, expira_em=expira, usuario=usuario_out(usuario))


@router.post("/cadastro-professor", status_code=201)
def cadastro_professor(dados: CadastroProfessorIn, request: Request, db: Session = Depends(get_db)) -> dict[str, str]:
    """Pedido de conta de professor (avaliador). A conta nasce **inativa, sem instituições** e só passa a
    funcionar quando um administrador aprova e escolhe as instituições em Administração → Usuários."""
    limite = request.app.state.limite_cadastro_professor
    origem = request.client.host if request.client else "desconhecida"
    espera = limite.segundos_bloqueado(origem)
    if espera:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"Muitos pedidos de cadastro. Tente novamente em {max(1, espera // 60)} min.")
    limite.registrar_falha(origem)  # conta todo pedido: evita criação de contas em massa
    if db.scalar(select(Usuario.id).where(func.lower(Usuario.email) == dados.email.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, "Este e-mail já é usado por outra conta.")
    try:
        validar_forca_senha(dados.senha)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    usuario = Usuario(nome=dados.nome, email=dados.email.lower(), senha_hash=hash_senha(dados.senha), papel="avaliador",
                      ativo=False, aguardando_aprovacao=True, solicitacao=dados.solicitacao)
    db.add(usuario)
    db.flush()
    auditoria.registrar(db, usuario.id, "pedir_conta_professor", "usuario", usuario.id)
    db.commit()
    return {"mensagem": "Cadastro enviado. Você poderá entrar assim que o administrador da instituição aprovar."}


@router.post("/cadastro-profissional", response_model=TokenOut, status_code=201)
def cadastro_profissional(dados: CadastroProfissionalIn, request: Request, db: Session = Depends(get_db),
                          settings: Settings = Depends(get_settings)) -> TokenOut:
    """Uso individual ou profissional autônomo (personal trainer, assessoria, clínica, academia, equipe).

    Cria a conta (avaliador) **e uma organização nova, só dela**. Como ninguém mais tem acesso a essa
    organização e a conta não ganha acesso a nenhuma outra, não há o que aprovar: a conta já entra.
    Quem quer avaliar numa instituição que já existe usa o pedido de conta de professor (com aprovação)."""
    limite = request.app.state.limite_cadastro_profissional
    origem = request.client.host if request.client else "desconhecida"
    espera = limite.segundos_bloqueado(origem)
    if espera:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"Muitos cadastros. Tente novamente em {max(1, espera // 60)} min.")
    limite.registrar_falha(origem)  # conta todo cadastro: evita criação de contas em massa
    if db.scalar(select(Usuario.id).where(func.lower(Usuario.email) == dados.email.lower())):
        raise HTTPException(status.HTTP_409_CONFLICT, "Este e-mail já é usado por outra conta.")
    try:
        validar_forca_senha(dados.senha)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    agora = datetime.now(UTC)
    usuario = Usuario(nome=dados.nome, email=dados.email.lower(), senha_hash=hash_senha(dados.senha), papel="avaliador",
                      ultimo_login=agora)
    db.add(usuario)
    db.flush()
    # Mesma rotina do cadastro de instituição pelo app: valida, versiona e vincula a conta à organização.
    org = registros.salvar_instituicao(db, usuario, novo_id(), {"nome": dados.organizacao_nome,
                                                                 "tipo": dados.organizacao_tipo}, None)
    auditoria.registrar(db, usuario.id, "criar_conta_profissional", "usuario", usuario.id, {"instituicao": org.id})
    db.commit()
    db.refresh(usuario)
    token, expira = criar_token(usuario.id, usuario.token_versao, settings.chave_jwt(), settings.token_horas)
    return TokenOut(access_token=token, expira_em=expira, usuario=usuario_out(usuario))


@router.get("/me", response_model=UsuarioOut)
def me(usuario: Usuario = Depends(usuario_autenticado)) -> UsuarioOut:
    return usuario_out(usuario)


@router.post("/trocar-senha", status_code=204)
def trocar_senha(dados: TrocarSenhaIn, usuario: Usuario = Depends(usuario_autenticado),
                 db: Session = Depends(get_db)) -> None:
    if not verificar_senha(dados.senha_atual, usuario.senha_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Senha atual incorreta.")
    try:
        validar_forca_senha(dados.nova_senha)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    usuario.senha_hash = hash_senha(dados.nova_senha)
    usuario.token_versao += 1  # encerra sessões abertas em outros dispositivos
    auditoria.registrar(db, usuario.id, "trocar_senha", "usuario", usuario.id)
    db.commit()
