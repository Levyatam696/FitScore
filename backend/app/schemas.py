"""Esquemas de entrada/saída da API (validação com Pydantic)."""
from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

UFS = {
    "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR",
    "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
}
UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def _limpar(v: Any) -> Any:
    if isinstance(v, str):
        v = re.sub(r"\s+", " ", v).strip()
        return v or None
    return v


class Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid", str_max_length=2000)

    @model_validator(mode="before")
    @classmethod
    def _normalizar_textos(cls, dados: Any) -> Any:
        if isinstance(dados, dict):
            return {k: _limpar(v) for k, v in dados.items()}
        return dados


def validar_uuid(v: str | None) -> str | None:
    if v is not None and not UUID_RE.match(v):
        raise ValueError("Identificador inválido (UUID esperado).")
    return v.lower() if v else v


# ---------------------------------------------------------------- autenticação / usuários
class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)  # sem validação de formato: aceita domínios internos
    senha: str = Field(min_length=1, max_length=200)


class UsuarioOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    nome: str
    email: str
    papel: str
    ativo: bool
    instituicoes: list[str] = []
    aluno_id: str | None = None  # só em contas de aluno
    aguardando_aprovacao: bool = False  # professor que se cadastrou e ainda não foi aprovado
    solicitacao: str | None = None
    ultimo_login: datetime | None = None
    ultimo_acesso: datetime | None = None
    criado_em: datetime | None = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"  # noqa: S105 (tipo do token OAuth2, não é senha)
    expira_em: datetime
    usuario: UsuarioOut


class UsuarioCriar(Entrada):
    nome: str = Field(min_length=3, max_length=120)
    email: EmailStr
    senha: str = Field(min_length=10, max_length=200)
    papel: Literal["admin", "avaliador"] = "avaliador"
    instituicoes: list[str] = []


class UsuarioAtualizar(Entrada):
    nome: str | None = Field(None, min_length=3, max_length=120)
    papel: Literal["admin", "avaliador"] | None = None
    ativo: bool | None = None
    instituicoes: list[str] | None = None
    nova_senha: str | None = Field(None, min_length=10, max_length=200)


class CadastroAlunoIn(Entrada):
    """Criação de conta pelo próprio aluno (ou pelo responsável, se o aluno tiver menos de 12 anos)."""
    matricula: str = Field(min_length=1, max_length=40)
    data_nascimento: date
    email: EmailStr
    senha: str = Field(min_length=10, max_length=200)
    responsavel_nome: str | None = Field(None, min_length=3, max_length=120)
    consentimento_responsavel: bool = False

    @field_validator("responsavel_nome")
    @classmethod
    def _nome_responsavel(cls, v: str | None) -> str | None:
        if v is not None and not re.fullmatch(r"[A-Za-zÀ-ÖØ-öø-ÿ' .-]+", v):
            raise ValueError("Nome deve conter apenas letras, espaços, apóstrofo, ponto ou hífen.")
        return v


class CadastroProfessorIn(Entrada):
    """Pedido de conta feito pelo próprio professor; só dá acesso depois da aprovação do administrador."""
    nome: str = Field(min_length=3, max_length=120)
    email: EmailStr
    senha: str = Field(min_length=10, max_length=200)
    solicitacao: str = Field(min_length=3, max_length=300, description="escola(s) e função, para o administrador")

    @field_validator("nome")
    @classmethod
    def _nome(cls, v: str) -> str:
        if not re.fullmatch(r"[A-Za-zÀ-ÖØ-öø-ÿ' .-]+", v):
            raise ValueError("Nome deve conter apenas letras, espaços, apóstrofo, ponto ou hífen.")
        return v


class CadastroProfissionalIn(Entrada):
    """Conta de uso individual ou de profissional autônomo: cria a conta e uma organização própria,
    isolada das demais (ninguém mais a acessa), por isso não depende de aprovação."""
    nome: str = Field(min_length=3, max_length=120)
    email: EmailStr
    senha: str = Field(min_length=10, max_length=200)
    organizacao_nome: str = Field(min_length=2, max_length=160)
    organizacao_tipo: TipoInstituicao = "pessoal"

    @field_validator("nome")
    @classmethod
    def _nome(cls, v: str) -> str:
        if not re.fullmatch(r"[A-Za-zÀ-ÖØ-öø-ÿ' .-]+", v):
            raise ValueError("Nome deve conter apenas letras, espaços, apóstrofo, ponto ou hífen.")
        return v


class TrocarSenhaIn(Entrada):
    senha_atual: str = Field(min_length=1, max_length=200)
    nova_senha: str = Field(min_length=10, max_length=200)


# ---------------------------------------------------------------- instituições
# Igual a models.TIPOS_INSTITUICAO (o banco também confere com CHECK).
TipoInstituicao = Literal["escola", "clube", "projeto", "outro", "academia", "assessoria", "clinica", "universidade",
                          "equipe", "pessoal"]


class InstituicaoIn(Entrada):
    nome: str = Field(min_length=2, max_length=160)
    codigo: str | None = Field(None, max_length=20, description="código identificador, ex.: INEP")
    tipo: TipoInstituicao = "escola"
    rede: Literal["publica", "privada", "outra"] | None = None
    endereco: str | None = Field(None, max_length=200)
    cep: str | None = None
    cidade: str | None = Field(None, max_length=100)
    uf: str | None = None
    responsavel: str | None = Field(None, min_length=3, max_length=160)
    telefone: str | None = None
    email_contato: EmailStr | None = None
    observacoes: str | None = Field(None, max_length=1000)

    @field_validator("codigo")
    @classmethod
    def _codigo(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.upper()
        if not re.fullmatch(r"[A-Z0-9][A-Z0-9.\-/]{0,19}", v):
            raise ValueError("Código deve conter apenas letras, números, ponto, hífen ou barra.")
        return v

    @field_validator("cep")
    @classmethod
    def _cep(cls, v: str | None) -> str | None:
        if v is None:
            return v
        digitos = re.sub(r"[.\-\s]", "", v)
        if not re.fullmatch(r"\d{8}", digitos):
            raise ValueError("CEP deve ter 8 dígitos.")
        return f"{digitos[:5]}-{digitos[5:]}"

    @field_validator("telefone")
    @classmethod
    def _telefone(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if not re.fullmatch(r"\+?[\d\s()\-]{8,20}", v) or len(re.sub(r"\D", "", v)) < 8:
            raise ValueError("Telefone inválido.")
        return v

    @field_validator("email_contato", mode="after")
    @classmethod
    def _email(cls, v: str | None) -> str | None:
        return v.lower() if v else v

    @field_validator("uf")
    @classmethod
    def _uf(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.upper()
        if v not in UFS:
            raise ValueError("UF inválida.")
        return v


# ---------------------------------------------------------------- alunos
class PraticaEsportiva(Entrada):
    modalidade: str = Field(min_length=2, max_length=80)
    frequencia_semanal: int | None = Field(None, ge=1, le=14, description="sessões por semana")
    duracao_minutos: int | None = Field(None, ge=5, le=600, description="duração média de cada sessão")
    tempo_pratica_meses: int | None = Field(None, ge=0, le=240)


class AlunoIn(Entrada):
    instituicao_id: str
    nome: str = Field(min_length=3, max_length=160)
    sexo: Literal["M", "F"]
    data_nascimento: date
    serie: str | None = Field(None, max_length=40)
    turma: str | None = Field(None, max_length=40)
    turno: Literal["manha", "tarde", "noite", "integral"] | None = None
    matricula: str | None = Field(None, max_length=40)
    possui_deficiencia: bool = False
    deficiencia_descricao: str | None = Field(None, max_length=1000)
    praticas_esportivas: list[PraticaEsportiva] = Field(default_factory=list, max_length=10)
    observacoes: str | None = Field(None, max_length=2000)
    ativo: bool = True

    _inst = field_validator("instituicao_id")(validar_uuid)

    @field_validator("nome")
    @classmethod
    def _nome(cls, v: str) -> str:
        if not re.fullmatch(r"[A-Za-zÀ-ÖØ-öø-ÿ' .-]+", v):
            raise ValueError("Nome deve conter apenas letras, espaços, apóstrofo, ponto ou hífen.")
        return v

    @field_validator("data_nascimento")
    @classmethod
    def _nascimento(cls, v: date) -> date:
        hoje = date.today()
        if v > hoje:
            raise ValueError("Data de nascimento não pode ser futura.")
        if v.year < hoje.year - 100:
            raise ValueError("Data de nascimento implausível.")
        return v

    @model_validator(mode="after")
    def _deficiencia(self) -> AlunoIn:
        if not self.possui_deficiencia:
            self.deficiencia_descricao = None
        return self


# ---------------------------------------------------------------- avaliações
class AvaliacaoIn(Entrada):
    aluno_id: str
    data_avaliacao: date
    horario: str | None = None
    temperatura_c: float | None = Field(None, ge=-10, le=50)
    local: str | None = Field(None, max_length=160)
    observacoes: str | None = Field(None, max_length=2000)
    resultados: dict[str, float | None] = Field(default_factory=dict)
    nao_realizados: dict[str, str | None] = Field(default_factory=dict)
    # Protocolo escolhido ao criar (sem ele: sugerido pela idade). Não muda depois de criada.
    protocolo: str | None = Field(None, max_length=60)
    # Itens do protocolo que fazem parte da avaliação; None = todos.
    itens_selecionados: list[str] | None = Field(None, max_length=80)

    _aluno = field_validator("aluno_id")(validar_uuid)

    @field_validator("itens_selecionados")
    @classmethod
    def _selecao(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        if not v:
            raise ValueError("Selecione ao menos um item.")
        return list(dict.fromkeys(v))

    @field_validator("horario")
    @classmethod
    def _horario(cls, v: str | None) -> str | None:
        if v is not None and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v):
            raise ValueError("Horário deve estar no formato HH:MM.")
        return v

    @field_validator("data_avaliacao")
    @classmethod
    def _data(cls, v: date) -> date:
        if (v - date.today()).days > 1:  # tolerância de fuso horário
            raise ValueError("A data da avaliação não pode ser futura.")
        return v

    @field_validator("nao_realizados")
    @classmethod
    def _motivos(cls, v: dict[str, str | None]) -> dict[str, str | None]:
        return {k: (_limpar(m)[:300] if isinstance(m, str) and _limpar(m) else None) for k, m in v.items()}

    @model_validator(mode="after")
    def _conflito(self) -> AvaliacaoIn:
        ambos = {k for k, val in self.resultados.items() if val is not None} & set(self.nao_realizados)
        if ambos:
            raise ValueError(f"Item marcado como não realizado e com valor ao mesmo tempo: {', '.join(sorted(ambos))}.")
        return self


# ---------------------------------------------------------------- sincronização
class Mutacao(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mutacao_id: str
    entidade: Literal["instituicao", "aluno", "avaliacao"]
    operacao: Literal["salvar", "excluir"]
    id: str
    versao_base: int | None = Field(None, ge=1, description="versão do servidor em que a edição foi baseada; null = novo")
    dados: dict[str, Any] | None = None
    forcar: bool = Field(False, description="sobrescrever mesmo em conflito (decisão explícita do usuário)")

    _ids = field_validator("mutacao_id", "id")(validar_uuid)


class PushIn(BaseModel):
    mutacoes: list[Mutacao] = Field(max_length=500)


class ResultadoMutacao(BaseModel):
    mutacao_id: str
    status: Literal["aplicada", "duplicada", "conflito", "erro"]
    entidade: str
    id: str
    versao: int | None = None
    registro: dict[str, Any] | None = None
    erro: str | None = None
