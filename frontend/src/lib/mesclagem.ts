/**
 * Mesclagem em três vias para resolver conflitos de sincronização automaticamente.
 *
 * base     = versão do servidor sobre a qual a edição local foi feita
 * local    = versão editada neste dispositivo
 * servidor = versão atual no servidor (alterada por outra pessoa/dispositivo)
 *
 * Campo a campo: se só um lado mudou, vale esse lado; se os dois mudaram para o
 * mesmo valor, tudo bem; se mudaram para valores diferentes, há conflito real e
 * o usuário decide. Em avaliações, cada teste é um "campo" separado, então dois
 * professores registrando testes diferentes no mesmo aluno não entram em conflito.
 */

type Plano = Record<string, unknown>

const IGNORAR = new Set(['versao', 'seq', 'criado_em', 'atualizado_em', 'excluido_em', 'avaliador_id', 'tabela_referencia', 'protocolo',
  'serie_na_avaliacao', 'turma_na_avaliacao', 'idade_na_avaliacao', 'status'])
const ANINHADOS = new Set(['resultados', 'nao_realizados'])

export function achatar(obj: Record<string, unknown> | null | undefined): Plano {
  const saida: Plano = {}
  if (!obj) return saida
  for (const [k, v] of Object.entries(obj)) {
    if (IGNORAR.has(k)) continue
    if (ANINHADOS.has(k) && v && typeof v === 'object') {
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) saida[`${k}.${k2}`] = v2
    } else {
      saida[k] = v
    }
  }
  return saida
}

function igual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a === null || b === null) return (a ?? null) === (b ?? null)
  return JSON.stringify(a) === JSON.stringify(b)
}

export interface ResultadoMesclagem {
  mesclado: Record<string, unknown>
  conflitos: string[]
}

export function mesclar(
  base: Record<string, unknown> | null,
  local: Record<string, unknown>,
  servidor: Record<string, unknown>,
): ResultadoMesclagem {
  const b = achatar(base), l = achatar(local), s = achatar(servidor)
  const chaves = new Set([...Object.keys(b), ...Object.keys(l), ...Object.keys(s)])
  const final: Plano = {}
  const conflitos: string[] = []
  for (const k of chaves) {
    const mudouLocal = !igual(l[k], b[k])
    const mudouServidor = !igual(s[k], b[k])
    if (mudouLocal && mudouServidor && !igual(l[k], s[k])) {
      conflitos.push(k)
      final[k] = l[k]
    } else if (mudouLocal) {
      final[k] = l[k]
    } else {
      final[k] = s[k]
    }
  }
  // remonta objetos aninhados, descartando chaves removidas (undefined)
  const mesclado: Record<string, unknown> = { ...servidor }
  for (const aninhado of ANINHADOS) if (aninhado in local || aninhado in servidor) mesclado[aninhado] = {}
  for (const [k, v] of Object.entries(final)) {
    const [pai, filho] = k.split('.', 2)
    if (filho !== undefined && ANINHADOS.has(pai)) {
      if (v !== undefined) (mesclado[pai] as Record<string, unknown>)[filho] = v
    } else if (v === undefined) {
      delete mesclado[k]
    } else {
      mesclado[k] = v
    }
  }
  // um teste não pode ficar com valor e "não realizado" ao mesmo tempo
  const res = mesclado.resultados as Record<string, unknown> | undefined
  const nr = mesclado.nao_realizados as Record<string, unknown> | undefined
  if (res && nr) {
    for (const item of Object.keys(nr)) {
      if (item in res) {
        const doLocal = `resultados.${item}` in l && !igual(l[`resultados.${item}`], b[`resultados.${item}`])
        if (doLocal) delete nr[item]
        else delete res[item]
      }
    }
  }
  return { mesclado, conflitos: conflitos.sort() }
}
