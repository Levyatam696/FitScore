"""Comandos de linha de comando: criação de administrador e dados de demonstração."""
from __future__ import annotations

from sqlalchemy import select

from app import cli
from app.config import get_settings
from app.database import Database
from app.domain import classificacao as cl
from app.domain.calculos import idade_em
from app.domain.referencia import carregar_conjunto
from app.models import Aluno, Avaliacao, Instituicao


def test_criar_admin_e_demo(tmp_path, monkeypatch):
    monkeypatch.setenv("FITSCORE_DATABASE_URL", f"sqlite:///{(tmp_path / 'cli.db').as_posix()}")
    get_settings.cache_clear()
    try:
        assert cli.main(["demo"]) == 1  # exige administrador antes
        assert cli.main(["criar-admin", "--email", "adm@fitscore.example.com", "--nome", "Adm Teste", "--senha", "curta"]) == 1
        assert cli.main(["criar-admin", "--email", "adm@fitscore.example.com", "--nome", "Adm Teste", "--senha", "SenhaForte123"]) == 0
        assert cli.main(["criar-admin", "--email", "ADM@fitscore.example.com", "--nome", "Outro", "--senha", "SenhaForte123"]) == 1
        assert cli.main(["demo"]) == 0
        assert cli.main(["demo"]) == 0  # idempotente

        refs = carregar_conjunto(get_settings().reference_dir)
        ref = refs.padrao
        db = Database(get_settings().database_url)
        with db.SessionLocal() as s:
            insts = list(s.scalars(select(Instituicao)))
            assert len(insts) == 2 and all(i.nome.startswith(cli.PREFIXO_DEMO) for i in insts)
            assert {i.tipo for i in insts} == {"escola", "academia"}
            alunos = list(s.scalars(select(Aluno)))
            assert len(alunos) == 11 and all("Demo" in a.nome for a in alunos)
            avaliacoes = list(s.scalars(select(Avaliacao)))
            assert len(avaliacoes) == 30
            adultos = [av for av in avaliacoes if av.tabela_referencia == "adultos-oms"]
            assert len(adultos) == 6
            for av in adultos:
                assert idade_em(av.aluno.data_nascimento, av.data_avaliacao) >= 20
                assert {r.item for r in av.resultados if r.origem == "calculado"} == {"imc", "rce", "rcq"}
                assert all(r.zona_saude is None and r.categoria_desempenho is None for r in av.resultados)
                assert {r.item for r in av.resultados if r.faixa} == {"imc", "rce", "rcq", "perimetro_cintura"}
                assert av.status == "concluida"  # só os itens selecionados contam
            for av in [av for av in avaliacoes if av.tabela_referencia == "proesp-br-2021"]:
                idade = idade_em(av.aluno.data_nascimento, av.data_avaliacao)
                assert 6 <= idade <= 17
                valores = {r.item: r.valor for r in av.resultados if r.valor is not None and r.origem == "informado"}
                for item, valor in valores.items():
                    cl.validar_valor(ref, item, valor)  # dentro dos limites de plausibilidade
                calculados = {r.item for r in av.resultados if r.origem == "calculado"}
                assert calculados == {"imc", "rce"}  # gravados pelo servidor a partir das medidas
                assert av.idade_na_avaliacao == idade and av.status in ("em_andamento", "concluida")
                # estatura coerente com a idade (evita "criança de 7 anos com 1,60 m")
                assert 80 + 6 * idade - 6 <= valores["estatura"] <= 80 + 6 * idade + 6
    finally:
        get_settings.cache_clear()
