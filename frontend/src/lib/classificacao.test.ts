import { describe, expect, it } from 'vitest'
import casos from '@ref/casos-teste.json'
import { arredondar, calcularImc, calcularRce, calcularRcq, idadeEm } from './calculos'
import { classificar, classificarDesempenho, classificarFaixa, itensDaAvaliacao, melhorTentativa, processarAvaliacao, validarValor } from './classificacao'
import { REFERENCIA_EMBUTIDA as ref, REFERENCIAS_EMBUTIDAS as refs, protocolo, protocoloSugerido } from './referencia'
import type { Sexo } from './tipos'

describe('IMC e RCE em ponto flutuante = resultado exato (mesmo que o backend obtém com Decimal)', () => {
  // Medidas com 1 casa decimal: massa = M/10 kg, estatura = H/10 cm, cintura = C/10 cm (M, H, C inteiros).
  // IMC = M·10⁵ / H²   e   RCE = C / H  — frações exatas, arredondadas "meio para cima" com inteiros (BigInt).
  const meioParaCima = (num: bigint, den: bigint, escala: bigint) => Number((2n * num * escala + den) / (2n * den)) / Number(escala)
  let semente = 20211
  const aleatorio = (min: number, max: number) => { // gerador determinístico (LCG): o teste é reproduzível
    semente = (semente * 1103515245 + 12345) % 2147483648
    return min + (semente % (max - min + 1))
  }

  it('200 mil combinações dentro dos limites aceitos pelo app', () => {
    for (let i = 0; i < 100_000; i++) {
      const M = aleatorio(100, 2000), H = aleatorio(900, 2200), C = aleatorio(350, 1600)
      expect(calcularImc(M / 10, H / 10)).toBe(meioParaCima(BigInt(M) * 100_000n, BigInt(H) * BigInt(H), 10n))
      expect(calcularRce(C / 10, H / 10)).toBe(meioParaCima(BigInt(C), BigInt(H), 100n))
    }
  })

  it('todas as fronteiras exatas de arredondamento do IMC para estaturas de 1 casa', () => {
    // Para cada estatura, a massa que dá IMC exatamente x,x5 (quando existe com 1 casa decimal).
    let verificadas = 0
    for (let H = 900; H <= 2200; H++) {
      const den = BigInt(H) * BigInt(H)
      for (let k = 101; k <= 999; k += 2) { // IMC = k/20 → k ímpar = fronteira x,x5 (5,05 … 49,95)
        const num = BigInt(k) * den
        if (num % 2_000_000n !== 0n) continue // M = k·H²/(20·10⁵) precisa ser inteiro
        const M = Number(num / 2_000_000n)
        if (M < 100 || M > 2000) continue
        expect(calcularImc(M / 10, H / 10)).toBe((k + 1) / 20)
        verificadas++
      }
    }
    expect(verificadas).toBeGreaterThan(50)
  })
})

describe('casos compartilhados com o backend (reference/casos-teste.json)', () => {
  it.each(casos.arredondamento)('arredonda $valor com $casas casas', c => {
    expect(arredondar(c.valor, c.casas)).toBe(c.esperado)
  })

  it.each(casos.idade)('idade de $nascimento em $avaliacao', c => {
    expect(idadeEm(c.nascimento, c.avaliacao)).toBe(c.idade)
  })

  it.each(casos.indices)('índices %#', c => {
    const x = c as unknown as Record<string, number>
    if ('imc' in x) expect(calcularImc(x.massa_corporal, x.estatura)).toBe(x.imc)
    if ('rce' in x) expect(calcularRce(x.perimetro_cintura, x.estatura)).toBe(x.rce)
    if ('rcq' in x) expect(calcularRcq(x.perimetro_cintura, x.perimetro_quadril)).toBe(x.rcq)
  })

  it.each(casos.faixas)('faixa $protocolo $item $sexo = $valor', c => {
    const r = classificarFaixa(protocolo(refs, c.protocolo), c.item, c.sexo as Sexo, c.idade, c.valor)
    expect(r.status).toBe(c.faixa)
  })

  it.each(casos.protocolo_sugerido)('protocolo sugerido aos $idade anos', c => {
    expect(protocoloSugerido(refs, c.idade).tabela.id).toBe(c.protocolo)
  })

  it.each(casos.classificacao)('$item $sexo$idade = $valor', c => {
    const r = classificar(ref, c.item, c.sexo as Sexo, c.idade, c.valor)
    if ('saude' in c) expect(r.saude.status, c.nota).toBe(c.saude)
    if ('desempenho' in c) expect(r.desempenho.status, c.nota).toBe(c.desempenho)
  })
})

describe('protocolos', () => {
  it('cada protocolo só processa os próprios itens (e a seleção da avaliação)', () => {
    const proesp = protocolo(refs, 'proesp-br-2021')
    const adultos = protocolo(refs, 'adultos-oms')
    expect('preensao_manual' in itensDaAvaliacao(proesp)).toBe(false)
    expect('preensao_manual' in itensDaAvaliacao(adultos)).toBe(true)
    expect(Object.keys(itensDaAvaliacao(adultos, ['massa_corporal', 'estatura'])).sort()).toEqual(['estatura', 'imc', 'massa_corporal'])
  })

  it('id desconhecido cai no protocolo padrão', () => {
    expect(protocolo(refs, 'nao-existe').tabela.id).toBe(refs.padrao)
  })
})

describe('regras específicas', () => {
  it('regra invertida: tempos menores nunca pioram a classificação', () => {
    const ordem = ['fraco', 'razoavel', 'bom', 'muito_bom', 'excelencia']
    for (const item of ['corrida_20m', 'quadrado']) {
      for (const sexo of ['M', 'F'] as Sexo[]) {
        for (let idade = 6; idade <= 17; idade++) {
          let anterior = -1
          for (let c = 2000; c > 200; c--) {
            const s = classificarDesempenho(ref, item, sexo, idade, c / 100).status
            expect(ordem.indexOf(s)).toBeGreaterThanOrEqual(anterior)
            anterior = ordem.indexOf(s)
          }
        }
      }
    }
  })

  it('valida valores com os limites do catálogo', () => {
    expect(validarValor(ref, 'estatura', 150.04)).toBe(150)
    expect(() => validarValor(ref, 'estatura', 15)).toThrow(/fora do intervalo/i)
    expect(() => validarValor(ref, 'imc', 20)).toThrow(/automaticamente/)
    expect(validarValor(ref, 'abdominais', 28)).toBe(28)
    expect(() => validarValor(ref, 'abdominais', 20.5)).toThrow(/inteiro/)
    expect(validarValor(ref, 'corrida_6min', 935.4)).toBe(935) // distância: arredonda à precisão do catálogo
  })

  it('melhor tentativa respeita o sentido do teste', () => {
    expect(melhorTentativa('maior_melhor', [120.5, 131.2])).toBe(131.2)
    expect(melhorTentativa('menor_melhor', [6.31, 6.12])).toBe(6.12)
    expect(melhorTentativa('menor_melhor', [null, null])).toBeNull()
  })

  it('processa avaliação parcial com item não realizado (mesmo resultado do backend)', () => {
    const r = processarAvaliacao(ref, {
      sexo: 'F', dataNascimento: '2014-05-10', dataAvaliacao: '2025-05-09',
      valores: { massa_corporal: 40, estatura: 150, sentar_alcancar: 30 },
      naoRealizados: { perimetro_cintura: 'aluna recusou' },
    })
    expect(r.idade).toBe(10)
    expect(r.itens.imc).toMatchObject({ status: 'calculado', valor: 17.8 })
    expect(r.itens.imc.saude?.status).toBe('saudavel')
    expect(r.itens.rce.status).toBe('indisponivel')
    expect(r.itens.sentar_alcancar.saude?.status).toBe('risco')
    expect(r.itens.sentar_alcancar.desempenho?.status).toBe('fraco')
    expect(r.resumo).toMatchObject({ completa: false, nao_realizados: 1, registrados: 3 })
  })
})
