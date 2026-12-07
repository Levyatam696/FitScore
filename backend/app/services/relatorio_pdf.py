"""Relatório individual por avaliação em PDF (RF28–RF34)."""
from __future__ import annotations

import io
from datetime import date, datetime, UTC
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from ..domain.referencia import Referencia

PRIMARIA = colors.HexColor("#0F5257")
TEXTO = colors.HexColor("#1F2933")
SUAVE = colors.HexColor("#52606D")
LINHA = colors.HexColor("#D9E2EC")
FUNDO = colors.HexColor("#F3F7F8")

CORES_SAUDE = {"saudavel": ("#DDF4E4", "#14532D"), "risco": ("#FDE2E1", "#7F1D1D")}
CORES_DESEMPENHO = {
    "fraco": ("#FDE2E1", "#7F1D1D"),
    "razoavel": ("#FEF0C7", "#7A4A00"),
    "bom": ("#E3F4D7", "#2F5D12"),
    "muito_bom": ("#D3F0EA", "#0B5345"),
    "excelencia": ("#DCE7FB", "#1E3A8A"),
}
ROTULO_DESEMPENHO = {"fraco": "Fraco", "razoavel": "Razoável", "bom": "Bom", "muito_bom": "Muito bom", "excelencia": "Excelência"}
ROTULO_SAUDE = {"saudavel": "Zona saudável", "risco": "Zona de risco"}
CORES_NIVEL = {
    "adequado": ("#DDF4E4", "#14532D"),
    "atencao": ("#FEF0C7", "#7A4A00"),
    "alerta": ("#FDE2E1", "#7F1D1D"),
    "neutro": ("#E4E7EB", "#1F2933"),
}
ROTULO_STATUS = {
    "pendente": "Não registrado",
    "nao_realizado": "Não realizado",
    "indisponivel": "Indisponível",
    "sem_referencia": "Sem referência para a idade",
}


def _num(v: float | None, casas: int) -> str:
    if v is None:
        return "—"
    return f"{v:.{casas}f}".replace(".", ",")


def _data(v: str | date | None) -> str:
    if not v:
        return "—"
    d = date.fromisoformat(v) if isinstance(v, str) else v
    return d.strftime("%d/%m/%Y")


def gerar_pdf(
    ref: Referencia,
    *,
    aluno: dict[str, Any],
    instituicao: dict[str, Any] | None,
    avaliacao: dict[str, Any],
    processado: dict[str, Any],
    anterior: dict[str, Any] | None,
    anterior_processado: dict[str, Any] | None,
    avaliador_nome: str | None,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=26 * mm, bottomMargin=18 * mm,
        title=f"Relatório de avaliação física — {aluno['nome']}", author="FitScore",
        subject=f"Avaliação física ({ref.tabela['titulo']})",
    )
    base = getSampleStyleSheet()
    st = {
        "h1": ParagraphStyle("h1", parent=base["Heading1"], fontName="Helvetica-Bold", fontSize=15, textColor=TEXTO, spaceAfter=2),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=11.5, textColor=PRIMARIA,
                             spaceBefore=10, spaceAfter=5),
        "p": ParagraphStyle("p", parent=base["BodyText"], fontName="Helvetica", fontSize=9, leading=12, textColor=TEXTO),
        "small": ParagraphStyle("small", parent=base["BodyText"], fontName="Helvetica", fontSize=7.5, leading=9.5, textColor=SUAVE),
        "cell": ParagraphStyle("cell", fontName="Helvetica", fontSize=8.5, leading=10.5, textColor=TEXTO, alignment=TA_LEFT),
        "cellb": ParagraphStyle("cellb", fontName="Helvetica-Bold", fontSize=8.5, leading=10.5, textColor=TEXTO),
    }
    itens = processado["itens"]
    itens_meta = {c: ref.itens[c] for c in itens}
    itens_ant = (anterior_processado or {}).get("itens", {})
    story: list[Any] = []

    story.append(Paragraph("Relatório individual de avaliação física", st["h1"]))
    story.append(Paragraph(
        f"Avaliação de {_data(avaliacao['data_avaliacao'])} · Protocolo: {escape(ref.tabela['titulo'])} — {escape(ref.tabela['versao'])}",
        st["small"],
    ))
    story.append(Spacer(1, 6))

    # ---- identificação
    deficiencia = "Não informada"
    if aluno.get("possui_deficiencia"):
        deficiencia = "Sim" + (f" — {aluno['deficiencia_descricao']}" if aluno.get("deficiencia_descricao") else "")
    elif aluno.get("possui_deficiencia") is False:
        deficiencia = "Não"
    praticas = aluno.get("praticas_esportivas") or []
    praticas_txt = "; ".join(
        p["modalidade"]
        + (f", {p['frequencia_semanal']}x/semana" if p.get("frequencia_semanal") else "")
        + (f", {p['duracao_minutos']} min/sessão" if p.get("duracao_minutos") else "")
        + (f", {p['tempo_pratica_meses']} meses de prática" if p.get("tempo_pratica_meses") is not None else "")
        for p in praticas
    ) or "Nenhuma informada"
    contexto = [
        f"Horário: {avaliacao.get('horario') or '—'}",
        "Temperatura: " + (f"{_num(avaliacao['temperatura_c'], 1)} °C" if avaliacao.get("temperatura_c") is not None else "—"),
    ]
    if avaliacao.get("local"):
        contexto.append(f"Local: {avaliacao['local']}")
    dados = [
        ("Nome", aluno["nome"]),
        ("Sexo", "Masculino" if aluno["sexo"] == "M" else "Feminino"),
        ("Nascimento", f"{_data(aluno['data_nascimento'])} · {processado['idade']} anos na data da avaliação"),
        ("Instituição / organização", instituicao["nome"] if instituicao else "—"),
        ("Série / grupo", " / ".join(x for x in (avaliacao.get("serie_na_avaliacao"), avaliacao.get("turma_na_avaliacao")) if x) or "—"),
        ("Deficiência", deficiencia),
        ("Prática esportiva", praticas_txt),
        ("Contexto", " · ".join(contexto)),
        ("Avaliador(a)", avaliador_nome or "—"),
    ]
    t = Table(
        [[Paragraph(f"<b>{escape(k)}</b>", st["cell"]), Paragraph(escape(str(v)), st["cell"])] for k, v in dados],
        colWidths=[34 * mm, None],
    )
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), FUNDO),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINHA),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    story.append(t)
    if ref.classifica and not processado["faixa_etaria_coberta"]:
        story.append(Spacer(1, 4))
        story.append(Paragraph(
            f"<b>Atenção:</b> o protocolo {escape(ref.tabela['titulo'])} cobre {ref.idade_min} a {ref.idade_max} anos. "
            "Os resultados foram registrados, mas não podem ser classificados para esta idade.", st["p"],
        ))

    def chip(texto: str, fundo: str, cor: str) -> Paragraph:
        return Paragraph(f'<font color="{cor}"><b>{escape(texto)}</b></font>', ParagraphStyle(
            "chip", parent=st["cell"], backColor=colors.HexColor(fundo), borderPadding=(1.5, 3, 1.5, 3)))

    def classif_saude(s: dict[str, Any] | None) -> Any:
        if not s or s["status"] == "nao_aplicavel":
            return Paragraph("—", st["cell"])
        if s["status"] in CORES_SAUDE:
            return chip(ROTULO_SAUDE[s["status"]], *CORES_SAUDE[s["status"]])
        return Paragraph(ROTULO_STATUS.get(s["status"], s["status"]), st["cell"])

    def classif_desemp(s: dict[str, Any] | None) -> Any:
        if not s or s["status"] == "nao_aplicavel":
            return Paragraph("—", st["cell"])
        if s["status"] in CORES_DESEMPENHO:
            return chip(ROTULO_DESEMPENHO[s["status"]], *CORES_DESEMPENHO[s["status"]])
        return Paragraph(ROTULO_STATUS.get(s["status"], s["status"]), st["cell"])

    def valor_txt(codigo: str) -> str:
        it, meta = itens[codigo], itens_meta[codigo]
        if it["valor"] is None:
            motivo = f" ({it['motivo']})" if it.get("motivo") else ""
            return ROTULO_STATUS.get(it["status"], it["status"]) + motivo
        un = f" {meta['unidade']}" if meta["unidade"] else ""
        return _num(it["valor"], meta["casas_decimais"]) + un

    def anterior_txt(codigo: str) -> str:
        if not anterior:
            return ""
        ant = itens_ant.get(codigo, {})
        if ant.get("valor") is None:
            return "—"
        meta = itens_meta[codigo]
        txt = _num(ant["valor"], meta["casas_decimais"])
        if itens[codigo]["valor"] is not None:
            dif = itens[codigo]["valor"] - ant["valor"]
            sinal = "+" if dif > 0 else ""
            txt += f" ({sinal}{_num(dif, meta['casas_decimais'])})"
        return txt

    def classif_faixa(s: dict[str, Any] | None) -> Any:
        if not s or s["status"] == "nao_aplicavel":
            return Paragraph("—", st["cell"])
        if "nivel" in s:
            return chip(s["rotulo"], *CORES_NIVEL.get(s["nivel"], CORES_NIVEL["neutro"]))
        return Paragraph(ROTULO_STATUS.get(s["status"], s["status"]), st["cell"])

    def tabela(titulo: str, codigos: list[str], colunas: list[str], linha_fn) -> None:
        if not codigos:
            return
        cab = [Paragraph(f"<b>{c}</b>", st["cell"]) for c in colunas]
        linhas = [cab] + [linha_fn(c) for c in codigos]
        largura = doc.width
        if anterior:
            widths = [largura * 0.34, largura * 0.17, largura * 0.17, largura * 0.32]
        else:
            widths = [largura * 0.40, largura * 0.22, largura * 0.38]
        tb = Table(linhas, colWidths=widths, repeatRows=1)
        tb.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), FUNDO),
            ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINHA),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(KeepTogether([Paragraph(titulo, st["h2"]), tb]))

    col_ant = ["Anterior (variação)"] if anterior else []

    crit_saude = {c: v for c, v in ref.tabela["saude"]["criterios"].items() if c in itens}
    crit_desemp = {c: v for c, v in ref.tabela["desempenho"]["criterios"].items() if c in itens}
    crit_faixas = {c: v for c, v in ref.tabela["faixas"].items() if c in itens}
    medidas = [c for c, m in itens_meta.items() if m["tipo"] == "medida" and c not in crit_faixas]
    tabela("Medidas corporais", medidas, ["Medida", "Resultado", *col_ant, "Observação"], lambda c: [
        Paragraph(escape(itens_meta[c]["nome"]), st["cell"]), Paragraph(escape(valor_txt(c)), st["cell"]),
        *([Paragraph(escape(anterior_txt(c)), st["cell"])] if anterior else []),
        Paragraph("", st["cell"]),
    ])

    criterios_saude = list(crit_saude)
    def linha_saude(c: str) -> list[Any]:
        crit = ref.tabela["saude"]["criterios"][c]
        s = itens[c].get("saude")
        corte = ""
        if s and "corte" in s:
            sinal = "risco acima de" if s["risco_quando"] == "acima" else "risco abaixo de"
            corte = f"<br/><font size=7 color='#52606D'>{sinal} {_num(s['corte'], itens_meta[c]['casas_decimais'])}</font>"
        return [
            Paragraph(f"{escape(crit['nome'])}<br/><font size=7 color='#52606D'>{escape(itens_meta[c]['nome'])}</font>", st["cell"]),
            Paragraph(escape(valor_txt(c)) + corte, st["cell"]),
            *([Paragraph(escape(anterior_txt(c)), st["cell"])] if anterior else []),
            classif_saude(s),
        ]
    tabela("Aptidão física relacionada à saúde", criterios_saude, ["Critério", "Resultado", *col_ant, "Classificação"], linha_saude)

    criterios_desemp = list(crit_desemp)
    tabela("Aptidão física relacionada ao desempenho motor", criterios_desemp,
           ["Teste", "Resultado", *col_ant, "Classificação"], lambda c: [
        Paragraph(f"{escape(itens_meta[c]['nome'])}<br/><font size=7 color='#52606D'>{escape(itens_meta[c].get('capacidade', ''))}"
                  f"{' · menor é melhor' if itens_meta[c].get('sentido') == 'menor_melhor' else ''}</font>", st["cell"]),
        Paragraph(escape(valor_txt(c)), st["cell"]),
        *([Paragraph(escape(anterior_txt(c)), st["cell"])] if anterior else []),
        classif_desemp(itens[c].get("desempenho")),
    ])

    tabela("Índices e medidas classificados por faixas", list(crit_faixas),
           ["Índice / medida", "Resultado", *col_ant, "Classificação"], lambda c: [
        Paragraph(f"{escape(itens_meta[c]['nome'])}<br/><font size=7 color='#52606D'>{escape(crit_faixas[c]['fonte'])}</font>",
                  st["cell"]),
        Paragraph(escape(valor_txt(c)), st["cell"]),
        *([Paragraph(escape(anterior_txt(c)), st["cell"])] if anterior else []),
        classif_faixa(itens[c].get("faixa")),
    ])

    sem_classificacao = [c for c, m in itens_meta.items()
                         if m["tipo"] != "medida" and c not in crit_saude and c not in crit_desemp and c not in crit_faixas]
    tabela("Índices e testes sem classificação", sem_classificacao, ["Item", "Resultado", *col_ant, "Observação"], lambda c: [
        Paragraph(f"{escape(itens_meta[c]['nome'])}<br/><font size=7 color='#52606D'>{escape(itens_meta[c].get('capacidade', ''))}"
                  f"{' · menor é melhor' if itens_meta[c].get('sentido') == 'menor_melhor' else ''}</font>", st["cell"]),
        Paragraph(escape(valor_txt(c)), st["cell"]),
        *([Paragraph(escape(anterior_txt(c)), st["cell"])] if anterior else []),
        Paragraph("Sem tabela de referência neste protocolo", st["cell"]),
    ])

    resumo = processado["resumo"]
    story.append(Spacer(1, 8))
    story.append(Paragraph(
        f"<b>Resumo:</b> {resumo['registrados']} de {resumo['total_itens']} itens registrados"
        + (f", {resumo['nao_realizados']} não realizados" if resumo["nao_realizados"] else "")
        + (f", {resumo['pendentes']} pendentes (avaliação incompleta)" if resumo["pendentes"] else "")
        + (f". Critérios de saúde: {resumo['saude_saudavel']} em zona saudável e {resumo['saude_risco']} em zona de risco."
           if crit_saude else "."),
        st["p"],
    ))
    if anterior:
        story.append(Paragraph(f"Comparação com a avaliação de {_data(anterior['data_avaliacao'])}.", st["small"]))
    if avaliacao.get("observacoes"):
        story.append(Paragraph(f"<b>Observações:</b> {escape(avaliacao['observacoes'])}", st["p"]))
    story.append(Spacer(1, 8))
    if crit_saude or crit_desemp:
        story.append(Paragraph(
            "<b>Como interpretar.</b> Estar na zona de risco não significa que a criança ou adolescente esteja doente: "
            "indica um nível de aptidão associado a maior chance de desenvolver o fator de risco correspondente "
            "(Manual PROESP-Br 2021, p. 17). As categorias de desempenho correspondem a percentis da população "
            "infantojuvenil brasileira: Fraco (&lt; P40), Razoável (P40–59), Bom (P60–79), Muito bom (P80–98) e "
            "Excelência (&gt; P98).", st["small"],
        ))
    for nota in ref.tabela.get("notas", []):
        story.append(Paragraph(escape(nota), st["small"]))
    if not ref.classifica:
        story.append(Paragraph("Protocolo sem classificação: os resultados servem para acompanhar a evolução da pessoa "
                               "entre avaliações.", st["small"]))
    story.append(Spacer(1, 3))
    story.append(Paragraph(f"<b>Fonte:</b> {escape(ref.tabela['fonte']['citacao'])}", st["small"]))

    gerado = datetime.now(UTC).astimezone().strftime("%d/%m/%Y %H:%M")

    def moldura(canvas, document) -> None:
        canvas.saveState()
        w, h = A4
        canvas.setFillColor(PRIMARIA)
        canvas.rect(0, h - 16 * mm, w, 16 * mm, stroke=0, fill=1)
        canvas.setFillColor(colors.white)
        canvas.setFont("Helvetica-Bold", 13)
        canvas.drawString(16 * mm, h - 10.5 * mm, "FitScore")
        canvas.setFont("Helvetica", 8.5)
        canvas.drawRightString(w - 16 * mm, h - 10.5 * mm, "Avaliação física")
        canvas.setFillColor(SUAVE)
        canvas.setFont("Helvetica", 7)
        canvas.drawString(16 * mm, 10 * mm, f"Documento com dados pessoais — uso restrito. Gerado em {gerado}.")
        canvas.drawRightString(w - 16 * mm, 10 * mm, f"Página {document.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=moldura, onLaterPages=moldura)
    return buf.getvalue()
