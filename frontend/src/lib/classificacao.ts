/**
 * Classificação de saúde, desempenho e faixas (espelho de backend/app/domain/classificacao.py).
 * Roda no navegador para dar resultado em tempo real e funcionar sem internet.
 * ``ref`` é sempre o protocolo da avaliação (ver referencia.ts).
 */
import { arredondar, calcularImc, calcularRce, calcularRcq, idadeEm } from './calculos'
import { classifica } from './referencia'
import type {
  AvaliacaoProcessada,
  CategoriaDesempenho,
  ItemProcessado,
  Referencia,
  ItemCatalogo,
  ResultadoDesempenho,
  ResultadoFaixa,
  ResultadoSaude,
  Sexo,
} from './tipos'

export const CORTES_MAIOR_MELHOR: CategoriaDesempenho[] = ['razoavel', 'bom', 'muito_bom', 'excelencia']
export const CORTES_MENOR_MELHOR: CategoriaDesempenho[] = ['excelencia', 'muito_bom', 'bom', 'razoavel']

export class ValorInvalido extends Error {}

export function validarValor(ref: Referencia, item: string, valor: number): number {
  const meta = ref.catalogo.itens[item]
  if (!meta) throw new ValorInvalido(`Item desconhecido ou fora do protocolo desta avaliação (${ref.tabela.titulo}): '${item}'.`)
  if (meta.tipo === 'indice') throw new ValorInvalido(`'${meta.nome}' é calculado automaticamente.`)
  if (typeof valor !== 'number' || !Number.isFinite(valor)) throw new ValorInvalido(`${meta.nome}: informe um número.`)
  const lim = meta.validacao!
  if (valor < lim.min || valor > lim.max) {
    throw new ValorInvalido(`Fora do intervalo aceito (${lim.min}–${lim.max} ${meta.unidade}). Confira a digitação.`)
  }
  // Repetições são contagens: 20,5 abdominais não existe e não deve ser arredondado em silêncio.
  if (meta.unidade === 'rep' && !Number.isInteger(valor)) {
    throw new ValorInvalido(`${meta.nome}: informe um número inteiro de repetições.`)
  }
  return arredondar(valor, meta.casas_decimais)
}

function cobre(ref: Referencia, idade: number) {
  return idade >= ref.tabela.faixa_etaria.min && idade <= ref.tabela.faixa_etaria.max
}

export function classificarSaude(ref: Referencia, item: string, sexo: Sexo, idade: number, valor: number): ResultadoSaude {
  const crit = ref.tabela.saude.criterios[item]
  if (!crit) return { status: 'nao_aplicavel' }
  if (!cobre(ref, idade)) {
    return { status: 'sem_referencia', motivo: `Tabela cobre ${ref.tabela.faixa_etaria.min} a ${ref.tabela.faixa_etaria.max} anos.` }
  }
  const corte = Number(crit.cortes[sexo][String(idade)])
  const v = arredondar(valor, ref.catalogo.itens[item].casas_decimais)
  let status: ResultadoSaude['status']
  if (v === corte) status = ref.tabela.saude.regra_igualdade
  else if (crit.risco_quando === 'acima') status = v > corte ? 'risco' : 'saudavel'
  else status = v < corte ? 'risco' : 'saudavel'
  return { status, corte, risco_quando: crit.risco_quando }
}

export function classificarDesempenho(
  ref: Referencia, item: string, sexo: Sexo, idade: number, valor: number,
): ResultadoDesempenho {
  const crit = ref.tabela.desempenho.criterios[item]
  if (!crit) return { status: 'nao_aplicavel' }
  if (!cobre(ref, idade)) {
    return { status: 'sem_referencia', motivo: `Tabela cobre ${ref.tabela.faixa_etaria.min} a ${ref.tabela.faixa_etaria.max} anos.` }
  }
  const cortes = crit.cortes[sexo][String(idade)]
  const v = arredondar(valor, ref.catalogo.itens[item].casas_decimais)
  let status: CategoriaDesempenho = 'fraco'
  if (crit.sentido === 'maior_melhor') {
    for (const c of CORTES_MAIOR_MELHOR) if (v >= cortes[c]) status = c
  } else {
    for (const c of [...CORTES_MENOR_MELHOR].reverse()) if (v <= cortes[c]) status = c
  }
  return { status, cortes, sentido: crit.sentido }
}

export function faixasPara(ref: Referencia, item: string, sexo: Sexo) {
  const crit = ref.tabela.faixas[item]
  if (!crit) return null
  return crit.faixas[crit.por_sexo ? sexo : 'todos'] ?? null
}

/** Faixa em que o valor cai; cada faixa começa no seu ``a_partir_de`` (≥ se inclusivo, > se não). */
export function classificarFaixa(ref: Referencia, item: string, sexo: Sexo, idade: number, valor: number): ResultadoFaixa {
  const faixas = faixasPara(ref, item, sexo)
  if (!faixas) return { status: 'nao_aplicavel' }
  if (!cobre(ref, idade)) {
    return { status: 'sem_referencia', motivo: `Protocolo cobre ${ref.tabela.faixa_etaria.min} a ${ref.tabela.faixa_etaria.max} anos.` }
  }
  const v = arredondar(valor, ref.catalogo.itens[item].casas_decimais)
  let escolhida = faixas[0]
  for (const f of faixas.slice(1)) {
    const limite = Number(f.a_partir_de)
    if (v > limite || (f.inclusivo && v === limite)) escolhida = f
  }
  return { status: escolhida.codigo, rotulo: escolhida.rotulo, nivel: escolhida.nivel }
}

export function classificar(ref: Referencia, item: string, sexo: Sexo, idade: number, valor: number) {
  return {
    saude: classificarSaude(ref, item, sexo, idade, valor),
    desempenho: classificarDesempenho(ref, item, sexo, idade, valor),
    faixa: classificarFaixa(ref, item, sexo, idade, valor),
  }
}

/** Itens do protocolo que fazem parte da avaliação (sem seleção: todos; índices entram com as dependências). */
export function itensDaAvaliacao(ref: Referencia, selecionados?: string[] | null): Record<string, ItemCatalogo> {
  if (!selecionados?.length) return ref.catalogo.itens
  const sel = new Set(selecionados)
  return Object.fromEntries(Object.entries(ref.catalogo.itens).filter(([c, m]) =>
    m.tipo !== 'indice' ? sel.has(c) : (m.depende_de ?? []).every(d => sel.has(d))))
}

export interface EntradaProcessamento {
  sexo: Sexo
  dataNascimento: string
  dataAvaliacao: string
  valores: Record<string, number | null | undefined>
  naoRealizados?: Record<string, string | null>
  itensSelecionados?: string[] | null
}

export function processarAvaliacao(ref: Referencia, e: EntradaProcessamento): AvaliacaoProcessada {
  const naoRealizados = e.naoRealizados ?? {}
  const idade = idadeEm(e.dataNascimento, e.dataAvaliacao)
  const itens: Record<string, ItemProcessado> = {}
  const registrar = (codigo: string, valor: number | null, status: ItemProcessado['status'], motivo?: string | null) => {
    const saida: ItemProcessado = { valor, status }
    if (motivo !== undefined) saida.motivo = motivo
    if (valor !== null) Object.assign(saida, classificar(ref, codigo, e.sexo, idade, valor))
    itens[codigo] = saida
  }
  const entradas = Object.entries(itensDaAvaliacao(ref, e.itensSelecionados))

  for (const [codigo, meta] of entradas) {
    if (meta.tipo === 'indice') continue
    const v = e.valores[codigo]
    if (codigo in naoRealizados) registrar(codigo, null, 'nao_realizado', naoRealizados[codigo])
    else if (v !== null && v !== undefined && Number.isFinite(v)) registrar(codigo, arredondar(v, meta.casas_decimais), 'registrado')
    else registrar(codigo, null, 'pendente')
  }

  const calculadoras: Record<string, (a: number, b: number, casas: number) => number> = { imc: calcularImc, rce: calcularRce, rcq: calcularRcq }
  for (const [codigo, meta] of entradas) {
    if (meta.tipo !== 'indice') continue
    const deps = meta.depende_de ?? []
    const naoFeitos = deps.filter(d => itens[d]?.status === 'nao_realizado')
    if (naoFeitos.length) {
      registrar(codigo, null, 'indisponivel', `Depende de item não realizado: ${naoFeitos.map(d => ref.catalogo.itens[d].nome).join(', ')}.`)
      continue
    }
    if (deps.some(d => itens[d]?.valor === null || itens[d]?.valor === undefined) || !calculadoras[codigo]) {
      registrar(codigo, null, 'pendente')
      continue
    }
    const [a, b] = deps.map(d => itens[d].valor as number)
    registrar(codigo, calculadoras[codigo](a, b, meta.casas_decimais), 'calculado')
  }

  const testes = entradas.filter(([, m]) => m.tipo !== 'indice').map(([c]) => c)
  const pendentes = testes.filter(c => itens[c].status === 'pendente').length
  const zonas = Object.values(itens).map(i => i.saude?.status).filter(Boolean)
  return {
    idade,
    faixa_etaria_coberta: cobre(ref, idade),
    tabela: ref.tabela.id,
    protocolo_classifica: classifica(ref),
    itens,
    resumo: {
      total_itens: testes.length,
      registrados: testes.filter(c => itens[c].status === 'registrado').length,
      nao_realizados: testes.filter(c => itens[c].status === 'nao_realizado').length,
      pendentes,
      completa: pendentes === 0,
      saude_risco: zonas.filter(z => z === 'risco').length,
      saude_saudavel: zonas.filter(z => z === 'saudavel').length,
    },
  }
}

/** Melhor resultado entre tentativas, conforme o sentido do teste (maior ou menor é melhor). */
export function melhorTentativa(sentido: 'maior_melhor' | 'menor_melhor' | undefined, valores: (number | null)[]): number | null {
  const v = valores.filter((x): x is number => x !== null && Number.isFinite(x))
  if (!v.length) return null
  return sentido === 'menor_melhor' ? Math.min(...v) : Math.max(...v)
}
