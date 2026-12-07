import { ArrowLeft, Download, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { Logo } from '../components/Marca'
import { Alerta, Botao, Carregando, Cartao, ChipDesempenho, ChipFaixa, ChipSaude, EscalaMini } from '../components/ui'
import { useEstadoSync, useReferencias } from '../contexto'
import { api, ErroRede } from '../lib/api'
import { useAvaliacoesProcessadas, useNaoSincronizados, type AvaliacaoComContexto } from '../lib/dados'
import { data, ehEscolar, numero, ROTULO_DESEMPENHO } from '../lib/formato'
import { classifica, protocoloDaAvaliacao } from '../lib/referencia'
import type { ItemCatalogo, ItemProcessado } from '../lib/tipos'

export default function Relatorio() {
  const { id } = useParams()
  const refs = useReferencias()
  const todas = useAvaliacoesProcessadas()
  const naoSinc = useNaoSincronizados()
  const { online } = useEstadoSync()
  const [baixando, setBaixando] = useState(false)

  if (!todas) return <Carregando />
  const atual = todas.find(a => a.avaliacao.id === id)
  if (!atual) return <Cartao className="p-8 text-center text-tinta-suave">Avaliação não encontrada. <Link className="text-marca-texto underline" to="/avaliacoes">Ver avaliações</Link></Cartao>
  const { avaliacao: av, aluno, instituicao, processada: p } = atual
  if (!p) return <Alerta tom="perigo">Não foi possível processar esta avaliação.</Alerta>
  const ref = protocoloDaAvaliacao(refs, av)
  const escolar = ehEscolar(instituicao?.tipo)

  // Avaliação anterior do mesmo aluno (lista vem da mais recente para a mais antiga).
  const doAluno = todas.filter(a => a.aluno.id === aluno.id)
  const anterior: AvaliacaoComContexto | undefined = doAluno[doAluno.findIndex(a => a.avaliacao.id === av.id) + 1]
  const pendenteSync = naoSinc.has(`avaliacao:${av.id}`) || naoSinc.has(`aluno:${aluno.id}`)

  async function baixarPdf() {
    setBaixando(true)
    try {
      const nome = aluno.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()
      await api.baixar(`/api/avaliacoes/${av.id}/relatorio.pdf`, `fitscore-${nome}-${av.data_avaliacao}.pdf`)
    } catch (e) {
      toast.error(e instanceof ErroRede ? 'O PDF é gerado no servidor e precisa de internet. Use "Imprimir" e escolha "Salvar como PDF".' : (e as Error).message)
    } finally {
      setBaixando(false)
    }
  }

  const itens = Object.entries(ref.catalogo.itens).filter(([c]) => c in p.itens)
  const medidas = itens.filter(([, m]) => m.tipo !== 'teste')
  const saude = itens.filter(([c]) => c in ref.tabela.saude.criterios)
  const desempenho = itens.filter(([c]) => c in ref.tabela.desempenho.criterios)
  const faixas = itens.filter(([c]) => c in ref.tabela.faixas)
  const outrosTestes = itens.filter(([c, m]) => m.tipo === 'teste' && !(c in ref.tabela.desempenho.criterios) && !(c in ref.tabela.saude.criterios))

  const valor = (it: ItemProcessado | undefined, m: ItemCatalogo) =>
    it?.valor != null ? `${numero(it.valor, m.casas_decimais)}${m.unidade ? ` ${m.unidade}` : ''}`
      : it?.status === 'nao_realizado' ? 'Não realizado' : it?.status === 'indisponivel' ? 'Indisponível' : '—'
  const variacao = (c: string, m: ItemCatalogo) => {
    const a = anterior?.processada?.itens[c]?.valor
    const b = p.itens[c]?.valor
    if (a == null || b == null) return '—'
    const d = Math.round((b - a) * 10 ** m.casas_decimais) / 10 ** m.casas_decimais
    return `${numero(a, m.casas_decimais)} (${d > 0 ? '+' : ''}${numero(d, m.casas_decimais)})`
  }

  const Th = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => <th className={`px-3 py-2 text-left font-semibold ${className}`}>{children}</th>
  // `rotulo`: nome da coluna mostrado na célula quando, no celular, a tabela vira cartões (.tabela-movel).
  const Td = ({ children, className = '', rotulo }: { children: React.ReactNode; className?: string; rotulo?: string }) => <td data-rotulo={rotulo} className={`px-3 py-2 align-middle ${className}`}>{children}</td>
  const tabela = 'tabela-movel quebra-evitar mt-2 w-full border-collapse rounded-lg ring-1 ring-borda'
  const anteriorRotulo = anterior ? `Anterior (${data(anterior.avaliacao.data_avaliacao)})` : ''
  const cab = 'bg-elevada text-[10.5px] uppercase tracking-[0.08em] text-tinta-fraca [print-color-adjust:exact]'

  return (
    <div className="animar-entrada">
      <div className="sem-impressao mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link to={`/avaliacoes/${av.id}`} className="inline-flex items-center gap-1 text-sm text-tinta-suave hover:text-tinta movel:-ml-1 movel:min-h-10 movel:pl-1 movel:pr-2"><ArrowLeft className="size-4" />Voltar à avaliação</Link>
        <div className="flex flex-wrap gap-2 movel:[&>*]:flex-1">
          <Botao variante="secundario" icone={<Download className="size-4" />} onClick={baixarPdf} carregando={baixando} disabled={!online || pendenteSync}
            title={!online ? 'Disponível com internet' : pendenteSync ? 'Aguarde a sincronização' : undefined}>Baixar PDF</Botao>
          <Botao icone={<Printer className="size-4" />} onClick={() => window.print()}>Imprimir</Botao>
        </div>
      </div>
      {(pendenteSync || !online) && (
        <Alerta className="sem-impressao mb-4" tom="info">
          {pendenteSync ? 'Esta avaliação ainda não foi enviada ao servidor; o PDF ficará disponível após a sincronização.' : 'Sem internet: o PDF do servidor está indisponível.'}
          {' '}Você pode usar <b>Imprimir</b> → “Salvar como PDF”, que funciona offline.
        </Alerta>
      )}

      <article className="folha mx-auto max-w-[210mm] rounded-2xl bg-superficie p-6 text-[13px] text-tinta shadow-cartao sm:p-10 movel:-mx-1 movel:px-4 movel:py-5 movel:text-sm">
        <header className="flex items-center justify-between gap-4 border-b border-borda pb-5 movel:flex-col movel:items-start movel:gap-3">
          <div className="flex items-center gap-3">
            <Logo className="size-10 [print-color-adjust:exact]" />
            <div>
              <p className="text-lg font-bold leading-tight tracking-[-0.03em]">FitScore</p>
              <p className="text-xs text-tinta-fraca">Relatório individual de avaliação física</p>
            </div>
          </div>
          <div className="text-right text-xs text-tinta-suave movel:text-left">
            <p>Avaliação de <b className="num text-tinta">{data(av.data_avaliacao)}</b></p>
            <p className="mt-0.5 text-tinta-fraca">{ref.tabela.titulo}</p>
          </div>
        </header>

        <section className="quebra-evitar mt-5 grid gap-x-6 gap-y-2 sm:grid-cols-3 print:grid-cols-3">
          {([
            [escolar ? 'Aluno(a)' : 'Pessoa avaliada', aluno.nome, 'sm:col-span-2 print:col-span-2'],
            ['Sexo', aluno.sexo === 'F' ? 'Feminino' : 'Masculino'],
            ['Data de nascimento', data(aluno.data_nascimento)],
            ['Idade na avaliação', `${p.idade} anos`],
            [escolar ? 'Série / turma' : 'Grupo', [av.serie_na_avaliacao ?? aluno.serie, av.turma_na_avaliacao ?? aluno.turma].filter(Boolean).join(' ') || '—'],
            [escolar ? 'Instituição' : 'Organização', instituicao?.nome ?? '—', 'sm:col-span-3 print:col-span-3'],
            ['Horário', av.horario ?? '—'],
            ['Temperatura', av.temperatura_c != null ? `${numero(av.temperatura_c, 1)} °C` : '—'],
            ['Local', av.local ?? '—'],
          ] as [string, string, string?][]).map(([k, v, cls]) => (
            <div key={k} className={cls}>
              <p className="text-[11px] font-medium uppercase tracking-wide text-tinta-fraca">{k}</p>
              <p className="font-medium">{v}</p>
            </div>
          ))}
        </section>

        {classifica(ref) && !p.faixa_etaria_coberta && (
          <p className="mt-4 rounded-lg bg-aviso/[0.08] p-3 text-aviso [print-color-adjust:exact]">
            Idade fora da faixa do protocolo ({ref.tabela.faixa_etaria.min}–{ref.tabela.faixa_etaria.max} anos): resultados sem classificação.
          </p>
        )}

        <section className="quebra-evitar mt-6"><h2 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-tinta before:h-3 before:w-[3px] before:rounded-full before:bg-marca before:[print-color-adjust:exact]">Medidas corporais e índices</h2>
        <table className={`${tabela} overflow-hidden`}>
          <thead className={cab}><tr><Th>Medida</Th><Th>Resultado</Th>{anterior && <Th>Anterior ({data(anterior.avaliacao.data_avaliacao)})</Th>}</tr></thead>
          <tbody className="divide-y divide-borda">
            {medidas.map(([c, m]) => (
              <tr key={c}>
                <Td>{m.nome}</Td>
                <Td rotulo="Resultado" className="num font-medium">{valor(p.itens[c], m)}{p.itens[c]?.faixa && p.itens[c].faixa!.status !== 'nao_aplicavel' && <span className="ml-2 inline-block align-middle [print-color-adjust:exact] movel:mt-1 movel:max-w-full">{/* no celular o selo desce sob o valor */}<ChipFaixa faixa={p.itens[c].faixa} /></span>}</Td>
                {anterior && <Td rotulo={anteriorRotulo} className="num text-tinta-suave">{variacao(c, m)}</Td>}
              </tr>
            ))}
          </tbody>
        </table>
        {faixas.length > 0 && (
          <p className="mt-1.5 text-[11px] text-tinta-fraca">
            Classificação por faixas: {faixas.map(([c]) => `${ref.catalogo.itens[c].nome} — ${ref.tabela.faixas[c].fonte}`).join('; ')}. Pontos de corte de triagem, não diagnóstico.
          </p>
        )}
        </section>

        {saude.length > 0 && (<>
        <section className="quebra-evitar mt-6"><h2 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-tinta before:h-3 before:w-[3px] before:rounded-full before:bg-marca before:[print-color-adjust:exact]">Aptidão física relacionada à saúde</h2>
        <table className={tabela}>
          <thead className={cab}><tr><Th>Critério</Th><Th>Resultado</Th><Th>Ponto de corte</Th><Th>Classificação</Th>{anterior && <Th>Anterior</Th>}</tr></thead>
          <tbody className="divide-y divide-borda">
            {saude.map(([c, m]) => {
              const it = p.itens[c]
              const s = it?.saude
              return (
                <tr key={c}>
                  <Td>{ref.tabela.saude.criterios[c].nome}</Td>
                  <Td rotulo="Resultado" className="num font-medium">{valor(it, m)}</Td>
                  <Td rotulo="Ponto de corte" className="num text-tinta-suave">{s?.corte !== undefined ? `${s.risco_quando === 'acima' ? 'risco >' : 'risco <'} ${numero(s.corte, m.casas_decimais)}` : '—'}</Td>
                  <Td rotulo="Classificação" className="[print-color-adjust:exact]">{s && s.status !== 'nao_aplicavel' ? <ChipSaude status={s.status} /> : '—'}</Td>
                  {anterior && <Td rotulo={anteriorRotulo} className="num text-tinta-suave">{variacao(c, m)}</Td>}
                </tr>
              )
            })}
          </tbody>
        </table></section>

        </>)}

        {desempenho.length > 0 && (<>
        <section className="quebra-evitar mt-6"><h2 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-tinta before:h-3 before:w-[3px] before:rounded-full before:bg-marca before:[print-color-adjust:exact]">Desempenho motor</h2>
        <table className={tabela}>
          <thead className={cab}><tr><Th>Teste</Th><Th>Capacidade</Th><Th>Resultado</Th><Th>Classificação</Th>{anterior && <Th>Anterior</Th>}</tr></thead>
          <tbody className="divide-y divide-borda">
            {desempenho.map(([c, m]) => {
              const it = p.itens[c]
              return (
                <tr key={c}>
                  <Td>{m.nome}{m.sentido === 'menor_melhor' && <span className="block text-[11px] text-tinta-fraca movel:font-normal">menor tempo é melhor</span>}</Td>
                  <Td rotulo="Capacidade" className="text-tinta-suave">{m.capacidade}</Td>
                  <Td rotulo="Resultado" className="num font-medium">{valor(it, m)}</Td>
                  <Td rotulo="Classificação" className="[print-color-adjust:exact]">{it?.desempenho && it.desempenho.status !== 'nao_aplicavel' ? <ChipDesempenho status={it.desempenho.status} /> : '—'}</Td>
                  {anterior && <Td rotulo={anteriorRotulo} className="num text-tinta-suave">{variacao(c, m)}</Td>}
                </tr>
              )
            })}
          </tbody>
        </table></section>

        </>)}

        {outrosTestes.length > 0 && (
          <section className="quebra-evitar mt-6"><h2 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-tinta before:h-3 before:w-[3px] before:rounded-full before:bg-marca before:[print-color-adjust:exact]">Testes físicos</h2>
          <table className={tabela}>
            <thead className={cab}><tr><Th>Teste</Th><Th>Capacidade</Th><Th>Resultado</Th>{anterior && <Th>Anterior</Th>}</tr></thead>
            <tbody className="divide-y divide-borda">
              {outrosTestes.map(([c, m]) => (
                <tr key={c}>
                  <Td>{m.nome}{m.sentido === 'menor_melhor' && <span className="block text-[11px] text-tinta-fraca movel:font-normal">menor tempo é melhor</span>}</Td>
                  <Td rotulo="Capacidade" className="text-tinta-suave">{m.capacidade}</Td>
                  <Td rotulo="Resultado" className="num font-medium">{valor(p.itens[c], m)}</Td>
                  {anterior && <Td rotulo={anteriorRotulo} className="num text-tinta-suave">{variacao(c, m)}</Td>}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11px] text-tinta-fraca">Sem tabela de referência neste protocolo: acompanhe a evolução comparando com as avaliações anteriores.</p>
          </section>
        )}

        {(saude.length > 0 || desempenho.length > 0) && (
        <section className="quebra-evitar mt-6 grid gap-4 sm:grid-cols-2 print:grid-cols-2">
          <div className="rounded-xl bg-elevada p-4 [print-color-adjust:exact]">
            <p className="font-semibold">Como ler a saúde</p>
            <p className="mt-1 text-tinta-suave"><b>Zona saudável</b>: resultado dentro do critério para idade e sexo. <b>Zona de risco</b>: indica atenção e possível necessidade de intervenção — não é diagnóstico.</p>
          </div>
          <div className="rounded-xl bg-elevada p-4 [print-color-adjust:exact]">
            <p className="font-semibold">Como ler o desempenho</p>
            <ul className="mt-1 space-y-0.5 text-tinta-suave">
              {ref.tabela.desempenho.categorias.map(cat => (
                <li key={cat.codigo} className="flex items-center gap-2"><EscalaMini status={cat.codigo} />{ROTULO_DESEMPENHO[cat.codigo]} <span className="text-tinta-fraca">({cat.percentil})</span></li>
              ))}
            </ul>
          </div>
        </section>
        )}

        {av.observacoes && <p className="mt-4"><b>Observações:</b> {av.observacoes}</p>}
        {Object.keys(av.nao_realizados).length > 0 && (
          <p className="mt-2 text-tinta-suave"><b>Não realizados:</b> {Object.entries(av.nao_realizados).map(([c, mo]) => `${ref.catalogo.itens[c]?.nome ?? c}${mo ? ` (${mo})` : ''}`).join('; ')}.</p>
        )}

        <footer className="mt-6 border-t border-borda pt-3 text-[11px] leading-relaxed text-tinta-fraca">
          Protocolo: {ref.tabela.titulo} — {ref.tabela.versao}. Fonte: {ref.tabela.fonte.citacao}. Classificação calculada com a idade na data da avaliação.
          {' '}{p.idade < 18
            ? 'Documento com dados pessoais de criança/adolescente: compartilhe apenas com o(a) avaliado(a), responsáveis e equipe responsável (LGPD).'
            : 'Documento com dados pessoais: compartilhe apenas com a pessoa avaliada e a equipe responsável (LGPD).'}
          <span className="float-right movel:float-none movel:mt-1 movel:block">Gerado em {new Date().toLocaleDateString('pt-BR')}</span>
        </footer>
      </article>
    </div>
  )
}
