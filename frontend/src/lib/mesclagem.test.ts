import { describe, expect, it } from 'vitest'
import { mesclar } from './mesclagem'

const base = { id: 'a', versao: 1, aluno_id: 'x', data_avaliacao: '2025-03-10', horario: '08:00',
  resultados: { estatura: 140 }, nao_realizados: {} }

describe('mesclagem em três vias', () => {
  it('une testes diferentes registrados em dispositivos diferentes', () => {
    const local = { ...base, resultados: { estatura: 140, abdominais: 22 } }
    const servidor = { ...base, versao: 2, resultados: { estatura: 140, corrida_6min: 900 } }
    const r = mesclar(base, local, servidor)
    expect(r.conflitos).toEqual([])
    expect(r.mesclado.resultados).toEqual({ estatura: 140, abdominais: 22, corrida_6min: 900 })
  })

  it('aponta conflito quando o mesmo campo recebe valores diferentes', () => {
    const local = { ...base, resultados: { estatura: 141 } }
    const servidor = { ...base, versao: 2, resultados: { estatura: 142 } }
    expect(mesclar(base, local, servidor).conflitos).toEqual(['resultados.estatura'])
  })

  it('campos derivados pelo servidor (idade, status) não geram conflito', () => {
    const local = { ...base, idade_na_avaliacao: 9, status: 'em_andamento', resultados: { estatura: 140, abdominais: 22 } }
    const servidor = { ...base, versao: 2, idade_na_avaliacao: 10, status: 'concluida', resultados: { estatura: 140 } }
    const r = mesclar(base, local, servidor)
    expect(r.conflitos).toEqual([])
    expect(r.mesclado.resultados).toEqual({ estatura: 140, abdominais: 22 })
  })

  it('novos campos da instituição são mesclados campo a campo', () => {
    const inst = { id: 'i', versao: 1, nome: 'Escola', codigo: null, responsavel: null }
    const r = mesclar(inst, { ...inst, codigo: '27012345' }, { ...inst, versao: 2, responsavel: 'Diretora' })
    expect(r.conflitos).toEqual([])
    expect(r.mesclado).toMatchObject({ codigo: '27012345', responsavel: 'Diretora' })
  })

  it('mesma alteração nos dois lados não é conflito', () => {
    const local = { ...base, horario: '09:00' }
    const servidor = { ...base, versao: 2, horario: '09:00' }
    expect(mesclar(base, local, servidor).conflitos).toEqual([])
  })

  it('remoção local de um resultado é preservada', () => {
    const local = { ...base, resultados: {} }
    const servidor = { ...base, versao: 2, horario: '10:00' }
    const r = mesclar(base, local, servidor)
    expect(r.mesclado.resultados).toEqual({})
    expect(r.mesclado.horario).toBe('10:00')
  })

  it('não deixa um teste com valor e "não realizado" ao mesmo tempo', () => {
    const local = { ...base, resultados: { estatura: 140, quadrado: 6.5 } }
    const servidor = { ...base, versao: 2, nao_realizados: { quadrado: 'chuva' } }
    const r = mesclar(base, local, servidor)
    expect(r.mesclado.resultados).toEqual({ estatura: 140, quadrado: 6.5 })
    expect(r.mesclado.nao_realizados).toEqual({})
  })
})
