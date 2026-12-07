import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { AreaTexto, Botao, CabecalhoPagina, Campo, Carregando, Cartao, Interruptor, Selecao } from '../components/ui'
import { hojeIso, idadeEm } from '../lib/calculos'
import { ehEscolar } from '../lib/formato'
import { useAluno, useAlunos, useInstituicoes } from '../lib/dados'
import { salvar } from '../lib/repo'
import type { Aluno, PraticaEsportiva } from '../lib/tipos'
import { novoId } from '../lib/uuid'

type Form = Omit<Aluno, 'praticas_esportivas'> & { praticas_esportivas: PraticaTexto[] }
type PraticaTexto = { modalidade: string; frequencia_semanal: string; duracao_minutos: string; tempo_pratica_meses: string }
type Erros = Partial<Record<string, string>>

const NOME_RE = /^[A-Za-zÀ-ÖØ-öø-ÿ' .-]+$/

function vazio(instituicao_id: string): Form {
  return {
    id: novoId(), versao: null, instituicao_id, nome: '', sexo: '' as never, data_nascimento: '', serie: null, turma: null, turno: null,
    matricula: null, possui_deficiencia: false, deficiencia_descricao: null, praticas_esportivas: [], observacoes: null, ativo: true,
  }
}

const paraTexto = (n: number | null) => (n === null || n === undefined ? '' : String(n))
const inteiro = (s: string) => (s.trim() === '' ? null : Number(s))

function validar(f: Form, outros: Aluno[]): Erros {
  const e: Erros = {}
  // Mesma regra do banco (matrícula única por instituição); conferida aqui com os dados do aparelho.
  const matricula = f.matricula?.trim()
  if (matricula && outros.some(a => a.id !== f.id && a.instituicao_id === f.instituicao_id && a.matricula?.trim() === matricula)) {
    e.matricula = 'Já existe outro cadastro com esta matrícula/código nesta instituição.'
  }
  const nome = f.nome.trim().replace(/\s+/g, ' ')
  if (nome.length < 3) e.nome = 'Informe o nome completo.'
  else if (!NOME_RE.test(nome)) e.nome = 'Use apenas letras, espaços, apóstrofo, ponto ou hífen.'
  if (!f.instituicao_id) e.instituicao_id = 'Selecione a instituição.'
  if (f.sexo !== 'M' && f.sexo !== 'F') e.sexo = 'Selecione o sexo (as tabelas de referência são separadas por sexo).'
  if (!f.data_nascimento) e.data_nascimento = 'Informe a data de nascimento.'
  else if (f.data_nascimento > hojeIso()) e.data_nascimento = 'A data não pode ser futura.'
  else if (Number(f.data_nascimento.slice(0, 4)) < new Date().getFullYear() - 100) e.data_nascimento = 'Data implausível.'
  f.praticas_esportivas.forEach((p, i) => {
    if (p.modalidade.trim().length < 2) e[`p${i}.modalidade`] = 'Informe a modalidade.'
    const faixa = (campo: keyof PraticaTexto, min: number, max: number, rotulo: string) => {
      const v = inteiro(p[campo])
      if (v !== null && (!Number.isInteger(v) || v < min || v > max)) e[`p${i}.${campo}`] = `${rotulo}: inteiro de ${min} a ${max}.`
    }
    faixa('frequencia_semanal', 1, 14, 'Vezes por semana')
    faixa('duracao_minutos', 5, 600, 'Minutos')
    faixa('tempo_pratica_meses', 0, 240, 'Meses')
  })
  return e
}

export default function AlunoForm() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navegar = useNavigate()
  const existente = useAluno(id)
  const instituicoes = useInstituicoes()
  const todosAlunos = useAlunos()
  const [form, setForm] = useState<Form | null>(null)
  const [erros, setErros] = useState<Erros>({})
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    if (form || !instituicoes) return
    if (id) {
      if (existente === undefined) return
      if (existente === null) { setForm(null); return }
      setForm({
        ...existente,
        praticas_esportivas: existente.praticas_esportivas.map(p => ({
          modalidade: p.modalidade, frequencia_semanal: paraTexto(p.frequencia_semanal),
          duracao_minutos: paraTexto(p.duracao_minutos), tempo_pratica_meses: paraTexto(p.tempo_pratica_meses),
        })),
      })
    } else {
      const inst = params.get('inst') ?? (instituicoes.length === 1 ? instituicoes[0].id : '')
      setForm(vazio(inst))
    }
  }, [id, existente, instituicoes, form, params])

  if (id && existente === null) {
    return <Cartao className="p-8 text-center text-tinta-suave">Cadastro não encontrado. <Link className="text-marca-texto underline" to="/alunos">Voltar</Link></Cartao>
  }
  if (!form || !instituicoes) return <Carregando />

  const f = form
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...f, [k]: v })
  const setPratica = (i: number, k: keyof PraticaTexto, v: string) =>
    set('praticas_esportivas', f.praticas_esportivas.map((p, j) => (j === i ? { ...p, [k]: v } : p)))
  const txt = (v: string) => (v.trim() ? v.trim().replace(/\s+/g, ' ') : null)
  const idade = f.data_nascimento && f.data_nascimento <= hojeIso() ? idadeEm(f.data_nascimento, hojeIso()) : null
  // Campos escolares (série, turma, turno, matrícula) só fazem sentido em escola; nas demais organizações o mesmo
  // armazenamento vira "grupo" (turma) e "código" (matrícula).
  const instSel = instituicoes.find(i => i.id === f.instituicao_id)
  const escolar = instSel ? ehEscolar(instSel.tipo) : instituicoes.length > 0 && instituicoes.every(i => ehEscolar(i.tipo))

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    const errs = validar(f, todosAlunos ?? [])
    setErros(errs)
    if (Object.keys(errs).length) {
      toast.error('Confira os campos destacados.')
      return
    }
    setEnviando(true)
    try {
      const praticas: PraticaEsportiva[] = f.praticas_esportivas.map(p => ({
        modalidade: p.modalidade.trim(), frequencia_semanal: inteiro(p.frequencia_semanal),
        duracao_minutos: inteiro(p.duracao_minutos), tempo_pratica_meses: inteiro(p.tempo_pratica_meses),
      }))
      const nome = f.nome.trim().replace(/\s+/g, ' ')
      const registro: Aluno = {
        ...f, nome, praticas_esportivas: praticas,
        serie: txt(f.serie ?? ''), turma: txt(f.turma ?? ''), matricula: txt(f.matricula ?? ''),
        observacoes: txt(f.observacoes ?? ''),
        deficiencia_descricao: f.possui_deficiencia ? txt(f.deficiencia_descricao ?? '') : null,
      }
      await salvar('aluno', registro, nome)
      toast.success(id ? 'Cadastro atualizado.' : 'Pessoa cadastrada.')
      navegar(`/alunos/${f.id}`, { replace: true })
    } catch (err) {
      toast.error(`Não foi possível salvar: ${(err as Error).message}`)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <form className="animar-entrada mx-auto max-w-3xl" onSubmit={enviar} noValidate>
      <CabecalhoPagina
        voltar={<Link to={id ? `/alunos/${id}` : '/alunos'} className="mb-2 inline-flex items-center gap-1 text-sm text-tinta-suave hover:text-tinta movel:-ml-1 movel:min-h-10 movel:pl-1 movel:pr-2"><ArrowLeft className="size-4" />Voltar</Link>}
        titulo={id ? (escolar ? 'Editar aluno' : 'Editar cadastro') : (escolar ? 'Novo aluno' : 'Nova pessoa avaliada')}
        subtitulo="Os dados ficam salvos neste aparelho e são enviados ao servidor quando houver internet."
      />

      <Cartao className="p-5 sm:p-6">
        <h2 className="text-base font-semibold">Identificação</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo className="sm:col-span-2" rotulo="Nome completo *" value={f.nome} onChange={e => set('nome', e.target.value)} erro={erros.nome} autoComplete="off" maxLength={160} />
          <Selecao rotulo="Sexo *" value={f.sexo} onChange={e => set('sexo', e.target.value as Aluno['sexo'])} erro={erros.sexo}>
            <option value="" disabled>Selecione</option>
            <option value="F">Feminino</option>
            <option value="M">Masculino</option>
          </Selecao>
          <Campo rotulo="Data de nascimento *" type="date" max={hojeIso()} value={f.data_nascimento} onChange={e => set('data_nascimento', e.target.value)}
            erro={erros.data_nascimento} dica={idade !== null ? `${idade} anos hoje. A idade usada na classificação é a da data de cada avaliação.` : undefined} />
        </div>
      </Cartao>

      <Cartao className="mt-5 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Vínculo</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Selecao className="sm:col-span-2" rotulo="Instituição / organização *" value={f.instituicao_id} onChange={e => set('instituicao_id', e.target.value)} erro={erros.instituicao_id}>
            <option value="" disabled>Selecione</option>
            {instituicoes.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
          </Selecao>
          {escolar && <Campo rotulo="Série / ano" placeholder="Ex.: 6º ano" value={f.serie ?? ''} onChange={e => set('serie', e.target.value)} maxLength={40} />}
          <Campo rotulo={escolar ? 'Turma' : 'Grupo'} placeholder={escolar ? 'Ex.: B' : 'Ex.: Turma das 7h, sub-17, clientes online'}
            value={f.turma ?? ''} onChange={e => set('turma', e.target.value)} maxLength={40} />
          {escolar && <Selecao rotulo="Turno" value={f.turno ?? ''} onChange={e => set('turno', (e.target.value || null) as Aluno['turno'])}>
            <option value="">Não informado</option>
            <option value="manha">Manhã</option>
            <option value="tarde">Tarde</option>
            <option value="noite">Noite</option>
            <option value="integral">Integral</option>
          </Selecao>}
          <Campo rotulo={escolar ? 'Matrícula' : 'Código / identificação'} value={f.matricula ?? ''} onChange={e => set('matricula', e.target.value)} erro={erros.matricula} maxLength={40} />
        </div>
      </Cartao>

      <Cartao className="mt-5 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">Prática esportiva</h2>
            <p className="text-[13px] text-tinta-fraca">{escolar ? 'Atividades fora das aulas de Educação Física (opcional)' : 'Esportes e atividades físicas praticados regularmente (opcional)'}</p>
          </div>
          <Botao variante="suave" tamanho="sm" icone={<Plus className="size-4" />} disabled={f.praticas_esportivas.length >= 10}
            onClick={() => set('praticas_esportivas', [...f.praticas_esportivas, { modalidade: '', frequencia_semanal: '', duracao_minutos: '', tempo_pratica_meses: '' }])}>
            Adicionar
          </Botao>
        </div>
        {f.praticas_esportivas.length ? (
          <ul className="mt-4 space-y-3">
            {f.praticas_esportivas.map((p, i) => (
              // Celular: modalidade e lixeira na 1ª linha; os três números lado a lado na 2ª.
              <li key={i} className="grid gap-3 rounded-xl bg-elevada p-3 ring-1 ring-borda sm:grid-cols-[1.5fr_1fr_1fr_1fr_auto] sm:items-start movel:grid-cols-3 movel:gap-2.5">
                <Campo className="movel:-order-2 movel:col-span-2" rotulo="Modalidade" placeholder="Ex.: Futsal" value={p.modalidade} onChange={e => setPratica(i, 'modalidade', e.target.value)} erro={erros[`p${i}.modalidade`]} maxLength={80} />
                <Campo rotulo="Vezes/semana" inputMode="numeric" value={p.frequencia_semanal} onChange={e => setPratica(i, 'frequencia_semanal', e.target.value)} erro={erros[`p${i}.frequencia_semanal`]} />
                <Campo rotulo="Min/sessão" inputMode="numeric" value={p.duracao_minutos} onChange={e => setPratica(i, 'duracao_minutos', e.target.value)} erro={erros[`p${i}.duracao_minutos`]} />
                <Campo rotulo="Há (meses)" inputMode="numeric" value={p.tempo_pratica_meses} onChange={e => setPratica(i, 'tempo_pratica_meses', e.target.value)} erro={erros[`p${i}.tempo_pratica_meses`]} />
                <Botao variante="fantasma" tamanho="sm" className="sm:mt-7 movel:-order-1 movel:mt-[26px] movel:justify-self-end" aria-label="Remover prática" icone={<Trash2 className="size-4" />}
                  onClick={() => set('praticas_esportivas', f.praticas_esportivas.filter((_, j) => j !== i))} />
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 text-sm text-tinta-fraca">Nenhuma prática informada.</p>}
      </Cartao>

      <Cartao className="mt-5 space-y-4 p-5 sm:p-6">
        <h2 className="text-base font-semibold">Saúde e observações</h2>
        <Interruptor marcado={f.possui_deficiencia} aoMudar={v => set('possui_deficiencia', v)} rotulo="Possui deficiência"
          descricao="Dado sensível (LGPD). Registre apenas o necessário para adaptar a aplicação dos testes." />
        {f.possui_deficiencia && (
          <AreaTexto rotulo="Descrição e adaptações necessárias" value={f.deficiencia_descricao ?? ''} maxLength={1000}
            onChange={e => set('deficiencia_descricao', e.target.value)}
            dica="Veja em Orientações os materiais do PROESP-Br sobre adaptação dos testes (seção 9.2 do manual); em outros protocolos, descreva a adaptação usada." />
        )}
        <AreaTexto rotulo="Observações" value={f.observacoes ?? ''} onChange={e => set('observacoes', e.target.value)} maxLength={2000} />
        {id && <Interruptor marcado={f.ativo} aoMudar={v => set('ativo', v)} rotulo="Cadastro ativo" descricao="Cadastros inativos não aparecem nas listas por padrão, mas o histórico é mantido." />}
      </Cartao>

      <div className="sticky bottom-20 z-10 mt-6 flex justify-end gap-2 rounded-2xl bg-fundo/80 py-3 backdrop-blur lg:bottom-0 movel:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] movel:[&>*]:flex-1">
        <Botao variante="secundario" onClick={() => navegar(-1)}>Cancelar</Botao>
        <Botao type="submit" carregando={enviando}>{id ? 'Salvar alterações' : 'Cadastrar'}</Botao>
      </div>
    </form>
  )
}
