import { Database, Download, HardDriveDownload, Table2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Alerta, Botao, CabecalhoPagina, Carregando, Cartao, Selo } from '../../components/ui'
import { useReferencia } from '../../contexto'
import { api, ErroRede } from '../../lib/api'
import { dataHora } from '../../lib/formato'

interface InfoSistema {
  ambiente: string
  banco: string
  referencia: { tabela: string; titulo: string; versao: string; hash: string; disponiveis: string[]; notas_de_transcricao: string[]; erro_ultima_recarga: string | null }
  backups: { arquivo: string; tamanho_bytes: number; criado_em: string }[]
}

export default function AdminSistema() {
  const [info, setInfo] = useState<InfoSistema | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [fazendoBackup, setFazendoBackup] = useState(false)
  const refLocal = useReferencia()

  const carregar = useCallback(() => {
    api.get<InfoSistema>('/api/admin/sistema').then(i => { setInfo(i); setErro(null) })
      .catch(e => setErro(e instanceof ErroRede ? 'Estas informações precisam de conexão com o servidor.' : (e as Error).message))
  }, [])
  useEffect(carregar, [carregar])

  async function backup() {
    setFazendoBackup(true)
    try {
      const r = await api.post<{ arquivo: string }>('/api/admin/backups')
      toast.success(`Cópia criada: ${r.arquivo}`)
      carregar()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setFazendoBackup(false)
    }
  }

  async function exportar() {
    try {
      await api.baixar('/api/exportacao/avaliacoes.csv', `fitscore-avaliacoes-${new Date().toISOString().slice(0, 10)}.csv`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="animar-entrada mx-auto max-w-4xl">
      <CabecalhoPagina titulo="Sistema" subtitulo="Tabelas de referência, cópias de segurança e exportação" />
      {erro && <Alerta tom="aviso" className="mb-4" acao={<Botao tamanho="sm" variante="secundario" onClick={carregar}>Tentar de novo</Botao>}>{erro}</Alerta>}
      {!info && !erro && <Carregando />}
      {info && (
        <div className="space-y-5">
          <Cartao className="p-5 sm:p-6">
            <div className="flex items-center gap-2"><Table2 className="size-5 text-marca-texto" /><h2 className="font-semibold">Tabela de referência ativa</h2></div>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-tinta-fraca">Tabela</dt><dd>{info.referencia.titulo}</dd></div>
              <div><dt className="text-tinta-fraca">Versão</dt><dd>{info.referencia.versao}</dd></div>
              <div><dt className="text-tinta-fraca">Identificador</dt><dd className="font-mono text-[13px]">{info.referencia.tabela}</dd></div>
              <div><dt className="text-tinta-fraca">Hash do conteúdo</dt><dd className="font-mono text-[13px] movel:flex movel:flex-wrap movel:items-center movel:gap-y-1">{info.referencia.hash.slice(0, 16)}…
                {refLocal.versao === info.referencia.hash ? <Selo tom="sucesso" className="ml-2">igual neste aparelho</Selo> : <Selo tom="aviso" className="ml-2">aparelho usa outra cópia</Selo>}</dd></div>
              <div className="sm:col-span-2"><dt className="text-tinta-fraca">Tabelas disponíveis no servidor</dt><dd>{info.referencia.disponiveis.join(', ')}</dd></div>
            </dl>
            {info.referencia.erro_ultima_recarga && (
              <Alerta tom="perigo" className="mt-4" titulo="A última alteração dos arquivos de referência foi rejeitada">
                {info.referencia.erro_ultima_recarga} — o sistema continua usando a última versão válida.
              </Alerta>
            )}
            <p className="mt-4 text-[13px] text-tinta-fraca">
              Para atualizar as tabelas sem reinstalar o aplicativo, edite os arquivos em <code>reference/</code> no servidor seguindo <code>docs/atualizar-tabelas.md</code>.
              O servidor valida e recarrega automaticamente; os aparelhos recebem a nova versão na próxima conexão. <Link to="/referencias" className="text-marca-texto underline">Ver tabelas</Link>
            </p>
          </Cartao>

          <Cartao className="p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2"><Database className="size-5 text-marca-texto" /><h2 className="font-semibold">Cópias de segurança</h2></div>
                <p className="mt-1 text-sm text-tinta-suave">Banco: {info.banco} · ambiente: {info.ambiente}. Cópias automáticas diárias, com verificação de integridade.</p>
              </div>
              <Botao variante="secundario" icone={<HardDriveDownload className="size-4" />} carregando={fazendoBackup} onClick={backup} disabled={info.banco !== 'sqlite'}>Criar cópia agora</Botao>
            </div>
            {info.banco !== 'sqlite' && <Alerta tom="info" className="mt-3">Com PostgreSQL, use o backup do próprio banco (pg_dump). Veja docs/operacao.md.</Alerta>}
            {info.backups.length ? (
              <ul className="mt-4 divide-y divide-borda rounded-xl ring-1 ring-borda">
                {info.backups.map(b => (
                  <li key={b.arquivo} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm movel:flex-col movel:items-start movel:gap-0.5 movel:py-3">
                    <span className="font-mono text-[13px] movel:break-all">{b.arquivo}</span>
                    <span className="text-tinta-fraca">{dataHora(b.criado_em)} · {(b.tamanho_bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-4 text-sm text-tinta-fraca">Nenhuma cópia ainda.</p>}
          </Cartao>

          <Cartao className="p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold">Exportação</h2>
                <p className="mt-1 text-sm text-tinta-suave">Planilha CSV (separador ;) com todas as avaliações, valores e classificações. Contém dados pessoais: armazene com segurança.</p>
              </div>
              <Botao variante="secundario" icone={<Download className="size-4" />} onClick={exportar}>Exportar CSV</Botao>
            </div>
          </Cartao>
        </div>
      )}
    </div>
  )
}
