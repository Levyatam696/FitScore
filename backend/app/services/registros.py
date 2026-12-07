"""Operações de gravação de instituições, alunos e avaliações.

São usadas tanto pela API REST quanto pela sincronização offline, garantindo
que as mesmas validações, regras de acesso, controle de versão e auditoria
valham para os dois caminhos.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..domain import classificacao as cl
from ..domain.calculos import idade_em
from ..domain.referencia import ConjuntoReferencias, Referencia
from ..models import (
    Aluno,
    Avaliacao,
    Contador,
    Eliminacao,
    Instituicao,
    Resultado,
    Usuario,
    UsuarioInstituicao,
    agora,
)
from ..schemas import AlunoIn, AvaliacaoIn, InstituicaoIn
from . import acesso, auditoria
from .erros import AcessoNegado, Conflito, ErroValidacao, NaoEncontrado

ENTIDADES = {"instituicao": Instituicao, "aluno": Aluno, "avaliacao": Avaliacao}

# Campos que só o servidor define. Se vierem do cliente (ex.: o navegador reenviando a cópia
# recebida do servidor), são descartados antes da validação.
CAMPOS_DO_SERVIDOR = frozenset({
    "id", "versao", "seq", "criado_em", "atualizado_em", "excluido_em", "avaliador_id",
    "serie_na_avaliacao", "turma_na_avaliacao", "tabela_referencia", "idade_na_avaliacao", "status",
})


MENSAGEM_INTEGRIDADE = (
    "O registro conflita com dados já existentes (por exemplo, código ou matrícula repetidos, "
    "ou referência a um registro que não existe mais). Nada foi gravado."
)


def sem_campos_do_servidor(dados: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in dados.items() if k not in CAMPOS_DO_SERVIDOR}


# ------------------------------------------------------------------ utilidades
def proximo_seq(db: Session) -> int:
    """Número de sequência global e monotônico das alterações (cursor da sincronização).

    O UPDATE bloqueia a linha do contador até o fim da transação, de modo que a
    ordem dos números coincide com a ordem de efetivação (commit) das gravações.
    """
    resultado = db.execute(update(Contador).where(Contador.nome == "sync").values(valor=Contador.valor + 1))
    if resultado.rowcount == 0:
        db.add(Contador(nome="sync", valor=1))
        db.flush()
    return db.scalar(select(Contador.valor).where(Contador.nome == "sync"))


def mensagem_validacao(exc: ValidationError) -> str:
    partes = []
    for err in exc.errors():
        campo = ".".join(str(p) for p in err["loc"] if p != "__root__")
        msg = err["msg"].removeprefix("Value error, ")
        partes.append(f"{campo}: {msg}" if campo else msg)
    return "; ".join(partes)


def _iso(v: Any) -> Any:
    return v.isoformat() if isinstance(v, (date, datetime)) else v


def _base(r: Any) -> dict[str, Any]:
    return {
        "id": r.id,
        "versao": r.versao,
        "seq": r.seq,
        "criado_em": _iso(r.criado_em),
        "atualizado_em": _iso(r.atualizado_em),
        "excluido_em": _iso(r.excluido_em),
    }


CAMPOS_INSTITUICAO = ("nome", "codigo", "tipo", "rede", "endereco", "cep", "cidade", "uf", "responsavel",
                      "telefone", "email_contato", "observacoes")


def instituicao_dict(i: Instituicao) -> dict[str, Any]:
    return {**_base(i), **{c: getattr(i, c) for c in CAMPOS_INSTITUICAO}}


def aluno_dict(a: Aluno) -> dict[str, Any]:
    return {
        **_base(a),
        "instituicao_id": a.instituicao_id,
        "nome": a.nome,
        "sexo": a.sexo,
        "data_nascimento": _iso(a.data_nascimento),
        "serie": a.serie,
        "turma": a.turma,
        "turno": a.turno,
        "matricula": a.matricula,
        "possui_deficiencia": a.possui_deficiencia,
        "deficiencia_descricao": a.deficiencia_descricao,
        "praticas_esportivas": a.praticas_esportivas or [],
        "observacoes": a.observacoes,
        "ativo": a.ativo,
    }


def avaliacao_dict(av: Avaliacao) -> dict[str, Any]:
    return {
        **_base(av),
        "aluno_id": av.aluno_id,
        "avaliador_id": av.avaliador_id,
        "data_avaliacao": _iso(av.data_avaliacao),
        "horario": av.horario,
        "temperatura_c": av.temperatura_c,
        "local": av.local,
        "observacoes": av.observacoes,
        "serie_na_avaliacao": av.serie_na_avaliacao,
        "turma_na_avaliacao": av.turma_na_avaliacao,
        "tabela_referencia": av.tabela_referencia,
        "itens_selecionados": av.itens_selecionados,
        "idade_na_avaliacao": av.idade_na_avaliacao,
        "status": av.status,
        # Só o que foi medido; IMC e RCE (origem "calculado") são derivados e vêm em "processado".
        "resultados": {r.item: r.valor for r in av.resultados
                       if r.origem != "calculado" and not r.nao_realizado and r.valor is not None},
        "nao_realizados": {r.item: r.motivo for r in av.resultados if r.origem != "calculado" and r.nao_realizado},
    }


def resultado_dict(r: Resultado) -> dict[str, Any]:
    return {
        "item": r.item, "valor": r.valor, "unidade": r.unidade, "origem": r.origem,
        "nao_realizado": r.nao_realizado, "motivo": r.motivo,
        "zona_saude": r.zona_saude, "categoria_desempenho": r.categoria_desempenho, "faixa": r.faixa,
        "tabela_referencia": r.tabela_referencia,
        "registrado_em": _iso(r.registrado_em), "atualizado_em": _iso(r.atualizado_em),
    }


SERIALIZADORES = {"instituicao": instituicao_dict, "aluno": aluno_dict, "avaliacao": avaliacao_dict}


def protocolo_de(refs: ConjuntoReferencias, av: Avaliacao) -> Referencia:
    """Protocolo gravado na avaliação (as anteriores à 0005 têm o PROESP-Br)."""
    return refs.protocolo(av.tabela_referencia)


def processar(refs: ConjuntoReferencias, av: Avaliacao) -> dict[str, Any]:
    dados = avaliacao_dict(av)
    return cl.processar_avaliacao(
        protocolo_de(refs, av),
        sexo=av.aluno.sexo,
        data_nascimento=av.aluno.data_nascimento,
        data_avaliacao=av.data_avaliacao,
        valores=dados["resultados"],
        nao_realizados=dados["nao_realizados"],
        itens_selecionados=av.itens_selecionados,
    )


def _status_classificacao(saida: dict[str, Any], chave: str) -> str | None:
    status = (saida.get(chave) or {}).get("status")
    return None if status in (None, cl.NAO_APLICAVEL) else status


def atualizar_derivados(refs: ConjuntoReferencias, av: Avaliacao) -> None:
    """Grava o que o servidor deriva dos valores medidos, com a tabela vigente agora:

    idade na data e status da avaliação; IMC e RCE como resultados ``calculado``; e, em cada
    resultado, unidade e classificação (zona de saúde / categoria de desempenho) do momento.
    Chamada a cada gravação da avaliação e quando sexo/nascimento do aluno mudam.
    """
    ref = protocolo_de(refs, av)
    proc = processar(refs, av)
    av.idade_na_avaliacao = proc["idade"]
    av.status = "concluida" if proc["resumo"]["completa"] else "em_andamento"
    momento = agora()
    linhas = {r.item: r for r in av.resultados}
    for linha in [r for r in av.resultados if r.origem == "calculado" and r.item not in proc["itens"]]:
        av.resultados.remove(linha)  # índice que deixou de fazer parte da avaliação
    for item, saida in proc["itens"].items():
        meta = ref.itens[item]
        linha = linhas.get(item)
        if meta["tipo"] == "indice":
            if saida["valor"] is None:
                if linha is not None:
                    av.resultados.remove(linha)
                continue
            if linha is None:
                linha = Resultado(item=item, origem="calculado", nao_realizado=False, valor=saida["valor"],
                                  registrado_em=momento, atualizado_em=momento)
                av.resultados.append(linha)
            elif linha.valor != saida["valor"]:
                linha.valor, linha.atualizado_em = saida["valor"], momento
        elif linha is None:
            continue
        linha.unidade = meta.get("unidade") or None
        linha.zona_saude = _status_classificacao(saida, "saude")
        linha.categoria_desempenho = _status_classificacao(saida, "desempenho")
        linha.faixa = _status_classificacao(saida, "faixa")
        classificado = linha.zona_saude or linha.categoria_desempenho or linha.faixa
        linha.tabela_referencia = proc["tabela"] if classificado else None


def recalcular_derivados(db: Session, refs: ConjuntoReferencias, somente_pendentes: bool = True) -> int:
    """Preenche os campos derivados de avaliações gravadas antes deles existirem (migração 0002)
    ou, com ``somente_pendentes=False``, de todas. Não altera versão nem valores medidos."""
    consulta = select(Avaliacao)
    if somente_pendentes:
        consulta = consulta.where(Avaliacao.status.is_(None))
    total = 0
    for av in db.scalars(consulta):
        atualizar_derivados(refs, av)
        total += 1
    db.commit()
    return total


def _checar_versao(registro: Any, versao_base: int | None, forcar: bool, entidade: str) -> None:
    if registro is None or forcar:
        return
    serial = SERIALIZADORES[entidade](registro)
    if registro.excluido_em is not None:
        raise Conflito("Este registro foi excluído por outro usuário.", serial)
    if versao_base is None:
        raise Conflito("Já existe um registro com este identificador.", serial)
    if versao_base != registro.versao:
        raise Conflito(
            f"O registro foi alterado em outro dispositivo (versão {registro.versao}; sua edição partiu da versão {versao_base}).",
            serial,
        )


def _carimbar(db: Session, registro: Any, usuario: Usuario, novo: bool) -> None:
    registro.seq = proximo_seq(db)
    registro.atualizado_em = agora()
    registro.atualizado_por = usuario.id
    if novo:
        registro.versao = 1
        registro.criado_por = usuario.id
    else:
        registro.versao = (registro.versao or 0) + 1


def _alterados(antes: dict[str, Any], depois: dict[str, Any]) -> list[str]:
    ignorar = {"versao", "seq", "atualizado_em", "criado_em"}
    return sorted(k for k in depois if k not in ignorar and antes.get(k) != depois.get(k))


# ------------------------------------------------------------------ instituições
def salvar_instituicao(
    db: Session, usuario: Usuario, registro_id: str, dados: dict[str, Any], versao_base: int | None, forcar: bool = False
) -> Instituicao:
    try:
        entrada = InstituicaoIn.model_validate(sem_campos_do_servidor(dados))
    except ValidationError as exc:
        raise ErroValidacao(mensagem_validacao(exc)) from exc
    inst = db.get(Instituicao, registro_id)
    if inst is not None:
        acesso.checar_instituicao(db, usuario, inst.id)
    _checar_versao(inst, versao_base, forcar, "instituicao")
    if entrada.codigo and db.scalar(
        select(Instituicao.id).where(Instituicao.codigo == entrada.codigo, Instituicao.excluido_em.is_(None),
                                     Instituicao.id != registro_id).limit(1)
    ):
        raise ErroValidacao("codigo: já existe outra instituição com este código.")
    novo = inst is None
    antes = instituicao_dict(inst) if inst else {}
    if novo:
        inst = Instituicao(id=registro_id)
        db.add(inst)
    for campo, valor in entrada.model_dump().items():
        setattr(inst, campo, valor)
    inst.excluido_em = None
    _carimbar(db, inst, usuario, novo)
    db.flush()
    if novo and not acesso.eh_admin(usuario):
        db.add(UsuarioInstituicao(usuario_id=usuario.id, instituicao_id=inst.id))
    auditoria.registrar(
        db, usuario.id, "criar" if novo else "editar", "instituicao", inst.id,
        None if novo else {"campos": _alterados(antes, instituicao_dict(inst))},
    )
    return inst


def excluir_instituicao(db: Session, usuario: Usuario, registro_id: str) -> Instituicao | None:
    if not acesso.eh_admin(usuario):
        raise AcessoNegado("Somente administradores podem excluir instituições.")
    inst = db.get(Instituicao, registro_id)
    if inst is None or inst.excluido_em:
        return inst
    ativos = db.scalar(select(Aluno.id).where(Aluno.instituicao_id == inst.id, Aluno.excluido_em.is_(None)).limit(1))
    if ativos:
        raise ErroValidacao("A instituição possui alunos cadastrados. Transfira ou exclua os alunos antes.")
    inst.excluido_em = agora()
    _carimbar(db, inst, usuario, novo=False)
    auditoria.registrar(db, usuario.id, "excluir", "instituicao", inst.id)
    return inst


# ------------------------------------------------------------------ alunos
def matricula_em_uso(db: Session, instituicao_id: str, matricula: str, exceto_id: str) -> bool:
    """Verificação amigável; o índice único parcial do banco é a garantia final."""
    return db.scalar(
        select(Aluno.id).where(Aluno.instituicao_id == instituicao_id, Aluno.matricula == matricula,
                               Aluno.excluido_em.is_(None), Aluno.id != exceto_id).limit(1)
    ) is not None


def salvar_aluno(
    db: Session, usuario: Usuario, registro_id: str, dados: dict[str, Any], versao_base: int | None,
    forcar: bool = False, refs: ConjuntoReferencias | None = None,
) -> Aluno:
    try:
        entrada = AlunoIn.model_validate(sem_campos_do_servidor(dados))
    except ValidationError as exc:
        raise ErroValidacao(mensagem_validacao(exc)) from exc
    aluno = db.get(Aluno, registro_id)
    if aluno is not None:
        acesso.checar_instituicao(db, usuario, aluno.instituicao_id)
    inst = db.get(Instituicao, entrada.instituicao_id)
    if inst is None or inst.excluido_em:
        raise ErroValidacao("instituicao_id: instituição não encontrada.")
    acesso.checar_instituicao(db, usuario, inst.id)
    _checar_versao(aluno, versao_base, forcar, "aluno")

    novo = aluno is None
    antes = aluno_dict(aluno) if aluno else {}
    if not novo and entrada.data_nascimento != aluno.data_nascimento:
        primeira = db.scalar(
            select(Avaliacao.data_avaliacao)
            .where(Avaliacao.aluno_id == aluno.id, Avaliacao.excluido_em.is_(None))
            .order_by(Avaliacao.data_avaliacao)
            .limit(1)
        )
        if primeira and primeira < entrada.data_nascimento:
            raise ErroValidacao("data_nascimento: existe avaliação anterior a esta data de nascimento.")
    if entrada.matricula and matricula_em_uso(db, entrada.instituicao_id, entrada.matricula, registro_id):
        raise ErroValidacao("matricula: já existe outro aluno com esta matrícula nesta instituição.")
    muda_classificacao = not novo and (entrada.sexo != aluno.sexo or entrada.data_nascimento != aluno.data_nascimento)
    if novo:
        aluno = Aluno(id=registro_id)
        db.add(aluno)
    valores = entrada.model_dump()
    for campo, valor in valores.items():
        setattr(aluno, campo, valor)
    aluno.excluido_em = None
    _carimbar(db, aluno, usuario, novo)
    db.flush()
    if muda_classificacao and refs is not None:
        # Idade e classificações gravadas dependem do sexo e do nascimento. A versão das avaliações
        # não muda (os valores medidos são os mesmos); o novo seq leva os derivados aos aparelhos.
        for av in db.scalars(select(Avaliacao).where(Avaliacao.aluno_id == aluno.id)):
            atualizar_derivados(refs, av)
            av.seq = proximo_seq(db)
    auditoria.registrar(
        db, usuario.id, "criar" if novo else "editar", "aluno", aluno.id,
        None if novo else {"campos": _alterados(antes, aluno_dict(aluno))},
    )
    return aluno


def excluir_aluno(db: Session, usuario: Usuario, registro_id: str) -> Aluno | None:
    aluno = db.get(Aluno, registro_id)
    if aluno is None or aluno.excluido_em:
        return aluno
    acesso.checar_instituicao(db, usuario, aluno.instituicao_id)
    momento = agora()
    for av in db.scalars(select(Avaliacao).where(Avaliacao.aluno_id == aluno.id, Avaliacao.excluido_em.is_(None))):
        av.excluido_em = momento
        _carimbar(db, av, usuario, novo=False)
    aluno.excluido_em = momento
    _carimbar(db, aluno, usuario, novo=False)
    auditoria.registrar(db, usuario.id, "excluir", "aluno", aluno.id)
    return aluno


def eliminar_aluno_definitivamente(db: Session, usuario: Usuario, registro_id: str) -> None:
    """Atende pedido de eliminação de dados (LGPD art. 18, VI). Irreversível; somente administrador."""
    if not acesso.eh_admin(usuario):
        raise AcessoNegado("Somente administradores podem eliminar dados definitivamente.")
    aluno = db.get(Aluno, registro_id)
    if aluno is None:
        raise NaoEncontrado("Aluno não encontrado.")
    avaliacoes = list(db.scalars(select(Avaliacao).where(Avaliacao.aluno_id == aluno.id)))
    for av in avaliacoes:
        db.add(Eliminacao(entidade="avaliacao", registro_id=av.id, seq=proximo_seq(db)))
        db.delete(av)
    db.add(Eliminacao(entidade="aluno", registro_id=aluno.id, seq=proximo_seq(db)))
    # A conta do aluno (e-mail, nome do responsável) também é dado pessoal: sai junto.
    contas = list(db.scalars(select(Usuario).where(Usuario.aluno_id == aluno.id)))
    for conta in contas:
        db.delete(conta)
    db.flush()
    db.delete(aluno)
    auditoria.registrar(db, usuario.id, "eliminar_definitivo", "aluno", registro_id,
                        {"avaliacoes": len(avaliacoes), "contas_aluno": len(contas)})


# ------------------------------------------------------------------ avaliações
def salvar_avaliacao(
    db: Session,
    usuario: Usuario,
    refs: ConjuntoReferencias,
    registro_id: str,
    dados: dict[str, Any],
    versao_base: int | None,
    forcar: bool = False,
) -> Avaliacao:
    try:
        entrada = AvaliacaoIn.model_validate(sem_campos_do_servidor(dados))
    except ValidationError as exc:
        raise ErroValidacao(mensagem_validacao(exc)) from exc
    av = db.get(Avaliacao, registro_id)
    if av is not None:
        acesso.checar_instituicao(db, usuario, av.aluno.instituicao_id)
        if entrada.aluno_id != av.aluno_id:
            raise ErroValidacao("aluno_id: não é possível transferir uma avaliação para outro aluno.")
    aluno = db.get(Aluno, entrada.aluno_id)
    if aluno is None or aluno.excluido_em:
        raise ErroValidacao("aluno_id: aluno não encontrado.")
    acesso.checar_instituicao(db, usuario, aluno.instituicao_id)
    _checar_versao(av, versao_base, forcar, "avaliacao")
    if entrada.data_avaliacao < aluno.data_nascimento:
        raise ErroValidacao("data_avaliacao: anterior à data de nascimento do aluno.")

    # Protocolo: definido ao criar (escolhido ou sugerido pela idade) e nunca trocado depois, para que
    # os resultados já registrados não passem a ser lidos com outros critérios.
    if av is not None:
        ref = protocolo_de(refs, av)
        if entrada.protocolo and entrada.protocolo != av.tabela_referencia:
            raise ErroValidacao("protocolo: o protocolo de uma avaliação não pode ser trocado depois de criada.")
    elif entrada.protocolo:
        if not refs.existe(entrada.protocolo):
            raise ErroValidacao(f"protocolo: protocolo desconhecido '{entrada.protocolo}'.")
        ref = refs.protocolo(entrada.protocolo)
    else:
        ref = refs.sugerido(idade_em(aluno.data_nascimento, entrada.data_avaliacao))

    erros, valores = [], {}
    selecao = entrada.itens_selecionados
    for item in selecao or []:
        meta = ref.itens.get(item)
        if meta is None or meta["tipo"] == "indice":
            erros.append(f"Item inválido na seleção (fora do protocolo ou calculado): '{item}'.")
    if erros:
        raise ErroValidacao(" ".join(erros))
    da_avaliacao = cl.itens_da_avaliacao(ref, selecao)
    # Valida cada valor com o catálogo (itens do protocolo, faixas plausíveis, precisão de registro).
    for item, valor in entrada.resultados.items():
        if valor is None:
            continue
        try:
            valores[item] = cl.validar_valor(ref, item, valor)
        except ValueError as exc:
            erros.append(str(exc))
            continue
        if item not in da_avaliacao:
            erros.append(f"{ref.itens[item]['nome']}: o item não foi selecionado para esta avaliação.")
    for item in entrada.nao_realizados:
        meta = da_avaliacao.get(item)
        if meta is None or meta["tipo"] == "indice":
            erros.append(f"Item inválido em 'não realizados': '{item}'.")
    if erros:
        raise ErroValidacao(" ".join(erros))

    novo = av is None
    antes = avaliacao_dict(av) if av else {}
    if novo:
        av = Avaliacao(
            id=registro_id,
            avaliador_id=usuario.id,
            tabela_referencia=ref.tabela_id,
            serie_na_avaliacao=aluno.serie,
            turma_na_avaliacao=aluno.turma,
        )
        db.add(av)
    av.aluno_id = aluno.id
    av.aluno = aluno
    av.data_avaliacao = entrada.data_avaliacao
    av.horario = entrada.horario
    av.temperatura_c = entrada.temperatura_c
    av.local = entrada.local
    av.observacoes = entrada.observacoes
    av.itens_selecionados = selecao
    av.excluido_em = None

    existentes = {r.item: r for r in av.resultados if r.origem != "calculado"}
    desejados: dict[str, tuple[float | None, bool, str | None]] = {i: (v, False, None) for i, v in valores.items()}
    desejados.update({i: (None, True, m) for i, m in entrada.nao_realizados.items()})
    for item, res in list(existentes.items()):
        if item not in desejados:
            av.resultados.remove(res)
    momento = agora()
    for item, (valor, nao_realizado, motivo) in desejados.items():
        res = existentes.get(item)
        if res is None:
            av.resultados.append(Resultado(item=item, origem="informado", valor=valor, nao_realizado=nao_realizado,
                                           motivo=motivo, registrado_em=momento, atualizado_em=momento))
        elif (res.valor, res.nao_realizado, res.motivo) != (valor, nao_realizado, motivo):
            res.valor, res.nao_realizado, res.motivo, res.atualizado_em = valor, nao_realizado, motivo, momento
    atualizar_derivados(refs, av)

    _carimbar(db, av, usuario, novo)
    db.flush()
    auditoria.registrar(
        db, usuario.id, "criar" if novo else "editar", "avaliacao", av.id,
        None if novo else {"campos": _alterados(antes, avaliacao_dict(av))},
    )
    return av


def excluir_avaliacao(db: Session, usuario: Usuario, registro_id: str) -> Avaliacao | None:
    av = db.get(Avaliacao, registro_id)
    if av is None or av.excluido_em:
        return av
    acesso.checar_instituicao(db, usuario, av.aluno.instituicao_id)
    av.excluido_em = agora()
    _carimbar(db, av, usuario, novo=False)
    auditoria.registrar(db, usuario.id, "excluir", "avaliacao", av.id)
    return av
