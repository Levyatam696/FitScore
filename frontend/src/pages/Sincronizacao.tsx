import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, CheckCircle2, CloudOff, GitMerge, RefreshCw, Server, Smartphone, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Alerta, Botao, CabecalhoPagina, Cartao, Confirmar, Estatistica, Selo } from '../components/ui'
import { useContagensFila, useEstadoSync, useReferencias } from '../contexto'
import { db } from '../lib/db'
import { dataHora, relativo } from '../lib/formato'
import { achatar } from '../lib/mesclagem'
import { motorSync } from '../lib/sync'
import type { Conflito, EntradaFila } from '../lib/tipos'

const ENTIDADE = { instituicao: 'Instituição', aluno: 'Pessoa avaliada', avaliacao: 'Avaliação' } as const

const CAMPOS: Record<string, string> = {
  nome: 'Nome', sexo: 'Sexo', data_nascimento: 'Nascimento', serie: 'Série', turma: 'Turma', turno: 'Turno', matricula: 'Matrícula',
  possui_deficiencia: 'Possui deficiência', deficiencia_descricao: 'Deficiência', praticas_esportivas: 'Práticas esportivas',
  observacoes: 'Observações', ativo: 'Ativo', instituicao_id: 'Instituição', tipo: 'Tipo', rede: 'Rede', cidade: 'Cidade', uf: 'UF',
  codigo: 'Código', endereco: 'Endereço', cep: 'CEP', responsavel: 'Responsável', telefone: 'Telefone', email_contato: 'E-mail de contato',
  data_avaliacao: 'Data', horario: 'Horário', temperatura_c: 'Temperatura', local: 'Local', excluido_em: 'Excluído em',
}

function mostrar(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não'
  if (typeof v === 'number') return v.toLocaleString('pt-BR')
  if (typeof v === 'string') return v
  return JSON.stringify(v)
}

export default function Sincronizacao() {
  const est = useEstadoSync()
  const cont = useContagensFila()
  const fila = useLiveQuery(() => db.fila.orderBy('ordem').toArray(), [], [] as EntradaFila[])
  const conflitos = useLiveQuery(() => db.conflitos.toArray(), [], [] as Conflito[])
  const [descartando, setDescartando] = useState<EntradaFila | null>(null)

  const erros = fila.filter(f => f.estado === 'erro')
  const pendentes = fila.filter(f => f.estado === 'pendente')

  return (
    <div className="animar-entrada mx-auto max-w-4xl">
      <CabecalhoPagina titulo="Sincronização"
        subtitulo="Tudo o que você registra fica salvo primeiro neste aparelho e é enviado ao servidor automaticamente quando há internet."
        acoes={<Botao icone={<RefreshCw className={est.executando ? 'size-4 animate-spin' : 'size-4'} />} disabled={!est.online || est.executando}
          onClick={() => motorSync.sincronizar().then(() => toast.success('Sincronização concluída.'))}>Sincronizar agora</Botao>} />

      {!est.online && <Alerta tom="info" className="mb-4" titulo="Você está offline">Continue registrando normalmente. As alterações serão enviadas quando a conexão voltar.</Alerta>}
      {est.precisaLogin && <Alerta tom="aviso" className="mb-4" titulo="Sessão expirada">Entre novamente (aviso no topo da tela) para enviar as alterações. Nada foi perdido.</Alerta>}
      {est.ultimoErro && est.online && !est.precisaLogin && <Alerta tom="aviso" className="mb-4" titulo="Última tentativa falhou">{est.ultimoErro}</Alerta>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Estatistica rotulo="Aguardando envio" valor={cont.pendentes} icone={est.online ? <RefreshCw className="size-[18px]" /> : <CloudOff className="size-[18px]" />} detalhe={`Última sincronização: ${relativo(est.ultimaSync)}`} />
        <Estatistica rotulo="Conflitos" valor={cont.conflitos} tom="ambar" icone={<GitMerge className="size-[18px]" />} detalhe="precisam da sua decisão" />
        <Estatistica rotulo="Recusadas pelo servidor" valor={cont.erros} tom="rosa" icone={<AlertTriangle className="size-[18px]" />} detalhe="corrija ou descarte" />
      </div>

      {conflitos.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Conflitos</h2>
          <p className="text-sm text-tinta-suave">Outra pessoa alterou os mesmos campos no servidor enquanto você editava. Escolha qual versão manter.</p>
          <div className="mt-4 space-y-4">{conflitos.map(c => <CartaoConflito key={c.chave} c={c} />)}</div>
        </section>
      )}

      {erros.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Recusadas pelo servidor</h2>
          <p className="text-sm text-tinta-suave">Abra o registro e corrija o dado indicado (a correção substitui o envio recusado), ou descarte a alteração para voltar à versão do servidor.</p>
          <ul className="mt-4 space-y-3">
            {erros.map(e => (
              <Cartao key={e.ordem} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{e.rotulo} <Selo className="ml-1">{ENTIDADE[e.entidade]}</Selo></p>
                  <p className="mt-1 text-sm text-perigo">{e.erro}</p>
                </div>
                <Botao variante="secundario" tamanho="sm" icone={<Trash2 className="size-4" />} onClick={() => setDescartando(e)}>Descartar</Botao>
              </Cartao>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Fila de envio</h2>
        {pendentes.length ? (
          <Cartao className="mt-3 divide-y divide-borda">
            {pendentes.map(e => (
              <div key={e.ordem} className="flex items-center gap-3 px-4 py-3 text-sm movel:flex-wrap movel:gap-y-1.5">
                <CloudOff className="size-4 shrink-0 text-tinta-fraca" />
                <span className="min-w-0 flex-1 truncate">{e.operacao === 'excluir' ? 'Excluir: ' : ''}{e.rotulo}</span>
                <Selo>{ENTIDADE[e.entidade]}</Selo>
                <span className="hidden text-xs text-tinta-fraca sm:inline">{dataHora(e.criado_em)}</span>
                {e.tentativas > 0 && <span className="text-xs text-aviso">{e.tentativas} tentativa(s)</span>}
              </div>
            ))}
          </Cartao>
        ) : (
          <Cartao className="mt-3 flex items-center gap-3 p-4 text-sm text-tinta-suave"><CheckCircle2 className="size-5 text-sucesso" />Nada aguardando envio.</Cartao>
        )}
      </section>

      <Confirmar aberto={!!descartando} aoFechar={() => setDescartando(null)} perigo titulo="Descartar alteração?" textoConfirmar="Descartar"
        mensagem={<>A alteração em <b>{descartando?.rotulo}</b> será perdida e o registro volta à última versão recebida do servidor (ou é removido, se nunca foi enviado).</>}
        aoConfirmar={async () => { await motorSync.descartar(descartando!.ordem!); setDescartando(null); toast.success('Alteração descartada.') }} />
    </div>
  )
}

function CartaoConflito({ c }: { c: Conflito }) {
  const ref = useReferencias()
  const [ocupado, setOcupado] = useState(false)
  const local = achatar(c.local)
  const servidor = achatar(c.servidor)
  const nomeCampo = (k: string) => {
    if (k.startsWith('resultados.')) return ref.catalogo.itens[k.slice(11)]?.nome ?? k
    if (k.startsWith('nao_realizados.')) return `Não realizado: ${ref.catalogo.itens[k.slice(15)]?.nome ?? k}`
    return CAMPOS[k] ?? k
  }
  const resolver = async (e: 'minha' | 'servidor') => {
    setOcupado(true)
    try {
      await motorSync.resolverConflito(c.chave, e)
      toast.success(e === 'minha' ? 'Sua versão será enviada.' : 'Versão do servidor mantida.')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <Cartao className="overflow-hidden">
      <div className="border-b border-borda bg-aviso/[0.08] px-4 py-3">
        <p className="font-medium">{c.rotulo} <Selo tom="aviso" className="ml-1">{ENTIDADE[c.entidade]}</Selo></p>
        <p className="text-[13px] text-tinta-suave">{c.mensagem}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="tabela-movel w-full min-w-[480px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-tinta-fraca">
            <tr>
              <th className="px-4 py-2 font-medium">Campo</th>
              <th className="px-4 py-2 font-medium"><span className="inline-flex items-center gap-1"><Smartphone className="size-3.5" />Neste aparelho</span></th>
              <th className="px-4 py-2 font-medium"><span className="inline-flex items-center gap-1"><Server className="size-3.5" />No servidor</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borda">
            {c.campos.map(k => (
              <tr key={k}>
                <td className="px-4 py-2 font-medium">{nomeCampo(k)}</td>
                <td data-rotulo="Neste aparelho" className="px-4 py-2">{mostrar(local[k])}</td>
                <td data-rotulo="No servidor" className="px-4 py-2">{mostrar(servidor[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-borda bg-elevada/60 px-4 py-3 movel:[&>*]:flex-1">
        <Botao variante="secundario" tamanho="sm" carregando={ocupado} onClick={() => resolver('servidor')}>Manter a do servidor</Botao>
        <Botao tamanho="sm" carregando={ocupado} onClick={() => resolver('minha')}>Manter a minha</Botao>
      </div>
    </Cartao>
  )
}
