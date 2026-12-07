"""Cópias de segurança do banco SQLite (para PostgreSQL use pg_dump; ver docs/operacao.md)."""
from __future__ import annotations

import logging
import sqlite3
from datetime import datetime, timedelta, UTC
from pathlib import Path

logger = logging.getLogger(__name__)
PREFIXO = "fitscore-"


def caminho_sqlite(database_url: str) -> Path | None:
    if not database_url.startswith("sqlite:///"):
        return None
    caminho = database_url.removeprefix("sqlite:///")
    return None if caminho in ("", ":memory:") else Path(caminho)


def listar(diretorio: Path) -> list[dict]:
    if not diretorio.exists():
        return []
    arquivos = sorted(diretorio.glob(f"{PREFIXO}*.db"), reverse=True)
    return [
        {"arquivo": p.name, "tamanho_bytes": p.stat().st_size, "criado_em": datetime.fromtimestamp(p.stat().st_mtime).isoformat()}
        for p in arquivos
    ]


def criar(database_url: str, diretorio: Path, retencao: int) -> Path:
    origem = caminho_sqlite(database_url)
    if origem is None:
        raise RuntimeError("Backup automático disponível apenas para SQLite. Em PostgreSQL utilize pg_dump.")
    diretorio.mkdir(parents=True, exist_ok=True)
    destino = diretorio / f"{PREFIXO}{datetime.now().strftime('%Y%m%d-%H%M%S')}.db"
    with sqlite3.connect(origem) as src, sqlite3.connect(destino) as dst:
        src.backup(dst)  # cópia consistente mesmo com o banco em uso
    with sqlite3.connect(destino) as chk:
        if chk.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            destino.unlink(missing_ok=True)
            raise RuntimeError("A cópia de segurança falhou na verificação de integridade.")
    for antigo in sorted(diretorio.glob(f"{PREFIXO}*.db"), reverse=True)[retencao:]:
        antigo.unlink(missing_ok=True)
    logger.info("Backup criado: %s", destino.name)
    return destino


def verificar_arquivo(arquivo: Path) -> None:
    """Confere se o arquivo é um banco SQLite íntegro do FitScore (sem alterá-lo)."""
    if not arquivo.is_file():
        raise RuntimeError(f"Arquivo não encontrado: {arquivo}")
    try:
        with sqlite3.connect(f"{arquivo.resolve().as_uri()}?mode=ro", uri=True) as c:
            if c.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise RuntimeError("O arquivo de backup está corrompido (integrity_check falhou).")
            tabelas = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    except sqlite3.DatabaseError as exc:
        raise RuntimeError(f"O arquivo não é um banco SQLite válido: {exc}") from exc
    faltando = {"usuarios", "instituicoes", "alunos", "avaliacoes", "resultados"} - tabelas
    if faltando:
        raise RuntimeError(f"O arquivo não parece ser um backup do FitScore (faltam: {', '.join(sorted(faltando))}).")


def restaurar(database_url: str, arquivo: Path, diretorio: Path) -> Path | None:
    """Substitui o banco atual pelo conteúdo de ``arquivo``.

    Antes, verifica o backup e guarda uma cópia do banco atual (``pre-restauracao-*.db``),
    que permite desfazer a restauração. Depois, o esquema restaurado é levado à versão atual
    pelas migrações. O servidor deve estar parado durante a restauração.
    """
    destino = caminho_sqlite(database_url)
    if destino is None:
        raise RuntimeError("Restauração automática disponível apenas para SQLite. Em PostgreSQL utilize pg_restore.")
    verificar_arquivo(arquivo)
    if destino.exists() and destino.resolve() == arquivo.resolve():
        raise RuntimeError("O arquivo de backup é o próprio banco em uso.")
    seguranca = None
    if destino.exists():
        diretorio.mkdir(parents=True, exist_ok=True)
        seguranca = diretorio / f"pre-restauracao-{datetime.now().strftime('%Y%m%d-%H%M%S-%f')}.db"
        with sqlite3.connect(destino) as src, sqlite3.connect(seguranca) as dst:
            src.backup(dst)
    destino.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(arquivo) as src, sqlite3.connect(destino) as dst:
        src.backup(dst)  # cópia página a página, atômica para quem abrir o banco depois
    from ..migracoes import atualizar_banco

    atualizar_banco(database_url)
    _reconciliar_sincronizacao(destino, seguranca)
    logger.warning("Banco restaurado a partir de %s (cópia do anterior: %s).", arquivo, seguranca)
    return seguranca


ENTIDADES_SINCRONIZADAS = (("instituicao", "instituicoes"), ("aluno", "alunos"), ("avaliacao", "avaliacoes"))


def _contador(c: sqlite3.Connection) -> int:
    linha = c.execute("SELECT valor FROM contadores WHERE nome = 'sync'").fetchone()
    return int(linha[0]) if linha else 0


def _reconciliar_sincronizacao(destino: Path, anterior: Path | None) -> None:
    """Faz os aparelhos convergirem para o estado restaurado, sem mudar o protocolo de sincronização.

    Os aparelhos guardam o cursor ``seq`` do banco anterior, que é maior que o do backup. Por isso:
    (1) todos os ``seq`` restaurados são deslocados para cima de qualquer cursor possível — cada
    aparelho recebe de novo os registros, já no estado restaurado; (2) registros que existiam no
    banco anterior e não existem no backup recebem uma marca de eliminação — os aparelhos apagam
    a cópia local; (3) o contador continua acima de tudo isso.
    """
    with sqlite3.connect(destino) as c:
        teto = _contador(c)
        ids_anteriores: dict[str, set[str]] = {}
        if anterior is not None:
            with sqlite3.connect(anterior) as a:
                teto = max(teto, _contador(a))
                for entidade, tabela in ENTIDADES_SINCRONIZADAS:
                    ids_anteriores[entidade] = {r[0] for r in a.execute(f"SELECT id FROM {tabela}")}  # noqa: S608
        for tabela in ("instituicoes", "alunos", "avaliacoes", "eliminacoes"):
            c.execute(f"UPDATE {tabela} SET seq = seq + ?", (teto,))  # noqa: S608 - nomes fixos
        proximo = max(teto, *(c.execute(f"SELECT COALESCE(MAX(seq), 0) FROM {t}").fetchone()[0]  # noqa: S608
                              for t in ("instituicoes", "alunos", "avaliacoes", "eliminacoes")))
        momento = datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S.%f")
        for entidade, tabela in ENTIDADES_SINCRONIZADAS:
            atuais = {r[0] for r in c.execute(f"SELECT id FROM {tabela}")}  # noqa: S608
            for registro_id in sorted(ids_anteriores.get(entidade, set()) - atuais):
                proximo += 1
                c.execute("INSERT INTO eliminacoes (entidade, registro_id, seq, momento) VALUES (?, ?, ?, ?)",
                          (entidade, registro_id, proximo, momento))
        if c.execute("UPDATE contadores SET valor = ? WHERE nome = 'sync'", (proximo,)).rowcount == 0:
            c.execute("INSERT INTO contadores (nome, valor) VALUES ('sync', ?)", (proximo,))


def criar_se_necessario(database_url: str, diretorio: Path, retencao: int, intervalo: timedelta = timedelta(hours=24)) -> None:
    if caminho_sqlite(database_url) is None or not caminho_sqlite(database_url).exists():
        return
    existentes = sorted(diretorio.glob(f"{PREFIXO}*.db"), reverse=True) if diretorio.exists() else []
    if existentes and datetime.now() - datetime.fromtimestamp(existentes[0].stat().st_mtime) < intervalo:
        return
    try:
        criar(database_url, diretorio, retencao)
    except Exception:
        logger.exception("Falha ao criar backup automático.")
