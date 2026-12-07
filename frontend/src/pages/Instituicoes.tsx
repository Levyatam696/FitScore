import { Building2, MapPin, Pencil, Plus, Trash2, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { AreaTexto, Botao, CabecalhoPagina, Campo, Carregando, Cartao, Confirmar, Dialogo, Selecao, Selo, Vazio } from '../components/ui'
import { useAlunos, useInstituicoes } from '../lib/dados'
import { plural, TIPOS_INSTITUICAO as TIPOS } from '../lib/formato'
import { excluir, salvar } from '../lib/repo'
import type { Instituicao } from '../lib/tipos'
import { novoId } from '../lib/uuid'

const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const REDES = { publica: 'Pública', privada: 'Privada', outra: 'Outra' } as const

function nova(): Instituicao {
  return {
    id: novoId(), versao: null, nome: '', codigo: null, tipo: 'escola', rede: null, endereco: null, cep: null, cidade: null,
    uf: null, responsavel: null, telefone: null, email_contato: null, observacoes: null,
  }
}

/** Mesmas regras do servidor (schemas.InstituicaoIn); validar aqui evita erro na sincronização. */
function validar(f: Instituicao): Record<string, string> {
  const erros: Record<string, string> = {}
  const nome = f.nome.trim()
  if (nome.length < 2) erros.nome = 'Informe o nome.'
  if (f.codigo?.trim() && !/^[A-Za-z0-9][A-Za-z0-9.\-/]{0,19}$/.test(f.codigo.trim())) erros.codigo = 'Use letras, números, ponto, hífen ou barra (até 20).'
  if (f.cep?.trim() && !/^\d{8}$/.test(f.cep.replace(/[.\-\s]/g, ''))) erros.cep = 'CEP deve ter 8 dígitos.'
  if (f.telefone?.trim() && (!/^\+?[\d\s()-]{8,20}$/.test(f.telefone.trim()) || f.telefone.replace(/\D/g, '').length < 8)) erros.telefone = 'Telefone inválido.'
  if (f.email_contato?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email_contato.trim())) erros.email_contato = 'E-mail inválido.'
  if (f.responsavel?.trim() && f.responsavel.trim().length < 3) erros.responsavel = 'Informe o nome completo.'
  return erros
}

function formatarCep(v: string | null | undefined): string | null {
  const d = (v ?? '').replace(/\D/g, '')
  return d ? (d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : v!.trim()) : null
}

export default function Instituicoes() {
  const insts = useInstituicoes()
  const alunos = useAlunos()
  const [params, setParams] = useSearchParams()
  const [editando, setEditando] = useState<Instituicao | null>(null)
  const [removendo, setRemovendo] = useState<Instituicao | null>(null)

  useEffect(() => {
    if (params.get('nova')) {
      setEditando(nova())
      setParams({}, { replace: true })
    }
  }, [params, setParams])

  if (!insts || !alunos) return <Carregando />
  const contagem = (id: string) => alunos.filter(a => a.instituicao_id === id).length

  return (
    <div className="animar-entrada">
      <CabecalhoPagina titulo="Instituições e organizações" subtitulo="Escolas, academias, clubes, clínicas, equipes ou uso pessoal: onde as avaliações acontecem"
        acoes={<Botao icone={<Plus className="size-4" />} onClick={() => setEditando(nova())}>Nova instituição</Botao>} />
      {insts.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {insts.map(i => (
            <Cartao key={i.id} className="flex flex-col p-5">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-marca/10 text-marca-texto"><Building2 className="size-5" /></span>
                <div className="min-w-0">
                  <p className="font-semibold leading-snug">{i.nome}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <Selo tom="marca">{TIPOS[i.tipo]}</Selo>
                    {i.rede && <Selo>{REDES[i.rede]}</Selo>}
                    {i.codigo && <Selo>Código {i.codigo}</Selo>}
                  </div>
                </div>
              </div>
              {(i.endereco || i.cidade || i.uf) && <p className="mt-3 flex items-center gap-1.5 text-sm text-tinta-suave"><MapPin className="size-3.5 shrink-0" />{[i.endereco, [i.cidade, i.uf].filter(Boolean).join(' – ')].filter(Boolean).join(', ')}</p>}
              {i.responsavel && <p className="mt-1 flex items-center gap-1.5 text-sm text-tinta-suave"><UserRound className="size-3.5 shrink-0" />{i.responsavel}</p>}
              <p className="mt-1 text-sm text-tinta-suave">{plural(contagem(i.id), i.tipo === 'escola' ? 'aluno' : 'pessoa avaliada', i.tipo === 'escola' ? 'alunos' : 'pessoas avaliadas')}</p>
              <div className="mt-auto flex gap-2 pt-4">
                <Botao variante="secundario" tamanho="sm" icone={<Pencil className="size-3.5" />} onClick={() => setEditando(i)}>Editar</Botao>
                <Botao variante="fantasma" tamanho="sm" icone={<Trash2 className="size-3.5" />} onClick={() => setRemovendo(i)}
                  disabled={contagem(i.id) > 0} title={contagem(i.id) ? 'Transfira ou exclua as pessoas cadastradas antes' : undefined}>Excluir</Botao>
              </div>
            </Cartao>
          ))}
        </div>
      ) : (
        <Cartao><Vazio icone={<Building2 className="size-6" />} titulo="Nenhuma instituição ou organização"
          descricao="Cadastre a escola, academia, clube, clínica, equipe — ou uma organização de uso pessoal — em que você aplica as avaliações."
          acao={<Botao icone={<Plus className="size-4" />} onClick={() => setEditando(nova())}>Nova instituição</Botao>} /></Cartao>
      )}

      {editando && <FormInstituicao inicial={editando} outras={insts} aoFechar={() => setEditando(null)} />}
      <Confirmar aberto={!!removendo} aoFechar={() => setRemovendo(null)} perigo titulo="Excluir instituição?" textoConfirmar="Excluir"
        mensagem={<>A instituição <b>{removendo?.nome}</b> será removida.</>}
        aoConfirmar={async () => { await excluir('instituicao', removendo!.id, removendo!.nome); toast.success('Instituição excluída.'); setRemovendo(null) }} />
    </div>
  )
}

function FormInstituicao({ inicial, outras, aoFechar }: { inicial: Instituicao; outras: Instituicao[]; aoFechar: () => void }) {
  const [f, setF] = useState(inicial)
  const [erros, setErros] = useState<Record<string, string>>({})
  const [enviando, setEnviando] = useState(false)
  const txt = (s: string | null | undefined) => (s?.trim() ? s.trim().replace(/\s+/g, ' ') : null)
  const definir = (campo: keyof Instituicao, valor: string) => {
    setF({ ...f, [campo]: valor })
    setErros(({ [campo]: _, ...resto }) => resto)
  }

  async function enviar() {
    const nome = f.nome.trim().replace(/\s+/g, ' ')
    const encontrados = validar(f)
    const codigo = f.codigo?.trim().toUpperCase()
    if (codigo && outras.some(o => o.id !== f.id && o.codigo?.toUpperCase() === codigo)) {
      encontrados.codigo = 'Já existe outra instituição com este código.'
    }
    if (Object.keys(encontrados).length) { setErros(encontrados); return }
    setEnviando(true)
    try {
      await salvar('instituicao', {
        ...f, nome, codigo: txt(f.codigo)?.toUpperCase() ?? null, endereco: txt(f.endereco), cep: formatarCep(f.cep),
        cidade: txt(f.cidade), responsavel: txt(f.responsavel), telefone: txt(f.telefone),
        email_contato: txt(f.email_contato)?.toLowerCase() ?? null, observacoes: txt(f.observacoes),
      }, nome)
      toast.success(inicial.versao === null && !inicial.nome ? 'Instituição cadastrada.' : 'Instituição atualizada.')
      aoFechar()
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialogo aberto aoFechar={aoFechar} titulo={inicial.nome ? 'Editar instituição' : 'Nova instituição'} acoes={<>
      <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
      <Botao onClick={enviar} carregando={enviando}>Salvar</Botao>
    </>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); void enviar() }}>
        <Campo className="sm:col-span-2" rotulo="Nome *" value={f.nome} onChange={e => definir('nome', e.target.value)} erro={erros.nome} maxLength={160} autoFocus />
        <Campo rotulo="Código (ex.: INEP)" value={f.codigo ?? ''} onChange={e => definir('codigo', e.target.value)} erro={erros.codigo} maxLength={20} />
        <Selecao rotulo="Tipo" value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value as Instituicao['tipo'] })}>
          {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Selecao>
        <Selecao rotulo="Rede" value={f.rede ?? ''} onChange={e => setF({ ...f, rede: (e.target.value || null) as Instituicao['rede'] })}>
          <option value="">Não informada</option>
          {Object.entries(REDES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Selecao>
        <Campo className="sm:col-span-2" rotulo="Endereço" placeholder="Rua, número, bairro" value={f.endereco ?? ''} onChange={e => definir('endereco', e.target.value)} maxLength={200} />
        <Campo rotulo="CEP" inputMode="numeric" value={f.cep ?? ''} onChange={e => definir('cep', e.target.value)} erro={erros.cep} maxLength={9} />
        <Campo rotulo="Cidade" value={f.cidade ?? ''} onChange={e => definir('cidade', e.target.value)} maxLength={100} />
        <Selecao rotulo="UF" value={f.uf ?? ''} onChange={e => setF({ ...f, uf: e.target.value || null })}>
          <option value="">—</option>
          {UFS.map(u => <option key={u}>{u}</option>)}
        </Selecao>
        <Campo rotulo="Responsável" value={f.responsavel ?? ''} onChange={e => definir('responsavel', e.target.value)} erro={erros.responsavel} maxLength={160} />
        <Campo rotulo="Telefone" type="tel" value={f.telefone ?? ''} onChange={e => definir('telefone', e.target.value)} erro={erros.telefone} maxLength={20} />
        <Campo rotulo="E-mail de contato" type="email" value={f.email_contato ?? ''} onChange={e => definir('email_contato', e.target.value)} erro={erros.email_contato} maxLength={254} />
        <AreaTexto className="sm:col-span-2" rotulo="Observações" value={f.observacoes ?? ''} onChange={e => setF({ ...f, observacoes: e.target.value })} maxLength={1000} />
        <button type="submit" hidden />
      </form>
    </Dialogo>
  )
}
