/**
 * Referências (catálogo + protocolos de avaliação) disponíveis offline.
 *
 * 1. Uma cópia do catálogo e dos protocolos é embutida no aplicativo no momento do build, para
 *    que o primeiro uso já funcione sem internet.
 * 2. Ao conectar, o app consulta /api/referencias. Se o servidor tiver uma versão diferente
 *    (tabela atualizada ou protocolo novo), ela é guardada no IndexedDB e passa a ser usada —
 *    sem precisar reinstalar o aplicativo (RNF09).
 *
 * Cada avaliação é classificada pelo seu protocolo (``tabela_referencia``); avaliações antigas
 * ficam com o PROESP-Br. Espelho de backend/app/domain/referencia.py.
 */
import catalogoEmbutido from '@ref/catalogo-testes.json'
import adultosEmbutido from '@ref/tabelas/adultos-oms.json'
import proespEmbutido from '@ref/tabelas/proesp-br-2021.json'
import livreEmbutido from '@ref/tabelas/registro-livre.json'
import { db } from './db'
import type { Avaliacao, Catalogo, Referencia, Referencias, Tabela } from './tipos'

/** Formato recebido do servidor (``tabela`` sozinha = versão anterior, só PROESP-Br). */
interface Payload {
  versao: string
  catalogo: Catalogo
  tabelas?: Record<string, Tabela>
  padrao?: string
  geral?: string | null
  tabela?: Tabela
}

/** Protocolos podem omitir os blocos de critérios que não usam (ex.: só ``faixas``). */
function normalizarTabela(t: Tabela): Tabela {
  const saude = t.saude as Partial<Tabela['saude']> | undefined
  const desempenho = t.desempenho as Partial<Tabela['desempenho']> | undefined
  return {
    ...t,
    saude: {
      rotulos: saude?.rotulos ?? { saudavel: 'Zona saudável', risco: 'Zona de risco à saúde' },
      regra_igualdade: saude?.regra_igualdade ?? 'saudavel',
      observacao_regra_igualdade: saude?.observacao_regra_igualdade,
      criterios: saude?.criterios ?? {},
    },
    desempenho: { ...desempenho, categorias: desempenho?.categorias ?? [], criterios: desempenho?.criterios ?? {} },
    faixas: t.faixas ?? {},
  }
}

export function itensDoProtocolo(tabela: Tabela, catalogo: Catalogo): string[] {
  let escolhidos: Set<string>
  if (tabela.itens) escolhidos = new Set(tabela.itens)
  else {
    escolhidos = new Set(catalogo.ordem_aplicacao.dias.flatMap(d => d.itens))
    for (const [c, m] of Object.entries(catalogo.itens)) {
      if (m.tipo === 'indice' && (m.depende_de ?? []).every(d => escolhidos.has(d))) escolhidos.add(c)
    }
  }
  return Object.keys(catalogo.itens).filter(c => escolhidos.has(c))
}

export function montarReferencias(p: Payload): Referencias {
  const tabelas = p.tabelas ?? (p.tabela ? { [p.tabela.id]: p.tabela } : {})
  const protocolos: Record<string, Referencia> = {}
  for (const [id, bruta] of Object.entries(tabelas)) {
    const tabela = normalizarTabela(bruta)
    const codigos = itensDoProtocolo(tabela, p.catalogo)
    protocolos[id] = {
      versao: p.versao,
      tabela,
      catalogo: {
        ...p.catalogo,
        itens: Object.fromEntries(codigos.map(c => [c, p.catalogo.itens[c]])),
        ordem_aplicacao: tabela.ordem_aplicacao ?? p.catalogo.ordem_aplicacao,
      },
    }
  }
  const padrao = p.padrao ?? p.tabela?.id ?? p.catalogo.tabela_ativa
  const geral = p.geral !== undefined ? p.geral : (p.catalogo.protocolo_geral && protocolos[p.catalogo.protocolo_geral] ? p.catalogo.protocolo_geral : null)
  return { versao: p.versao, catalogo: p.catalogo, protocolos, padrao, geral }
}

export const REFERENCIAS_EMBUTIDAS: Referencias = montarReferencias({
  versao: 'embutida',
  catalogo: catalogoEmbutido as unknown as Catalogo,
  tabelas: {
    'proesp-br-2021': proespEmbutido as unknown as Tabela,
    'adultos-oms': adultosEmbutido as unknown as Tabela,
    'registro-livre': livreEmbutido as unknown as Tabela,
  },
  padrao: 'proesp-br-2021',
  geral: 'registro-livre',
})
/** Protocolo padrão (PROESP-Br) embutido. */
export const REFERENCIA_EMBUTIDA: Referencia = REFERENCIAS_EMBUTIDAS.protocolos[REFERENCIAS_EMBUTIDAS.padrao]

export function protocoloPadrao(refs: Referencias): Referencia {
  return refs.protocolos[refs.padrao]
}

/** Protocolo pelo identificador; desconhecido (arquivo removido) = padrão, como no servidor. */
export function protocolo(refs: Referencias, id: string | null | undefined): Referencia {
  return (id && refs.protocolos[id]) || protocoloPadrao(refs)
}

/** Protocolo de uma avaliação: o gravado pelo servidor ou, antes de sincronizar, o escolhido. */
export function protocoloDaAvaliacao(refs: Referencias, av: Pick<Avaliacao, 'tabela_referencia' | 'protocolo'>): Referencia {
  return protocolo(refs, av.tabela_referencia ?? av.protocolo)
}

export const classifica = (r: Referencia) =>
  Object.keys(r.tabela.saude.criterios).length + Object.keys(r.tabela.desempenho.criterios).length + Object.keys(r.tabela.faixas).length > 0

/** Protocolo sugerido pela idade: o de faixa mais estreita entre os marcados para sugestão; senão o de uso geral. */
export function protocoloSugerido(refs: Referencias, idade: number | null): Referencia {
  if (idade !== null) {
    const candidatos = Object.values(refs.protocolos)
      .filter(r => (r.tabela.sugerir_por_idade || r.tabela.id === refs.padrao) && idade >= r.tabela.faixa_etaria.min && idade <= r.tabela.faixa_etaria.max)
      .sort((a, b) => (a.tabela.faixa_etaria.max - a.tabela.faixa_etaria.min) - (b.tabela.faixa_etaria.max - b.tabela.faixa_etaria.min) || a.tabela.id.localeCompare(b.tabela.id))
    if (candidatos.length) return candidatos[0]
  }
  return refs.geral ? refs.protocolos[refs.geral] : protocoloPadrao(refs)
}

export async function referenciaLocal(): Promise<Referencias> {
  const salva = (await db.meta.get('referencia'))?.valor as Payload | undefined
  if (!salva?.catalogo?.itens) return REFERENCIAS_EMBUTIDAS
  const refs = montarReferencias(salva)
  // Cópia de versão anterior do app (só PROESP-Br): completa com os protocolos embutidos.
  if (!salva.tabelas) {
    for (const [id, r] of Object.entries(REFERENCIAS_EMBUTIDAS.protocolos)) refs.protocolos[id] ??= r
    refs.geral ??= REFERENCIAS_EMBUTIDAS.geral
  }
  return refs
}

export async function atualizarReferencia(fetcher: typeof fetch = fetch): Promise<Referencias | null> {
  const atual = await db.meta.get('referencia')
  const versaoAtual = (atual?.valor as Payload | undefined)?.versao
  const resp = await fetcher('/api/referencias', {
    headers: versaoAtual ? { 'If-None-Match': `"${versaoAtual}"` } : {},
    cache: 'no-store',
  })
  if (resp.status === 304 || !resp.ok) return null
  const nova = (await resp.json()) as Payload
  if (!nova?.catalogo?.itens || !(nova.tabelas || nova.tabela?.id)) return null
  await db.meta.put({ chave: 'referencia', valor: nova })
  return referenciaLocal()
}

/** Itens agrupados pelas etapas de aplicação do protocolo (RF39). */
export function etapasDeAplicacao(ref: Referencia, selecionados?: string[] | null) {
  const sel = selecionados?.length ? new Set(selecionados) : null
  return ref.catalogo.ordem_aplicacao.dias
    .map(d => ({ dia: d.dia, rotulo: d.titulo, itens: d.itens.filter(c => c in ref.catalogo.itens && (!sel || sel.has(c))) }))
    .filter(d => d.itens.length)
    .map(d => ({
      dia: d.dia,
      rotulo: d.rotulo,
      itens: d.itens,
      titulo: d.itens.map(c => ref.catalogo.itens[c].nome.replace(/ \(.*\)$/, '')).join(', '),
    }))
}
