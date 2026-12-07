/**
 * Cálculos determinísticos (espelho de backend/app/domain/calculos.py).
 * Os dois lados são verificados com os mesmos casos de reference/casos-teste.json.
 */

/** Arredondamento "meio para cima", imune a erros binários (2.675 → 2.68). */
export function arredondar(valor: number, casas: number): number {
  if (!Number.isFinite(valor)) throw new Error('Valor numérico inválido')
  const limpo = Number(valor.toPrecision(15)) // remove ruído binário: 2.6749999999999998 → 2.675
  const sinal = limpo < 0 ? -1 : 1
  const texto = String(Math.abs(limpo))
  if (texto.includes('e')) return Math.round(limpo * 10 ** casas) / 10 ** casas
  const deslocado = Number(`${texto}e${casas}`)
  return sinal * Number(`${Math.round(deslocado)}e-${casas}`)
}

/** Data ISO (aaaa-mm-dd) → componentes, sem depender de fuso horário. */
function partes(iso: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) throw new Error(`Data inválida: ${iso}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** Idade em anos completos na data de referência (data da avaliação). */
export function idadeEm(nascimento: string, referencia: string): number {
  const [an, mn, dn] = partes(nascimento)
  const [ar, mr, dr] = partes(referencia)
  if (ar * 10000 + mr * 100 + dr < an * 10000 + mn * 100 + dn) {
    throw new Error('A data da avaliação é anterior à data de nascimento.')
  }
  let anos = ar - an
  if (mr < mn || (mr === mn && dr < dn)) anos -= 1
  return anos
}

export function calcularImc(massaKg: number, estaturaCm: number, casas = 1): number {
  if (massaKg <= 0 || estaturaCm <= 0) throw new Error('Massa corporal e estatura devem ser positivas.')
  const m = estaturaCm / 100
  return arredondar(massaKg / (m * m), casas)
}

export function calcularRce(cinturaCm: number, estaturaCm: number, casas = 2): number {
  if (cinturaCm <= 0 || estaturaCm <= 0) throw new Error('Perímetro da cintura e estatura devem ser positivos.')
  return arredondar(cinturaCm / estaturaCm, casas)
}

/** RCQ = perímetro da cintura (cm) / perímetro do quadril (cm) (OMS, 2008). */
export function calcularRcq(cinturaCm: number, quadrilCm: number, casas = 2): number {
  if (cinturaCm <= 0 || quadrilCm <= 0) throw new Error('Perímetros da cintura e do quadril devem ser positivos.')
  return arredondar(cinturaCm / quadrilCm, casas)
}

export function hojeIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function agoraHHMM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
