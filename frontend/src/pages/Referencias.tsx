import { BookOpen, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Abas, CabecalhoPagina, Cartao, ChipFaixa, Selecao } from '../components/ui'
import { useReferencias } from '../contexto'
import { CORTES_MAIOR_MELHOR, CORTES_MENOR_MELHOR } from '../lib/classificacao'
import { numero, ROTULO_DESEMPENHO } from '../lib/formato'
import { classifica, protocolo } from '../lib/referencia'
import type { Faixa, Sexo } from '../lib/tipos'

type Aba = 'saude' | 'desempenho' | 'faixas' | 'itens' | 'fonte'

/** Texto do intervalo de cada faixa: "< 18,5", "18,5 a < 25,0", "> 94,0"… */
function intervalo(faixas: Faixa[], i: number, casas: number): string {
  const f = faixas[i], prox = faixas[i + 1]
  const ini = f.a_partir_de === undefined ? '' : `${f.inclusivo ? '≥' : '>'} ${numero(f.a_partir_de, casas)}`
  const fim = prox?.a_partir_de === undefined ? '' : `${prox.inclusivo ? '<' : '≤'} ${numero(prox.a_partir_de, casas)}`
  return [ini, fim].filter(Boolean).join(' e ')
}

export default function Referencias() {
  const refs = useReferencias()
  const [protocoloId, setProtocoloId] = useState(refs.padrao)
  const ref = protocolo(refs, protocoloId)
  const t = ref.tabela
  const temSaude = Object.keys(t.saude.criterios).length > 0
  const testes = Object.keys(t.desempenho.criterios)
  const temFaixas = Object.keys(t.faixas).length > 0
  const abas: { id: Aba; rotulo: string }[] = [
    ...(temSaude ? [{ id: 'saude' as const, rotulo: 'Saúde' }] : []),
    ...(testes.length ? [{ id: 'desempenho' as const, rotulo: 'Desempenho' }] : []),
    ...(temFaixas ? [{ id: 'faixas' as const, rotulo: 'Classificação por faixas' }] : []),
    { id: 'itens', rotulo: 'Itens' },
    { id: 'fonte', rotulo: 'Fonte e notas' },
  ]
  const [abaEscolhida, setAba] = useState<Aba>('saude')
  const aba = abas.some(a => a.id === abaEscolhida) ? abaEscolhida : abas[0].id
  const [sexo, setSexo] = useState<Sexo>('F')
  const [testeEscolhido, setTeste] = useState(testes[0])
  const teste = testes.includes(testeEscolhido) ? testeEscolhido : testes[0]
  const idades = Array.from({ length: t.faixa_etaria.max - t.faixa_etaria.min + 1 }, (_, i) => String(t.faixa_etaria.min + i))
  const casas = (c: string) => ref.catalogo.itens[c]?.casas_decimais ?? 1
  const classificados = new Set([...Object.keys(t.saude.criterios), ...testes, ...Object.keys(t.faixas)])

  return (
    <div className="animar-entrada">
      <CabecalhoPagina titulo="Protocolos e tabelas de referência" subtitulo={`${t.titulo} — ${t.versao}`} />
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,22rem)_1fr] sm:items-center">
        <Selecao aria-label="Protocolo" value={t.id} onChange={e => setProtocoloId(e.target.value)}>
          {Object.values(refs.protocolos).map(r => <option key={r.tabela.id} value={r.tabela.id}>{r.tabela.titulo}</option>)}
        </Selecao>
        <p className="text-sm text-tinta-suave">
          {classifica(ref) ? `Classifica de ${t.faixa_etaria.min} a ${t.faixa_etaria.max} anos.` : 'Não classifica: só registra e acompanha a evolução.'}
          {t.publico && <> Público: {t.publico}.</>}
        </p>
      </div>
      {t.descricao && <p className="mb-5 max-w-3xl text-sm text-tinta-suave">{t.descricao}</p>}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Abas<Aba> ativa={aba} aoMudar={setAba} abas={abas} />
        {(aba === 'saude' || aba === 'desempenho') && (
          <div className="flex gap-2 movel:[&>*]:w-auto movel:[&>*]:min-w-0 movel:[&>*]:flex-1 movel:[&>*:first-child:not(:last-child)]:flex-[1.6]">
            {aba === 'desempenho' && (
              <Selecao aria-label="Teste" value={teste} onChange={e => setTeste(e.target.value)} className="w-64">
                {testes.map(c => <option key={c} value={c}>{ref.catalogo.itens[c].nome}</option>)}
              </Selecao>
            )}
            <Selecao aria-label="Sexo" value={sexo} onChange={e => setSexo(e.target.value as Sexo)} className="w-40">
              <option value="F">Feminino</option>
              <option value="M">Masculino</option>
            </Selecao>
          </div>
        )}
      </div>

      {aba === 'saude' && (
        <Cartao className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="tabela-movel w-full min-w-[720px] text-sm">
              <thead className="bg-elevada text-xs text-tinta-fraca">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium uppercase tracking-wide">Idade</th>
                  {Object.entries(t.saude.criterios).map(([c, cr]) => (
                    <th key={c} className="px-3 py-2.5 text-right font-medium">
                      <span className="block uppercase tracking-wide">{cr.nome}</span>
                      <span className="block font-normal normal-case">risco se {cr.risco_quando === 'acima' ? '>' : '<'} corte ({ref.catalogo.itens[c].unidade || 'razão'})</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {idades.map(i => (
                  <tr key={i} className="hover:bg-white/[0.04]">
                    <td className="whitespace-nowrap px-4 py-2 font-medium">{i} anos</td>
                    {Object.entries(t.saude.criterios).map(([c, cr]) => (
                      <td key={c} data-rotulo={`${cr.nome} (risco se ${cr.risco_quando === 'acima' ? '>' : '<'})`} className="num px-3 py-2 text-right">{numero(cr.cortes[sexo][i], casas(c))}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-borda px-4 py-3 text-xs text-tinta-fraca">
            {t.saude.observacao_regra_igualdade}
          </p>
        </Cartao>
      )}

      {aba === 'desempenho' && teste && (() => {
        const cr = t.desempenho.criterios[teste]
        const ordem = cr.sentido === 'maior_melhor' ? CORTES_MAIOR_MELHOR : CORTES_MENOR_MELHOR
        const sinal = cr.sentido === 'maior_melhor' ? '≥' : '≤'
        const m = ref.catalogo.itens[teste]
        return (
          <Cartao className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="tabela-movel w-full min-w-[640px] text-sm">
                <thead className="bg-elevada text-xs uppercase tracking-wide text-tinta-fraca">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Idade</th>
                    <th className="px-3 py-2.5 text-right font-medium">Fraco</th>
                    {ordem.map(c => <th key={c} className="px-3 py-2.5 text-right font-medium">{ROTULO_DESEMPENHO[c]} ({sinal})</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-borda">
                  {idades.map(i => {
                    const cortes = cr.cortes[sexo][i]
                    const limiteFraco = cortes[ordem[0]]
                    return (
                      <tr key={i} className="hover:bg-white/[0.04]">
                        <td className="whitespace-nowrap px-4 py-2 font-medium">{i} anos</td>
                        <td data-rotulo="Fraco" className="num px-3 py-2 text-right text-tinta-suave">{cr.sentido === 'maior_melhor' ? '<' : '>'} {numero(limiteFraco, casas(teste))}</td>
                        {ordem.map(c => <td key={c} data-rotulo={`${ROTULO_DESEMPENHO[c]} (${sinal})`} className="num px-3 py-2 text-right">{numero(cortes[c], casas(teste))}</td>)}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="border-t border-borda px-4 py-3 text-xs text-tinta-fraca">
              Valores em {m.unidade}. {cr.sentido === 'menor_melhor' ? 'Teste de tempo: quanto menor, melhor; cada coluna é o tempo máximo da categoria.' : 'Cada coluna é o valor mínimo para a categoria.'} {t.desempenho.explicacao_formato}
            </p>
          </Cartao>
        )
      })()}

      {aba === 'faixas' && (
        <div className="grid gap-4 lg:grid-cols-2">
          {Object.entries(t.faixas).map(([c, cr]) => (
            <Cartao key={c} className="p-5 movel:p-4">
              <h2 className="text-base font-semibold">{ref.catalogo.itens[c].nome}</h2>
              <p className="text-xs text-tinta-fraca">Fonte: {cr.fonte}</p>
              {(cr.por_sexo ? (['F', 'M'] as const) : (['todos'] as const)).map(chave => {
                const faixas = cr.faixas[chave] ?? []
                return (
                  <div key={chave} className="mt-3">
                    {cr.por_sexo && <p className="text-xs font-semibold uppercase tracking-wide text-tinta-fraca">{chave === 'F' ? 'Feminino' : 'Masculino'}</p>}
                    <ul className="mt-1.5 space-y-1.5">
                      {faixas.map((f, i) => (
                        <li key={f.codigo} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <ChipFaixa faixa={{ status: f.codigo, rotulo: f.rotulo, nivel: f.nivel }} />
                          <span className="num text-tinta-suave">{intervalo(faixas, i, casas(c))} {ref.catalogo.itens[c].unidade}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </Cartao>
          ))}
        </div>
      )}

      {aba === 'itens' && (
        <Cartao className="overflow-hidden">
          <ul className="divide-y divide-borda text-sm">
            {Object.entries(ref.catalogo.itens).map(([c, m]) => (
              <li key={c} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 movel:flex-col movel:items-start movel:gap-0.5 movel:py-3">
                <span><b className="font-medium">{m.nome}</b>{m.capacidade && <span className="text-tinta-fraca"> · {m.capacidade}</span>}</span>
                <span className="text-tinta-suave movel:text-[13px]">{m.unidade || 'razão'} · {classificados.has(c) ? 'classificado' : 'sem classificação'}{m.origem === 'fitscore' ? ' · sem procedimento padronizado' : ''}</span>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {aba === 'fonte' && (
        <div className="space-y-5">
          <Cartao className="p-5 sm:p-6">
            <div className="flex items-center gap-2"><BookOpen className="size-5 text-marca-texto" /><h2 className="text-base font-semibold">Fonte</h2></div>
            <p className="mt-3 text-sm">{t.fonte.citacao}</p>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-tinta-fraca">Versão</dt><dd>{t.versao}</dd></div>
              {t.fonte.isbn && <div><dt className="text-tinta-fraca">ISBN</dt><dd>{t.fonte.isbn}</dd></div>}
              {t.fonte.data_acesso && <div><dt className="text-tinta-fraca">Acessado em</dt><dd>{t.fonte.data_acesso}</dd></div>}
              <div><dt className="text-tinta-fraca">Identificador do protocolo</dt><dd className="font-mono text-[13px]">{t.id}</dd></div>
              {t.fonte.metodo_transcricao && <div className="sm:col-span-2"><dt className="text-tinta-fraca">Como foi transcrita</dt><dd>{t.fonte.metodo_transcricao}</dd></div>}
            </dl>
            {(t.fonte.url || t.fonte.url_pdf) && (
              <div className="mt-4 flex flex-wrap gap-4 text-sm">
                {t.fonte.url && <a href={t.fonte.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-marca-texto hover:underline">Página no repositório<ExternalLink className="size-3" /></a>}
                {t.fonte.url_pdf && <a href={t.fonte.url_pdf} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-marca-texto hover:underline">Manual em PDF<ExternalLink className="size-3" /></a>}
              </div>
            )}
          </Cartao>
          {!!t.fonte.referencias?.length && (
            <Cartao className="p-5 sm:p-6">
              <h2 className="text-base font-semibold">Origem de cada critério</h2>
              <ul className="mt-3 space-y-4 text-sm">
                {t.fonte.referencias.map((r, i) => (
                  <li key={i}>
                    <p className="font-medium">{r.itens.map(c => ref.catalogo.itens[c]?.nome ?? c).join(', ')}</p>
                    <p className="text-tinta-suave">{r.citacao}</p>
                    {r.trecho && <p className="mt-1 border-l-2 border-marca/30 pl-3 text-tinta-suave">{r.trecho}</p>}
                    {r.complemento && <p className="mt-1 text-tinta-suave">{r.complemento}</p>}
                    {r.verificacao && <p className="mt-1 text-xs text-aviso">{r.verificacao}</p>}
                    <div className="mt-1 flex flex-wrap gap-4">
                      {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-marca-texto hover:underline">Fonte<ExternalLink className="size-3" /></a>}
                      {r.url_complemento && <a href={r.url_complemento} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-marca-texto hover:underline">Complemento<ExternalLink className="size-3" /></a>}
                    </div>
                  </li>
                ))}
              </ul>
            </Cartao>
          )}
          {!!t.notas?.length && (
            <Cartao className="p-5 sm:p-6">
              <h2 className="text-base font-semibold">Notas</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-tinta-suave">{t.notas.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </Cartao>
          )}
          {!!t.notas_de_transcricao?.length && (
            <Cartao className="p-5 sm:p-6">
              <h2 className="text-base font-semibold">Notas de transcrição ({t.notas_de_transcricao.length})</h2>
              <p className="mt-1 text-[13px] text-tinta-fraca">Inconsistências encontradas no manual e a decisão adotada pelo FitScore em cada caso.</p>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-tinta-suave marker:text-tinta-fraca">
                {t.notas_de_transcricao.map((n, i) => <li key={i}>{n}</li>)}
              </ol>
            </Cartao>
          )}
        </div>
      )}
    </div>
  )
}
