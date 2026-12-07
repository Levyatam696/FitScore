"""Aplicação FastAPI do FitScore: API em /api e, em produção, o frontend compilado (PWA)."""
from __future__ import annotations

import asyncio
import contextlib
import hmac
import logging
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from . import migracoes
from .config import Settings, get_settings
from .database import Database
from .domain.referencia import ProvedorReferencia
from .models import Usuario
from .routers import auth, avaliacoes, cadastros, consultas, meus_dados, sistema, usuarios
from .security import hash_senha, validar_forca_senha
from .services import backup, registros
from .services.erros import Conflito, ErroNegocio
from .services.limite import LimiteTentativas

logger = logging.getLogger("fitscore")

CSP = (
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
    "font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; "
    "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
)


def _bootstrap_admin(db: Database, settings: Settings) -> None:
    with db.SessionLocal() as s:
        if s.scalar(select(Usuario.id).limit(1)):
            return
        if not (settings.admin_email and settings.admin_senha):
            logger.warning(
                "Nenhum usuário cadastrado. Crie o primeiro administrador com "
                "'python -m app.cli criar-admin' ou defina FITSCORE_ADMIN_EMAIL e FITSCORE_ADMIN_SENHA."
            )
            return
        validar_forca_senha(settings.admin_senha)
        s.add(Usuario(nome=settings.admin_nome, email=settings.admin_email.lower(),
                      senha_hash=hash_senha(settings.admin_senha), papel="admin"))
        s.commit()
        logger.info("Administrador inicial criado a partir das variáveis de ambiente.")


async def _backup_periodico(settings: Settings) -> None:
    while True:
        await asyncio.to_thread(backup.criar_se_necessario, settings.database_url, settings.backup_dir, settings.backup_retencao)
        await asyncio.sleep(timedelta(hours=1).total_seconds())


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    settings.chave_jwt()  # falha cedo se a chave for obrigatória e estiver ausente
    db = Database(settings.database_url)
    referencias = ProvedorReferencia(Path(settings.reference_dir))

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        migracoes.atualizar_banco(settings.database_url, settings.backup_dir)  # migrações versionadas (Alembic)
        ref = referencias.obter()  # tabela inválida impede a inicialização
        with db.SessionLocal() as s:
            if n := registros.recalcular_derivados(s, ref):
                logger.info("Campos derivados preenchidos em %d avaliação(ões) anteriores à migração.", n)
        _bootstrap_admin(db, settings)
        tarefa = None
        if settings.ambiente != "teste":
            tarefa = asyncio.create_task(_backup_periodico(settings))
        yield
        if tarefa:
            tarefa.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await tarefa
        db.engine.dispose()

    app = FastAPI(
        title="FitScore API",
        version="1.0.0",
        description="Avaliação física escolar com base no PROESP-Br.",
        lifespan=lifespan,
        docs_url=None if settings.producao else "/api/docs",
        redoc_url=None,
        openapi_url=None if settings.producao else "/api/openapi.json",
    )
    app.state.settings = settings
    app.state.db = db
    app.state.referencias = referencias
    # Criação de conta de aluno: até 10 tentativas que não conferem por origem a cada 15 minutos.
    app.state.limite_cadastro_aluno = LimiteTentativas(maximo=10, janela_s=15 * 60)
    # Pedido de conta de professor: até 5 pedidos por origem a cada hora (cada pedido conta).
    app.state.limite_cadastro_professor = LimiteTentativas(maximo=5, janela_s=60 * 60)
    # Conta de uso individual/profissional (cria organização própria): mesmo limite.
    app.state.limite_cadastro_profissional = LimiteTentativas(maximo=5, janela_s=60 * 60)

    if not settings.producao:
        app.add_middleware(
            CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"],
        )

    @app.middleware("http")
    async def cabecalhos_seguranca(request: Request, call_next):
        caminho = request.url.path
        if settings.proxy_segredo and caminho.startswith("/api/") and caminho != "/api/saude":
            # Só o Worker conhece o segredo; sem ele, quem chamasse o servidor direto poderia forjar
            # X-Forwarded-For e escapar do limite de tentativas de login.
            recebido = request.headers.get("X-FitScore-Proxy", "")
            if not hmac.compare_digest(recebido.encode(), settings.proxy_segredo.encode()):
                return JSONResponse({"detail": "Acesso direto ao servidor não permitido."}, status_code=403,
                                    headers={"Cache-Control": "no-store"})
        resposta = await call_next(request)
        resposta.headers.setdefault("X-Content-Type-Options", "nosniff")
        resposta.headers.setdefault("Referrer-Policy", "no-referrer")
        resposta.headers.setdefault("X-Frame-Options", "DENY")
        resposta.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        resposta.headers.setdefault("Content-Security-Policy", CSP)
        if request.url.path.startswith("/api/") and "Cache-Control" not in resposta.headers:
            resposta.headers["Cache-Control"] = "no-store"
        if settings.producao:
            resposta.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return resposta

    @app.exception_handler(ErroNegocio)
    async def _erro_negocio(_: Request, exc: ErroNegocio):
        corpo = {"detail": exc.mensagem}
        if isinstance(exc, Conflito):
            corpo["registro"] = exc.registro
        return JSONResponse(corpo, status_code=exc.status_http)

    @app.exception_handler(IntegrityError)
    async def _erro_integridade(_: Request, exc: IntegrityError):
        # Última barreira: o banco recusou a gravação (restrição única, CHECK ou chave estrangeira).
        logger.warning("Violação de integridade recusada pelo banco: %s", exc.orig)
        return JSONResponse({"detail": registros.MENSAGEM_INTEGRIDADE}, status_code=409)

    @app.exception_handler(RequestValidationError)
    async def _erro_validacao(_: Request, exc: RequestValidationError):
        partes = []
        for err in exc.errors():
            campo = ".".join(str(p) for p in err["loc"] if p not in ("body", "query", "path"))
            partes.append(f"{campo}: {err['msg'].removeprefix('Value error, ')}" if campo else err["msg"])
        return JSONResponse({"detail": "; ".join(partes)}, status_code=422)

    for r in (auth.router, usuarios.router, cadastros.router, avaliacoes.router, consultas.router, sistema.router,
              meus_dados.router):
        app.include_router(r)

    dist = Path(settings.frontend_dist)
    if dist.joinpath("index.html").exists():
        raiz = dist.resolve()

        @app.get("/{caminho:path}", include_in_schema=False)
        async def spa(caminho: str):
            if caminho.startswith("api/"):
                return JSONResponse({"detail": "Recurso não encontrado."}, status_code=404)
            alvo = (raiz / caminho).resolve()
            if caminho and alvo.is_file() and raiz in alvo.parents:
                cabecalhos = {}
                if caminho in ("sw.js", "registerSW.js", "manifest.webmanifest") or caminho.endswith(".html"):
                    cabecalhos["Cache-Control"] = "no-cache"
                elif caminho.startswith("assets/"):
                    cabecalhos["Cache-Control"] = "public, max-age=31536000, immutable"
                return FileResponse(alvo, headers=cabecalhos)
            return FileResponse(raiz / "index.html", headers={"Cache-Control": "no-cache"})

    return app


def get_app() -> FastAPI:
    """Fábrica usada pelo uvicorn: ``uvicorn app.main:get_app --factory``."""
    return create_app()
