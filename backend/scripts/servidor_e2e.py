"""Servidor descartável para os testes de ponta a ponta (Playwright).

Cria um banco SQLite temporário com um administrador de teste e sobe a API
servindo o frontend já compilado (frontend/dist). Nada é gravado em data/.

    python scripts/servidor_e2e.py --porta 8799
"""
from __future__ import annotations

import argparse
import os
import secrets
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ))

EMAIL = "e2e-admin@fitscore.example.com"
SENHA = "SenhaE2E12345"


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--porta", type=int, default=8799)
    args = p.parse_args()

    pasta = Path(tempfile.mkdtemp(prefix="fitscore-e2e-"))
    os.environ.update({
        "FITSCORE_AMBIENTE": "teste",
        "FITSCORE_DATABASE_URL": f"sqlite:///{(pasta / 'e2e.db').as_posix()}",
        "FITSCORE_BACKUP_DIR": str(pasta / "backups"),
        "FITSCORE_SECRET_KEY": secrets.token_urlsafe(48),
    })
    from app import cli  # importado depois das variáveis de ambiente

    if cli.main(["criar-admin", "--email", EMAIL, "--nome", "Admin E2E", "--senha", SENHA]) != 0:
        raise SystemExit(1)

    import uvicorn

    from app.main import get_app
    uvicorn.run(get_app(), host="127.0.0.1", port=args.porta, log_level="warning")


if __name__ == "__main__":
    main()
