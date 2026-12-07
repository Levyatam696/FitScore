import type { CategoriaDesempenho, NivelFaixa, Papel, StatusDesempenho, StatusSaude, TipoInstituicao } from './tipos'

export const ROTULO_PAPEL: Record<Papel, string> = { admin: 'Administrador', avaliador: 'Avaliador', aluno: 'Aluno' }

/** Tipos de instituição/organização, na ordem em que aparecem nos formulários. */
export const TIPOS_INSTITUICAO: Record<TipoInstituicao, string> = {
  escola: 'Escola',
  universidade: 'Universidade / faculdade',
  academia: 'Academia / estúdio',
  assessoria: 'Personal trainer / assessoria esportiva',
  clinica: 'Clínica / consultório',
  clube: 'Clube',
  equipe: 'Equipe / time',
  projeto: 'Projeto social',
  pessoal: 'Uso pessoal / individual',
  outro: 'Outro',
}

/** Organização escolar: usa série, turma, turno e matrícula. Nas demais, "grupo" e "código". */
export const ehEscolar = (tipo: TipoInstituicao | undefined) => tipo === 'escola'

/** Cores das faixas (protocolos de adultos): mesmo vocabulário visual das zonas de saúde. */
export const ESTILO_NIVEL: Record<NivelFaixa, { chip: string; cor: string }> = {
  adequado: { chip: 'bg-sucesso/10 text-sucesso ring-sucesso/25', cor: 'var(--color-sucesso)' },
  atencao: { chip: 'bg-aviso/10 text-aviso ring-aviso/25', cor: 'var(--color-aviso)' },
  alerta: { chip: 'bg-perigo/10 text-perigo ring-perigo/25', cor: 'var(--color-perigo)' },
  neutro: { chip: 'bg-white/[0.05] text-tinta-suave ring-white/10', cor: 'var(--color-tinta-fraca)' },
}

export function numero(v: number | null | undefined, casas = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
}

/** Converte texto digitado (aceita vírgula ou ponto) em número; vazio → null; inválido → NaN. */
export function lerNumero(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, '').replace(',', '.')
  if (!t) return null
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(t)) return Number.NaN
  return Number(t)
}

export function paraTexto(v: number | null | undefined): string {
  return v === null || v === undefined ? '' : String(v).replace('.', ',')
}

export function data(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

export function dataCurta(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: '2-digit' }).replace('.', '')
}

export function dataHora(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

export function relativo(iso: string | null | undefined): string {
  if (!iso) return 'nunca'
  const seg = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (seg < 45) return 'agora há pouco'
  if (seg < 3600) return `há ${Math.round(seg / 60)} min`
  if (seg < 86400) return `há ${Math.round(seg / 3600)} h`
  return dataHora(iso)
}

export const ROTULO_DESEMPENHO: Record<CategoriaDesempenho, string> = {
  fraco: 'Fraco', razoavel: 'Razoável', bom: 'Bom', muito_bom: 'Muito bom', excelencia: 'Excelência',
}

export const ROTULO_SAUDE: Record<'saudavel' | 'risco', string> = { saudavel: 'Zona saudável', risco: 'Zona de risco' }

export const ORDEM_DESEMPENHO: CategoriaDesempenho[] = ['fraco', 'razoavel', 'bom', 'muito_bom', 'excelencia']

/** Cores vêm dos tokens (index.css): valem no tema escuro e na folha clara do relatório. */
export const ESTILO_DESEMPENHO: Record<CategoriaDesempenho, { chip: string; barra: string; cor: string }> = {
  fraco: { chip: 'bg-d-fraco/10 text-d-fraco ring-d-fraco/25', barra: 'bg-d-fraco', cor: 'var(--color-d-fraco)' },
  razoavel: { chip: 'bg-d-razoavel/10 text-d-razoavel ring-d-razoavel/25', barra: 'bg-d-razoavel', cor: 'var(--color-d-razoavel)' },
  bom: { chip: 'bg-d-bom/10 text-d-bom ring-d-bom/25', barra: 'bg-d-bom', cor: 'var(--color-d-bom)' },
  muito_bom: { chip: 'bg-d-muito-bom/10 text-d-muito-bom ring-d-muito-bom/25', barra: 'bg-d-muito-bom', cor: 'var(--color-d-muito-bom)' },
  excelencia: { chip: 'bg-d-excelencia/10 text-d-excelencia ring-d-excelencia/25', barra: 'bg-d-excelencia', cor: 'var(--color-d-excelencia)' },
}

export const ESTILO_SAUDE = {
  saudavel: { chip: 'bg-sucesso/10 text-sucesso ring-sucesso/25', cor: 'var(--color-sucesso)' },
  risco: { chip: 'bg-perigo/10 text-perigo ring-perigo/25', cor: 'var(--color-perigo)' },
} as const

export function rotuloStatus(s: StatusSaude | StatusDesempenho | undefined): string {
  if (!s) return '—'
  if (s === 'sem_referencia') return 'Sem referência'
  if (s === 'nao_aplicavel') return '—'
  if (s === 'saudavel' || s === 'risco') return ROTULO_SAUDE[s]
  return ROTULO_DESEMPENHO[s]
}

export function iniciais(nome: string): string {
  const p = nome.trim().split(/\s+/)
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase()
}

export function plural(n: number, um: string, varios: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`
}
