# Como atualizar as tabelas de referência

As tabelas e o catálogo de testes ficam em **`reference/`**, fora do código. Alterá-los **não exige recompilar nem
reinstalar** o aplicativo (RNF09):

1. o servidor percebe a mudança dos arquivos (data/tamanho) na próxima requisição e recarrega;
2. antes de usar, **valida** tudo; se houver erro, **mantém a versão anterior** e mostra o erro em
   *Administração → Sistema*;
3. os navegadores consultam `/api/referencias` ao abrir e ao reconectar; recebendo uma versão nova (hash diferente),
   guardam-na no aparelho e passam a classificar com ela — inclusive offline.

> A cópia embutida no build (`frontend/dist`) só é usada até o aparelho falar com o servidor pela primeira vez.
> Ao publicar uma nova versão do frontend, ela incorpora automaticamente o conteúdo atual de `reference/`.

## Arquivos

| Arquivo | O que contém |
|---|---|
| `reference/catalogo-testes.json` | catálogo **global** de itens (medidas, índices, testes): nome, unidade, casas decimais, sentido, limites de digitação, tentativas, material, procedimento, vídeo, `origem`; ordem de aplicação padrão; **`tabela_ativa`** (protocolo padrão) e **`protocolo_geral`** (usado quando nenhum protocolo cobre a idade) |
| `reference/tabelas/<id>.json` | **um protocolo**: fonte (com `referencias` por item), versão, público, faixa etária, `itens` que o compõem, ordem de aplicação própria, critérios de saúde, de desempenho e/ou `faixas`, notas |
| `reference/casos-teste.json` | casos verificados usados pelos testes automatizados |

## Corrigir um valor da tabela atual

1. Edite o número em `reference/tabelas/proesp-br-2021.json`, em `saude.criterios.<item>.cortes.<M|F>.<idade>` ou
   `desempenho.criterios.<item>.cortes.<M|F>.<idade>.<categoria>`.
2. Acrescente uma frase em `notas_de_transcricao` explicando o que mudou e por quê (página do manual).
3. Acrescente um caso em `reference/casos-teste.json` cobrindo o valor corrigido.
4. Rode os testes (`scripts\testes.ps1 -SemE2E`). Pronto — o servidor recarrega sozinho.

## Publicar uma nova versão do PROESP-Br (ou outra referência)

1. Copie a tabela atual para `reference/tabelas/<novo-id>.json` (ex.: `proesp-br-2025.json`) e altere:
   `id` (igual ao nome do arquivo), `titulo`, `versao`, `fonte` (citação, URL, data de acesso, páginas) e os números.
2. Valide offline antes de ativar:
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -c "from pathlib import Path; from app.domain.referencia import carregar; r = carregar(Path('../reference')); print(r.tabela_id, r.versao_hash)"
   ```
   (Para validar a nova tabela, ative-a numa cópia da pasta `reference/` e aponte o comando para essa cópia.)
3. Atualize/adicione casos em `reference/casos-teste.json` e rode os testes.
4. Ative trocando `"tabela_ativa"` em `catalogo-testes.json`.

**Efeito no histórico:** cada avaliação guarda em `tabela_referencia` o protocolo com que foi criada e continua
sendo classificada por ele enquanto o arquivo existir. Se o arquivo for removido, ela passa a usar o protocolo padrão
(`tabela_ativa`). Para regravar as classificações guardadas em `resultados` depois de corrigir uma tabela, use
`python -m app.cli recalcular`.

## Criar um protocolo novo (ex.: outro público)

1. Crie `reference/tabelas/<id>.json` com `"$schema_version": 2`, `id`, `titulo`, `versao`, `publico`, `descricao`,
   `fonte` (obrigatório `citacao`; recomendados `referencias` com `itens`, `citacao`, `url`, `trecho` e, se a fonte
   não pôde ser conferida no original, `verificacao`), `faixa_etaria` (`min`/`max` entre 0 e 120), **`itens`**
   (códigos do catálogo; índices só se as medidas de que dependem também estiverem) e, opcionalmente,
   `ordem_aplicacao` (dias com `titulo` e `itens`), `sugerir_por_idade`, `notas`.
2. Critérios — só com fonte verificável; **nunca estime valores**. Sem critérios, o protocolo apenas registra.
   - `saude` / `desempenho`: mesmo formato do PROESP-Br (por idade e sexo).
   - `faixas`: `{ "<item>": { "nome", "fonte", "por_sexo": true|false, "faixas": { "M": [...], "F": [...] } | { "todos": [...] } } }`.
     Cada lista em ordem crescente; a primeira faixa sem `a_partir_de`; as demais com `a_partir_de` e `inclusivo`
     (true = ≥, false = >); cada faixa com `codigo`, `rotulo` e `nivel` ∈ {adequado, atencao, alerta, neutro}.
     Um item com `faixas` não pode ter também saúde/desempenho.
3. Acrescente casos em `reference/casos-teste.json` (`faixas`, `protocolo_sugerido`) e rode os testes.

Se **qualquer** arquivo de protocolo tiver erro, o servidor recusa o conjunto inteiro e continua com o último válido
(o erro aparece em *Administração → Sistema*, prefixado com o nome do arquivo).

## Regras verificadas ao carregar (uma falha impede o uso da tabela)

- campos obrigatórios presentes (inclusive `fonte.citacao`); `id` igual ao nome do arquivo; `tabela_ativa` e
  `protocolo_geral` existem; faixa etária entre 0 e 120;
- `itens` do protocolo existem no catálogo; índices só com as dependências; critérios só para itens do protocolo;
- `faixas`: lista não vazia por sexo (ou `todos`), limites estritamente crescentes, `nivel` válido, códigos únicos;
- todas as idades da faixa etária presentes para os dois sexos, em todos os critérios;
- pontos de corte de saúde numéricos e positivos; `risco_quando` ∈ {acima, abaixo}; `regra_igualdade` ∈ {saudavel, risco};
- categorias de desempenho exatamente: fraco, razoavel, bom, muito_bom, excelencia;
- `sentido` igual ao do catálogo; limites **estritamente crescentes** na ordem esperada
  (maior_melhor: razoavel < bom < muito_bom < excelencia; menor_melhor: excelencia < muito_bom < bom < razoavel);
- todo item citado existe no catálogo; ordem de aplicação só cita itens existentes;
- no catálogo: tipo válido, `validacao.min < max`, sentido definido para todo teste.

## Acrescentar um novo teste (RNF08)

1. Em `catalogo-testes.json`, crie o item (`tipo: "teste"`, unidade, casas decimais, sentido, validação, procedimento)
   e inclua-o num dia de `ordem_aplicacao`.
2. Se houver referência oficial, inclua os critérios em `saude.criterios` e/ou `desempenho.criterios` da tabela.
   Sem referência, o item é registrado e exibido, mas sem classificação.
3. O banco não muda: resultados são guardados como pares item/valor.

Um novo **índice calculado** (como IMC/RCE) exige também a fórmula no código (`domain/calculos.py` e
`lib/calculos.ts`) — fórmulas não ficam em JSON por segurança.

## Ajustar regras (RNF10)

- Igualdade no ponto de corte de saúde: `saude.regra_igualdade` (`saudavel` ou `risco`).
- Limites de digitação: `validacao` de cada item.
- Precisão de registro: `casas_decimais` de cada item.
