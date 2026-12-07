# Cálculos e classificações

O FitScore trabalha com **protocolos** (um arquivo por protocolo em `reference/tabelas/`). Cada avaliação grava o
protocolo usado (`avaliacoes.tabela_referencia`) e só é classificada pelos critérios dele. As seções 1 a 8 descrevem o
**PROESP-Br** (escolares de 6 a 17 anos); a seção 9, os protocolos para o público geral (adultos e registro livre).

**Fonte do PROESP-Br:** GAYA, A. R.; GAYA, A.; PEDRETTI, A.; MELLO, J. *Projeto Esporte Brasil: Manual de medidas, testes e
avaliações.* 5. ed. Porto Alegre: UFRGS, 2021. ISBN 978-65-86232-70-7 — "5ª edição (Versão 2021)".
PDF oficial: <https://lume.ufrgs.br/bitstream/handle/10183/217804/001122489.pdf> (acesso em 06/12/2026).

Implementação: `backend/app/domain/` (Python) e `frontend/src/lib/calculos.ts` + `classificacao.ts` (TypeScript).
As duas são verificadas contra os mesmos casos em `reference/casos-teste.json`.

## 1. Como as tabelas foram obtidas

Os valores foram **extraídos automaticamente da camada de texto do PDF oficial** (sem OCR, sem digitação manual) e
verificados por consistência: cobertura de 6 a 17 anos, ambos os sexos, faixas em ordem crescente, todos os
critérios presentes. Páginas: saúde 18–24, desempenho 25–32, ordem de aplicação 34, procedimentos 7–16.
Resultado: `reference/tabelas/proesp-br-2021.json`. Nenhum valor foi estimado ou interpolado.

## 2. Índices

| Índice | Fórmula | Precisão | Fonte |
|---|---|---|---|
| IMC | massa (kg) ÷ estatura (m)² | 1 casa | manual p. 9 |
| RCE | perímetro da cintura (cm) ÷ estatura (cm) | **2 casas** (ver 6.2) | manual p. 9 e 20 |
| RCQ | perímetro da cintura (cm) ÷ perímetro do quadril (cm) | 2 casas | definição da OMS (2008/2011); só nos protocolos que incluem o quadril |

IMC/RCE/RCQ só são calculados quando as duas medidas existem. Se uma medida foi marcada como "não realizada", o índice fica
"indisponível".

## 3. Idade

Idade em **anos completos na data da avaliação** (não a idade atual). Nascidos em 29/02 completam anos em 01/03 nos
anos não bissextos. Tabelas cobrem **6 a 17 anos**; fora disso o valor é guardado e exibido, mas a classificação é
"sem referência".

## 4. Arredondamento

Cada valor é arredondado à precisão de registro do protocolo **antes** de ser comparado com as tabelas, usando
"meio para cima" (ROUND_HALF_UP) com aritmética decimal (Python `Decimal`; no navegador, um arredondamento
decimal equivalente). Ex.: 2,675 → 2,68.

| Item | Unidade | Casas |
|---|---|---|
| Massa corporal | kg | 1 |
| Estatura, envergadura, perímetro da cintura | cm | 1 |
| Sentar e alcançar, salto horizontal, medicine ball | cm | 1 |
| Abdominais | repetições | 0 |
| Corrida/caminhada de 6 min | m | 0 |
| Corrida de 20 m, quadrado 4×4 | s | 2 |

Repetições (abdominais) são contagens: um valor fracionário (ex.: 20,5) é **recusado** com mensagem, em vez de ser
arredondado sem aviso. Nos demais itens, o valor digitado com mais casas é arredondado à precisão da tabela acima.
No ajudante de voltas da corrida de 6 min, os "metros extras" (última volta incompleta) precisam ficar entre 0 e o
perímetro da pista.

## 5. Regras de classificação

### 5.1 Saúde — zona saudável × zona de risco

Para cada critério há um **ponto de corte por sexo e idade** e um sentido de risco:

| Critério | Item | Risco quando | Página |
|---|---|---|---|
| IMC (excesso de peso) | imc | **acima** do corte | 18 |
| RCE (gordura visceral) | rce | **acima** de 0,50 (todas as idades) | 20 |
| Aptidão cardiorrespiratória | corrida_6min | **abaixo** | 19 |
| Flexibilidade | sentar_alcancar | **abaixo** | 21 |
| Resistência abdominal | abdominais | **abaixo** | 22 |
| Saúde óssea | medicine_ball | **abaixo** | 23 |
| Saúde óssea | corrida_20m | **acima** (tempo) | 24 |

### 5.2 Desempenho — fraco, razoável, bom, muito bom, excelência

Categorias por percentis: Fraco (< P40), Razoável (P40–59), Bom (P60–79), Muito bom (P80–98), Excelência (> P98).

- **Maior é melhor** (6 min, sentar e alcançar, abdominais, salto, medicine ball): a tabela guarda o **valor mínimo**
  de cada categoria. Classificação = a categoria mais alta cujo mínimo o valor atinge (`valor ≥ mínimo`). Abaixo do
  mínimo de "razoável" → fraco.
- **Menor é melhor — regra invertida** (corrida de 20 m, quadrado 4×4): a tabela guarda o **valor máximo** (tempo)
  de cada categoria. Classificação = a categoria mais alta cujo máximo o valor não ultrapassa (`valor ≤ máximo`).
  Acima do máximo de "razoável" → fraco.

O sentido de cada teste está em `reference/catalogo-testes.json` (`sentido`) e é conferido contra a tabela ao carregar.

## 6. Convenções adotadas onde o manual é omisso ou inconsistente

Todas configuráveis/visíveis em `reference/` e listadas na tela **Tabelas de referência → Fonte e notas**.

### 6.1 Valor exatamente igual ao ponto de corte de saúde
O manual fala em "acima"/"abaixo" do corte sem tratar a igualdade, exceto na RCE (0,50 é saudável). Adotado para
todos os critérios: **igual ao corte = zona saudável** (`saude.regra_igualdade = "saudavel"` na tabela).

### 6.2 Precisão da RCE
O manual indica uma casa decimal para os índices (p. 9), mas o ponto de corte da RCE (p. 20) distingue 0,50 de 0,51.
Com uma casa, 0,505 e 0,54 virariam 0,5 e o risco nunca apareceria. Adotado: **duas casas**.

### 6.3 Faixas de desempenho sobrepostas (40 casos)
Em vários testes o fim de uma faixa é igual ao início da seguinte (ex.: corrida de 6 min, meninos, todas as idades:
"Bom" termina em 956 e "Muito bom" começa em 956). Adotado: **o valor de fronteira pertence à categoria superior**.
Casos: corrida_6min M 6–17; sentar_alcancar F 6–17; abdominais F 6–17; medicine_ball M 15–17; quadrado F 6.

### 6.4 Erro tipográfico no salto horizontal
A faixa "Excelência" do salto horizontal aparece como "≤ X" em todas as idades, o que é incompatível com as demais
faixas (o valor é o início da faixa mais alta). Adotado: **≥ X**.

## 7. Resultado de uma avaliação

`processar_avaliacao` / `processarAvaliacao` devolve, para cada item: valor (arredondado), situação (`registrado`,
`nao_realizado`, `pendente`, `calculado`, `indisponivel`), classificação de saúde e de desempenho (com o corte usado),
e um resumo (itens registrados, pendentes, não realizados, avaliação completa, quantos critérios em risco).

## 8. Limites de digitação (não são do PROESP-Br)

`validacao.min/max` de cada item no catálogo existem só para barrar erros evidentes (ex.: estatura 15 cm).
São definidos pelo FitScore e podem ser ajustados. Valores fora do limite são recusados no navegador **e** no servidor.

## 9. Protocolos para o público geral

### 9.1 Escolha do protocolo
Ao criar a avaliação, o app **sugere** o protocolo pela idade na data: entre os protocolos com `sugerir_por_idade`
(e o padrão, PROESP-Br) que cobrem a idade, o de faixa etária mais estreita; se nenhum cobrir, o **registro livre**.
Assim: 6–17 anos → PROESP-Br; 20 anos ou mais → Adultos; 0–5 e 18–19 anos → Registro livre. O avaliador pode escolher
outro protocolo; depois de criada a avaliação o protocolo **não muda** (a API recusa a troca com 422), para que a
classificação gravada continue coerente. Avaliações antigas permanecem no PROESP-Br.

O avaliador pode ainda desmarcar itens (`itens_selecionados`). Um índice entra quando todas as suas medidas entram.
Valores de itens não selecionados são recusados.

### 9.2 Classificação por faixas (`faixas`)
Usada pelo protocolo de adultos. Para cada item há uma lista ordenada de faixas (por sexo ou comum a ambos). A
primeira não tem limite inferior; cada uma das seguintes começa em `a_partir_de`, com `inclusivo: true` (≥) ou
`false` (>), conforme a redação da fonte. Cada faixa tem um nível visual (`adequado`, `atencao`, `alerta`, `neutro`).
O valor é arredondado à precisão do catálogo antes da comparação. O resultado (código da faixa) é gravado em
`resultados.faixa`.

### 9.3 Protocolo "Adultos — IMC, cintura e RCQ (OMS) e RCE" (`adultos-oms.json`, 20 anos ou mais)

| Item | Faixas | Fonte |
|---|---|---|
| IMC (ambos os sexos) | < 18,5 baixo peso · ≥ 18,5 peso normal · ≥ 25,0 sobrepeso · ≥ 30,0 obesidade | OMS, TRS 854 (1995), via NLiS (helpid=420): "age-independent for adult populations, and are the same for both genders" |
| Perímetro da cintura | H: > 94 cm risco aumentado · > 102 cm risco substancialmente aumentado; M: > 80 · > 88 | OMS, *Waist circumference and waist-hip ratio* (2008/2011) |
| RCQ | H: ≥ 0,90 · M: ≥ 0,85 risco substancialmente aumentado | idem |
| RCE (ambos os sexos) | ≥ 0,5 risco precoce à saúde | Ashwell & Gibson, *BMJ Open* 6:e010159 (2016) |

- Começa aos **20 anos** porque a OMS usa IMC-para-idade (escore z) de 5 a 19 anos.
- **Verificação da tabela da OMS sobre cintura/RCQ:** os valores foram conferidos pelo índice de busca do documento
  oficial e por reproduções secundárias; o PDF da OMS não pôde ser baixado no ambiente de desenvolvimento. O campo
  `verificacao` do JSON registra isso. Confira no original antes de uso clínico.
- **Não implementado** (por falta de fonte verificada ou por decisão de escopo): classes I–III de obesidade, magreza
  < 17, critérios específicos para pessoas idosas, normas de aptidão física para adultos. Os testes (preensão,
  flexões, prancha, salto vertical, 6 min, etc.) são **registrados sem classificação** e acompanhados pela evolução.
- Pontos de corte de **triagem populacional**, não diagnóstico individual (texto exibido na tela, no relatório e no PDF).

### 9.4 Protocolo "Registro livre" (`registro-livre.json`, qualquer idade)
Todos os itens do catálogo, nenhuma classificação. Serve para quem segue outro protocolo, para idades sem protocolo
classificatório e para acompanhar a evolução.

### 9.5 Itens acrescentados ao catálogo
Perímetros do quadril, braço, coxa e panturrilha; frequência cardíaca de repouso; preensão manual (kgf); flexões de
braço (repetições); prancha (s); salto vertical (cm); índice RCQ. Marcados com `"origem": "fitscore"`: o FitScore
**não** define procedimento padronizado para eles — a tela de Orientações mostra "sem procedimento padronizado" e pede
que o avaliador registre conforme o protocolo que adota e o descreva nas observações. Os limites de digitação de
massa (10–300 kg), estatura (80–230 cm) e cintura (35–200 cm) foram ampliados para incluir adultos.

## 10. Como verificar

```powershell
cd backend; .\.venv\Scripts\python.exe -m pytest tests/test_dominio_calculos.py -v
cd frontend; npx vitest run src/lib/classificacao.test.ts
```

Os testes incluem: casos do gabarito compartilhado (valores conferidos manualmente no PDF, inclusive valores
exatamente no ponto de corte e nas fronteiras sobrepostas); para **todos os testes, sexos e idades**, que as cinco
categorias de desempenho são alcançáveis; nas regras invertidas, que um tempo menor nunca recebe classificação pior;
idade na data (aniversário, 29/02); arredondamento; itens fora da faixa etária; dependências de IMC/RCE/RCQ; recusa
de tabelas malformadas; fronteiras de todas as faixas do protocolo de adultos (`casos-teste.json → faixas`, com
`inclusivo` ≥/>) e o protocolo sugerido por idade (`protocolo_sugerido`) — os mesmos casos no backend e no frontend.

**IMC e RCE no navegador × servidor.** O navegador calcula em ponto flutuante; o servidor, com `Decimal`. Como as
medidas têm 1 casa decimal, IMC = M·10⁵/H² e RCE = C/H são frações exatas (M, H, C inteiros). O teste de
`classificacao.test.ts` compara o cálculo do navegador com o arredondamento exato dessas frações (aritmética inteira,
`BigInt`) em 100 mil combinações aleatórias reprodutíveis dentro dos limites aceitos e em **todas** as fronteiras
exatas x,x5 do IMC — o resultado é idêntico em todos os casos.
