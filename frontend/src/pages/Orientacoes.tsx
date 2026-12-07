import { Accessibility, ExternalLink, PlayCircle } from 'lucide-react'
import { useState } from 'react'
import { CabecalhoPagina, Cartao, Selecao, Selo } from '../components/ui'
import { useReferencias } from '../contexto'
import { etapasDeAplicacao, protocolo } from '../lib/referencia'

/** RF39 — orientações sobre ordem e aplicação dos testes de cada protocolo (PROESP-Br: conforme o manual). */
export default function Orientacoes() {
  const refs = useReferencias()
  const [protocoloId, setProtocoloId] = useState(refs.padrao)
  const ref = protocolo(refs, protocoloId)
  const etapas = etapasDeAplicacao(ref)
  const ordem = ref.catalogo.ordem_aplicacao
  const ehProesp = ref.tabela.id === refs.padrao

  return (
    <div className="animar-entrada mx-auto max-w-4xl">
      <CabecalhoPagina titulo="Orientações de aplicação" subtitulo={`${ordem.introducao} (${ordem.fonte})`} />
      <Selecao aria-label="Protocolo" className="mb-6 sm:w-96" value={ref.tabela.id} onChange={e => setProtocoloId(e.target.value)}>
        {Object.values(refs.protocolos).map(r => <option key={r.tabela.id} value={r.tabela.id}>{r.tabela.titulo}</option>)}
      </Selecao>

      <ol className="relative space-y-6 before:absolute before:bottom-4 before:left-[19px] before:top-4 before:w-px before:bg-borda">
        {etapas.map(e => (
          <li key={e.dia} className="relative pl-14">
            <span className="absolute left-0 top-0 grid size-10 place-items-center rounded-full bg-marca text-sm font-bold text-white ring-4 ring-fundo">{e.dia}º</span>
            <h2 className="pt-1.5 text-lg font-semibold">{e.rotulo ?? `${e.dia}º dia`}</h2>
            <div className="mt-3 space-y-3">
              {e.itens.map(c => {
                const m = ref.catalogo.itens[c]
                return (
                  <Cartao key={c} className="p-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold">{m.nome}</h3>
                      {m.capacidade && <Selo tom="marca">{m.capacidade}</Selo>}
                      {m.origem === 'fitscore' && <Selo>sem procedimento padronizado</Selo>}
                    </div>
                    <dl className="mt-3 space-y-2 text-sm">
                      {m.material && <div><dt className="inline font-medium">Material: </dt><dd className="inline text-tinta-suave">{m.material}</dd></div>}
                      {m.procedimento && <div><dt className="inline font-medium">Procedimento: </dt><dd className="inline text-tinta-suave">{m.procedimento}</dd></div>}
                      {m.anotacao && <div><dt className="inline font-medium">Anotação: </dt><dd className="inline text-tinta-suave">{m.anotacao}</dd></div>}
                    </dl>
                    {m.video && (
                      <a href={m.video} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-marca-texto hover:underline">
                        <PlayCircle className="size-4" />Vídeo demonstrativo (PROESP-Br)<ExternalLink className="size-3" />
                      </a>
                    )}
                  </Cartao>
                )
              })}
            </div>
          </li>
        ))}
      </ol>

      {ehProesp && <Cartao className="mt-8 p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Accessibility className="size-5 text-marca-texto" />
          <h2 className="text-base font-semibold">Estudantes com deficiência</h2>
        </div>
        <p className="mt-2 text-sm text-tinta-suave">
          O Manual PROESP-Br (seção 9.2) indica os trabalhos abaixo para adaptar os testes e o ambiente escolar à participação de estudantes com deficiência visual e com síndrome de Down:
        </p>
        <ul className="mt-3 space-y-1.5 text-sm">
          <li><a className="inline-flex items-center gap-1 font-medium text-marca-texto hover:underline" href="https://lume.ufrgs.br/handle/10183/87568" target="_blank" rel="noreferrer">Diehl (2013) — bateria de aptidão física para crianças e jovens com deficiência visual<ExternalLink className="size-3" /></a></li>
          <li><a className="inline-flex items-center gap-1 font-medium text-marca-texto hover:underline" href="https://lume.ufrgs.br/handle/10183/15289" target="_blank" rel="noreferrer">Marques (2008) — estilo de vida de pessoas com síndrome de Down e normas para avaliação da aptidão física<ExternalLink className="size-3" /></a></li>
        </ul>
      </Cartao>}

      <p className="mt-6 text-xs text-tinta-fraca">
        {ehProesp
          ? <>Fonte: {ref.tabela.fonte.citacao}. Vídeos e links abrem sites externos e precisam de internet.</>
          : <>Os procedimentos, materiais e vídeos dos testes do PROESP-Br vêm do manual (Gaya et al., 2021). Os itens marcados como “sem procedimento padronizado” foram incluídos para o público geral: registre-os conforme o protocolo que você adota e descreva-o nas observações da avaliação.</>}
      </p>
    </div>
  )
}
