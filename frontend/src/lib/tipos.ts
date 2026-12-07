export type Sexo = 'M' | 'F'
export type Papel = 'admin' | 'avaliador' | 'aluno'

export interface Usuario {
  id: string
  nome: string
  email: string
  papel: Papel
  ativo: boolean
  instituicoes: string[]
  aluno_id?: string | null // só em contas de aluno
  aguardando_aprovacao?: boolean // professor que se cadastrou e ainda não foi aprovado
  solicitacao?: string | null // escola/função informadas no pedido
  ultimo_login?: string | null
  ultimo_acesso?: string | null
  criado_em?: string | null
}

/** Campos comuns aos registros replicados do servidor. */
export interface RegistroBase {
  id: string
  versao: number | null // null = criado neste dispositivo e ainda não enviado
  seq?: number
  criado_em?: string
  atualizado_em?: string
  excluido_em?: string | null
}

/** Tipos de instituição/organização ("pessoal" = uso individual ou profissional autônomo). */
export type TipoInstituicao =
  | 'escola' | 'clube' | 'projeto' | 'outro' | 'academia' | 'assessoria' | 'clinica' | 'universidade' | 'equipe' | 'pessoal'

export interface Instituicao extends RegistroBase {
  nome: string
  /** Código identificador (ex.: INEP); único entre as instituições ativas. */
  codigo?: string | null
  tipo: TipoInstituicao
  rede: 'publica' | 'privada' | 'outra' | null
  endereco?: string | null
  cep?: string | null
  cidade: string | null
  uf: string | null
  responsavel?: string | null
  telefone?: string | null
  email_contato?: string | null
  observacoes: string | null
}

export interface PraticaEsportiva {
  modalidade: string
  frequencia_semanal: number | null
  duracao_minutos: number | null
  tempo_pratica_meses: number | null
}

export interface Aluno extends RegistroBase {
  instituicao_id: string
  nome: string
  sexo: Sexo
  data_nascimento: string
  serie: string | null
  turma: string | null
  turno: 'manha' | 'tarde' | 'noite' | 'integral' | null
  matricula: string | null
  possui_deficiencia: boolean
  deficiencia_descricao: string | null
  praticas_esportivas: PraticaEsportiva[]
  observacoes: string | null
  ativo: boolean
}

export interface Avaliacao extends RegistroBase {
  aluno_id: string
  avaliador_id?: string | null
  data_avaliacao: string
  horario: string | null
  temperatura_c: number | null
  local: string | null
  observacoes: string | null
  serie_na_avaliacao?: string | null
  turma_na_avaliacao?: string | null
  /** Protocolo da avaliação, gravado pelo servidor (avaliações antigas: proesp-br-2021). */
  tabela_referencia?: string
  /** Protocolo escolhido ao criar (enviado ao servidor; não muda depois). */
  protocolo?: string
  /** Itens do protocolo que fazem parte da avaliação; null/ausente = todos. */
  itens_selecionados?: string[] | null
  /** Derivados gravados pelo servidor (o app recalcula localmente para funcionar offline). */
  idade_na_avaliacao?: number | null
  status?: 'em_andamento' | 'concluida' | null
  resultados: Record<string, number>
  nao_realizados: Record<string, string | null>
}

export type Entidade = 'instituicao' | 'aluno' | 'avaliacao'
export type RegistroDe<E extends Entidade> = E extends 'instituicao' ? Instituicao : E extends 'aluno' ? Aluno : Avaliacao

/** Metadados locais guardados junto de cada registro no IndexedDB. */
export interface Local<T> {
  dados: T
  /** Última versão conhecida do servidor sobre a qual as edições locais foram feitas. */
  base: T | null
  pendente: boolean
}

// ---------------------------------------------------------------- referência
export interface ItemCatalogo {
  nome: string
  tipo: 'medida' | 'indice' | 'teste'
  unidade: string
  casas_decimais: number
  sentido?: 'maior_melhor' | 'menor_melhor'
  capacidade?: string
  validacao?: { min: number; max: number }
  tentativas?: number
  regra_tentativas?: string
  material?: string
  procedimento?: string
  anotacao?: string
  video?: string
  formula?: string
  depende_de?: string[]
  /** "fitscore": item acrescentado para o público geral, sem procedimento padronizado nem classificação. */
  origem?: string
}

export interface OrdemAplicacao { fonte: string; introducao: string; dias: { dia: number; titulo?: string; itens: string[] }[] }

export interface Catalogo {
  descricao: string
  tabela_ativa: string
  protocolo_geral?: string
  ordem_aplicacao: OrdemAplicacao
  itens: Record<string, ItemCatalogo>
}

export type CortesPorIdade = Record<string, Record<string, number>>
export interface Tabela {
  id: string
  titulo: string
  versao: string
  publico?: string
  descricao?: string
  fonte: {
    citacao: string
    isbn?: string
    url?: string
    url_pdf?: string
    data_acesso?: string
    metodo_transcricao?: string
    paginas?: Record<string, string>
    referencias?: { itens: string[]; citacao: string; url?: string; trecho?: string; verificacao?: string; complemento?: string; url_complemento?: string }[]
  }
  faixa_etaria: { min: number; max: number; observacao?: string }
  /** Itens do protocolo (ausente no formato anterior: os da ordem de aplicação do catálogo + índices). */
  itens?: string[]
  ordem_aplicacao?: OrdemAplicacao
  sugerir_por_idade?: boolean
  uso_geral?: boolean
  saude: {
    rotulos: Record<string, string>
    regra_igualdade: 'saudavel' | 'risco'
    observacao_regra_igualdade?: string
    criterios: Record<string, { nome: string; risco_quando: 'acima' | 'abaixo'; fonte: string; cortes: Record<Sexo, Record<string, number>> }>
  }
  desempenho: {
    categorias: { codigo: CategoriaDesempenho; rotulo: string; percentil: string }[]
    fonte?: string
    explicacao_formato?: string
    criterios: Record<string, { sentido: 'maior_melhor' | 'menor_melhor'; cortes: Record<Sexo, CortesPorIdade> }>
  }
  /** Classificação por faixas (protocolos de adultos). */
  faixas: Record<string, CriterioFaixas>
  notas?: string[]
  notas_de_transcricao?: string[]
}

export type NivelFaixa = 'adequado' | 'atencao' | 'alerta' | 'neutro'
export interface Faixa { codigo: string; rotulo: string; nivel: NivelFaixa; a_partir_de?: number; inclusivo?: boolean }
export interface CriterioFaixas { nome?: string; fonte: string; por_sexo: boolean; faixas: Partial<Record<Sexo | 'todos', Faixa[]>> }

/** Um protocolo pronto para uso: ``catalogo`` contém só os itens e a ordem de aplicação dele. */
export interface Referencia {
  versao: string
  catalogo: Catalogo
  tabela: Tabela
}

/** Todos os protocolos disponíveis (cada avaliação usa o seu). */
export interface Referencias {
  versao: string
  catalogo: Catalogo // global
  protocolos: Record<string, Referencia>
  padrao: string
  geral: string | null
}

export type CategoriaDesempenho = 'fraco' | 'razoavel' | 'bom' | 'muito_bom' | 'excelencia'
export type StatusSaude = 'saudavel' | 'risco' | 'sem_referencia' | 'nao_aplicavel'
export type StatusDesempenho = CategoriaDesempenho | 'sem_referencia' | 'nao_aplicavel'

export interface ResultadoSaude { status: StatusSaude; corte?: number; risco_quando?: 'acima' | 'abaixo'; motivo?: string }
export interface ResultadoDesempenho { status: StatusDesempenho; cortes?: Record<string, number>; sentido?: string; motivo?: string }
export interface ResultadoFaixa { status: string; rotulo?: string; nivel?: NivelFaixa; motivo?: string }

export type StatusItem = 'registrado' | 'nao_realizado' | 'pendente' | 'calculado' | 'indisponivel'
export interface ItemProcessado {
  valor: number | null
  status: StatusItem
  motivo?: string | null
  saude?: ResultadoSaude
  desempenho?: ResultadoDesempenho
  faixa?: ResultadoFaixa
}

export interface AvaliacaoProcessada {
  idade: number
  faixa_etaria_coberta: boolean
  tabela: string
  protocolo_classifica?: boolean
  itens: Record<string, ItemProcessado>
  resumo: {
    total_itens: number
    registrados: number
    nao_realizados: number
    pendentes: number
    completa: boolean
    saude_risco: number
    saude_saudavel: number
  }
}

// ---------------------------------------------------------------- área do aluno (GET /api/meus-dados)
export interface MeusDados {
  aluno: { nome: string; sexo: Sexo; data_nascimento: string; serie: string | null; turma: string | null; instituicao: string | null }
  avaliacoes: {
    id: string
    data_avaliacao: string
    horario: string | null
    local: string | null
    serie_na_avaliacao: string | null
    turma_na_avaliacao: string | null
    status: string | null
    processado: AvaliacaoProcessada
  }[] // mais recente primeiro
}

// ---------------------------------------------------------------- sincronização
export type Operacao = 'salvar' | 'excluir'
export interface EntradaFila {
  ordem?: number
  mutacao_id: string
  entidade: Entidade
  operacao: Operacao
  id: string
  dados: Record<string, unknown> | null
  forcar: boolean
  criado_em: string
  tentativas: number
  estado: 'pendente' | 'erro' | 'conflito'
  erro?: string | null
  rotulo: string
}

export interface ResultadoMutacao {
  mutacao_id: string
  status: 'aplicada' | 'duplicada' | 'conflito' | 'erro'
  entidade: Entidade
  id: string
  versao: number | null
  registro: Record<string, unknown> | null
  erro: string | null
}

export interface Conflito {
  chave: string // `${entidade}:${id}`
  entidade: Entidade
  id: string
  rotulo: string
  local: Record<string, unknown>
  servidor: Record<string, unknown>
  campos: string[]
  mensagem: string
  criado_em: string
}
