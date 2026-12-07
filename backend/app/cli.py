"""Utilitários de linha de comando.

    python -m app.cli migrar          # cria/atualiza o banco (migrações versionadas)
    python -m app.cli situacao        # versão do banco e migrações pendentes
    python -m app.cli criar-admin --email voce@escola.br --nome "Seu Nome"
    python -m app.cli demo            # dados de DEMONSTRAÇÃO, claramente identificados
    python -m app.cli backup
    python -m app.cli backups         # lista as cópias existentes
    python -m app.cli restaurar data/backups/fitscore-AAAAMMDD-HHMMSS.db --confirmar
    python -m app.cli recalcular      # refaz idade/status/IMC/RCE/classificação gravados
"""
from __future__ import annotations

import argparse
import getpass
import random
import sys
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy import func, select

from . import migracoes
from .config import get_settings
from .database import Database
from .domain.calculos import idade_em
from .domain.referencia import carregar_conjunto
from .models import Instituicao, Usuario, novo_id
from .security import hash_senha, validar_forca_senha
from .services import backup, registros

PREFIXO_DEMO = "[DEMONSTRAÇÃO]"


def migrar(_: argparse.Namespace) -> int:
    s = get_settings()
    revisao = migracoes.atualizar_banco(s.database_url, s.backup_dir)
    db = Database(s.database_url)
    with db.SessionLocal() as sessao:
        n = registros.recalcular_derivados(sessao, carregar_conjunto(s.reference_dir))
    db.engine.dispose()
    print(f"Banco na revisão {revisao}." + (f" Derivados preenchidos em {n} avaliação(ões)." if n else ""))
    return 0


def situacao(_: argparse.Namespace) -> int:
    estado = migracoes.situacao(get_settings().database_url)
    print(f"Revisão atual: {estado['atual'] or '(nenhuma)'}; mais recente: {estado['mais_recente']}.")
    if estado["legado"]:
        print("Banco criado antes das migrações versionadas: rode 'migrar'.")
    elif estado["atual"] != estado["mais_recente"]:
        print("Há migrações pendentes: rode 'migrar'.")
    return 0


def recalcular(_: argparse.Namespace) -> int:
    s = get_settings()
    db = Database(s.database_url)
    db.migrar(s.backup_dir)
    with db.SessionLocal() as sessao:
        n = registros.recalcular_derivados(sessao, carregar_conjunto(s.reference_dir), somente_pendentes=False)
    db.engine.dispose()
    print(f"Campos derivados recalculados em {n} avaliação(ões), cada uma com o seu protocolo.")
    return 0


def listar_backups(_: argparse.Namespace) -> int:
    s = get_settings()
    copias = sorted(s.backup_dir.glob("*.db"), reverse=True) if s.backup_dir.exists() else []
    if not copias:
        print(f"Nenhuma cópia em {s.backup_dir}.")
    for p in copias:
        print(f"{p.name}\t{p.stat().st_size / 1024:.0f} KiB")
    return 0


def restaurar(args: argparse.Namespace) -> int:
    s = get_settings()
    if not args.confirmar:
        print("A restauração SUBSTITUI o banco atual (uma cópia dele é guardada antes). "
              "Pare o servidor e repita com --confirmar.", file=sys.stderr)
        return 1
    try:
        seguranca = backup.restaurar(s.database_url, Path(args.arquivo), s.backup_dir)
    except RuntimeError as exc:
        print(f"Erro: {exc}", file=sys.stderr)
        return 1
    print("Banco restaurado." + (f" Cópia do banco anterior: {seguranca}" if seguranca else ""))
    return 0


def criar_admin(args: argparse.Namespace) -> int:
    s = get_settings()
    db = Database(s.database_url)
    db.migrar(s.backup_dir)
    senha = args.senha or getpass.getpass("Senha (mín. 10 caracteres, letras e números): ")
    try:
        validar_forca_senha(senha)
    except ValueError as exc:
        print(f"Erro: {exc}", file=sys.stderr)
        return 1
    with db.SessionLocal() as s:
        if s.scalar(select(Usuario.id).where(func.lower(Usuario.email) == args.email.lower())):
            print("Erro: já existe usuário com este e-mail.", file=sys.stderr)
            return 1
        s.add(Usuario(nome=args.nome, email=args.email.lower(), senha_hash=hash_senha(senha), papel="admin"))
        s.commit()
    print(f"Administrador {args.email} criado.")
    return 0


def _valores_demo(ref, rnd: random.Random, sexo: str, idade: int, perfil: float) -> dict[str, float]:
    """Valores FICTÍCIOS mas coerentes com a idade: medidas por aproximação simples e testes sorteados
    entre as faixas 'razoável' e 'muito bom' da própria tabela de referência (só para a demonstração)."""
    estatura = 80 + 6 * idade + rnd.uniform(-5, 5)
    imc = 15 + 0.45 * (idade - 6) + rnd.uniform(-1.5, 3.5)
    valores: dict[str, float] = {
        "estatura": round(estatura, 1),
        "massa_corporal": round(imc * (estatura / 100) ** 2, 1),
        "envergadura": round(estatura + rnd.uniform(-4, 4), 1),
        "perimetro_cintura": round(estatura * rnd.uniform(0.40, 0.50), 1),
    }
    for item, crit in ref.tabela["desempenho"]["criterios"].items():
        cortes = crit["cortes"][sexo][str(idade)]
        baixo, alto = cortes["razoavel"], cortes["muito_bom"]
        p = min(1.0, max(0.0, perfil + rnd.uniform(-0.25, 0.25)))
        v = baixo + (alto - baixo) * p  # funciona nos dois sentidos (menor_melhor tem razoavel > muito_bom)
        valores[item] = round(v, ref.itens[item]["casas_decimais"])
    return valores


def _demo_adultos(s, admin, refs, rnd: random.Random, hoje: date) -> None:
    """Organização FICTÍCIA de público adulto (academia), com o protocolo de adultos. Os valores são
    sorteados em intervalos amplos só para a demonstração; não representam pessoas reais."""
    if not refs.existe("adultos-oms"):
        return
    org = registros.salvar_instituicao(s, admin, novo_id(), {
        "nome": f"{PREFIXO_DEMO} Academia Fictícia FitScore", "tipo": "academia",
        "observacoes": "Dados fictícios para demonstração. Não representam pessoas reais.",
    }, None)
    itens = ["massa_corporal", "estatura", "perimetro_cintura", "perimetro_quadril", "preensao_manual", "flexao_bracos",
             "prancha"]
    for i, nome in enumerate(["Irene Demo", "João Demo", "Lúcia Demo"]):
        sexo = "F" if i % 2 == 0 else "M"
        nasc = date(hoje.year - (28 + 9 * i), 3 + i, 10 + i)
        pessoa = registros.salvar_aluno(s, admin, novo_id(), {
            "instituicao_id": org.id, "nome": f"{nome} Exemplo", "sexo": sexo, "data_nascimento": nasc.isoformat(),
            "turma": "Turma da manhã (demonstração)",
            "observacoes": "Registro de demonstração (dados fictícios).",
        }, None)
        estatura = rnd.uniform(155, 172) if sexo == "F" else rnd.uniform(168, 186)
        for meses in (6, 0):
            imc = rnd.uniform(21, 31)
            cintura = estatura * rnd.uniform(0.42, 0.58)
            valores = {
                "estatura": round(estatura, 1),
                "massa_corporal": round(imc * (estatura / 100) ** 2, 1),
                "perimetro_cintura": round(cintura, 1),
                "perimetro_quadril": round(cintura / rnd.uniform(0.75, 0.95), 1),
                "preensao_manual": round(rnd.uniform(22, 48), 1),
                "flexao_bracos": rnd.randint(5, 35),
                "prancha": rnd.randint(30, 150),
            }
            registros.salvar_avaliacao(s, admin, refs, novo_id(), {
                "aluno_id": pessoa.id, "data_avaliacao": (hoje - timedelta(days=30 * meses + 2)).isoformat(),
                "local": "Sala de avaliação (demonstração)", "resultados": valores, "nao_realizados": {},
                "protocolo": "adultos-oms", "itens_selecionados": itens,
            }, None)


def demo(args: argparse.Namespace) -> int:
    """Cria uma instituição e alunos FICTÍCIOS, marcados como demonstração, com avaliações plausíveis."""
    settings = get_settings()
    db = Database(settings.database_url)
    db.migrar(settings.backup_dir)
    refs = carregar_conjunto(settings.reference_dir)
    ref = refs.protocolo("proesp-br-2021")
    rnd = random.Random(2021)  # noqa: S311 (dados de demonstração reproduzíveis, não criptografia)
    with db.SessionLocal() as s:
        admin = s.scalar(select(Usuario).where(Usuario.papel == "admin").limit(1))
        if admin is None:
            print("Crie um administrador antes (criar-admin).", file=sys.stderr)
            return 1
        if s.scalar(select(Instituicao.id).where(Instituicao.nome.like(f"{PREFIXO_DEMO}%"))):
            print("Os dados de demonstração já existem.")
            return 0
        inst = registros.salvar_instituicao(s, admin, novo_id(), {
            "nome": f"{PREFIXO_DEMO} Escola Fictícia FitScore", "tipo": "escola", "rede": "publica",
            "observacoes": "Dados fictícios para demonstração. Não representam pessoas reais.",
        }, None)
        nomes = ["Ana Demo", "Bruno Demo", "Carla Demo", "Diego Demo", "Elisa Demo", "Felipe Demo", "Gabriela Demo", "Heitor Demo"]
        hoje = date.today()
        for i, nome in enumerate(nomes):
            sexo = "F" if i % 2 == 0 else "M"
            idade = 8 + i
            nasc = date(hoje.year - idade, 1 + (i * 3) % 12, 1 + i)
            aluno = registros.salvar_aluno(s, admin, novo_id(), {
                "instituicao_id": inst.id, "nome": f"{nome} Exemplo", "sexo": sexo, "data_nascimento": nasc.isoformat(),
                "serie": f"{min(9, idade - 5)}º ano", "turma": "A" if i < 4 else "B",
                "possui_deficiencia": i == 5, "deficiencia_descricao": "Baixa visão (exemplo fictício)" if i == 5 else None,
                "praticas_esportivas": [{"modalidade": "Futsal", "frequencia_semanal": 2, "duracao_minutos": 60}] if i % 3 == 0 else [],
                "observacoes": "Registro de demonstração (dados fictícios).",
            }, None)
            perfil = rnd.uniform(0.15, 0.85)  # posição "típica" do aluno entre as faixas de desempenho
            for k, meses in enumerate((12, 6, 0)):
                data_av = hoje - timedelta(days=30 * meses + 3)
                base = _valores_demo(ref, rnd, sexo, max(6, min(17, idade_em(nasc, data_av))), perfil + 0.05 * k)
                if meses == 0 and i % 2 == 1:  # avaliação em andamento (RF37)
                    for chave in ("medicine_ball", "quadrado", "salto_horizontal", "corrida_20m"):
                        base.pop(chave)
                registros.salvar_avaliacao(s, admin, refs, novo_id(), {
                    "aluno_id": aluno.id, "data_avaliacao": data_av.isoformat(), "horario": "09:30",
                    "temperatura_c": round(rnd.uniform(19, 29), 1), "local": "Quadra (demonstração)",
                    "resultados": base, "nao_realizados": {}, "protocolo": "proesp-br-2021",
                }, None)
        _demo_adultos(s, admin, refs, rnd, hoje)
        s.commit()
    print("Dados de demonstração criados (todos marcados como fictícios).")
    return 0


def fazer_backup(_: argparse.Namespace) -> int:
    s = get_settings()
    print(backup.criar(s.database_url, s.backup_dir, s.backup_retencao))
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="comando", required=True)
    a = sub.add_parser("criar-admin", help="cria um usuário administrador")
    a.add_argument("--email", required=True)
    a.add_argument("--nome", required=True)
    a.add_argument("--senha", help="(evite: prefira digitar quando solicitado)")
    a.set_defaults(func=criar_admin)
    sub.add_parser("demo", help="carrega dados fictícios de demonstração").set_defaults(func=demo)
    sub.add_parser("backup", help="cria uma cópia de segurança do banco SQLite").set_defaults(func=fazer_backup)
    sub.add_parser("migrar", help="cria/atualiza o banco pelas migrações versionadas").set_defaults(func=migrar)
    sub.add_parser("situacao", help="mostra a revisão do banco e se há migrações pendentes").set_defaults(func=situacao)
    sub.add_parser("backups", help="lista as cópias de segurança").set_defaults(func=listar_backups)
    sub.add_parser("recalcular", help="recalcula idade, status, IMC/RCE e classificações gravados").set_defaults(func=recalcular)
    r = sub.add_parser("restaurar", help="restaura o banco a partir de uma cópia de segurança (servidor parado)")
    r.add_argument("arquivo")
    r.add_argument("--confirmar", action="store_true", help="confirma a substituição do banco atual")
    r.set_defaults(func=restaurar)
    args = p.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
