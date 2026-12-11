# Critérios de avaliação e notas

Este documento registra o modelo que liga **critérios** às **capacidades** do plano de
curso e o cálculo da **nota da matéria** a partir do atendimento desses critérios por
aluno.

## Modelo

```
subjects 1─N subject_capabilities 1─N capability_criteria
subjects 1─N subject_grade_levels
class_subjects 1─N criterion_assessments N─1 capability_criteria
enrollments (aluno) 1─N criterion_assessments
```

| Campo | Regra |
| --- | --- |
| `capability_criteria.capability_id` | Critério pertence a **uma** capacidade (não é catálogo reutilizável). |
| `kind` | `desejavel` ou `critico`. |
| `position` | Ordem dentro do tipo; único por (`capability_id`, `kind`). |
| `description` | Texto do critério, obrigatório. |

`criterion_assessments` grava o atendimento por aluno:

| Campo | Regra |
| --- | --- |
| `criterion_id` | Critério avaliado; precisa ser da matéria do vínculo (trigger valida). |
| `student_id` | Aluno ativo na turma (trigger valida). |
| `class_subject_id` | Vínculo turma-matéria do semestre. |
| `met` | `true` quando o aluno atendeu ao critério. |
| `assessed_by`, `assessed_at` | Quem avaliou e quando. |
| único | (`student_id`, `class_subject_id`, `criterion_id`). |

Só as RPCs `save_criterion_assessments` e `generate_grades_from_criteria` escrevem nessa
tabela; a policy de leitura libera o próprio aluno, professores e coordenação.

A avaliação grava **todos os critérios** da matéria, com `met` verdadeiro ou falso. Isso
distingue "ainda não avaliado" (nenhuma linha) de "avaliado com o critério não atingido"
(linha com `met = false`). Na primeira abertura, os critérios **Críticos** vêm marcados
como atingidos; o professor desmarca os que o aluno não atingiu.

## Nota pela Tabela de Níveis de Desempenho

Cada matéria pode ter uma **Tabela de Níveis de Desempenho** própria
(`subject_grade_levels`), montada em **Turma → Critérios → Regras de nota** (professor) ou
**Matérias → ícone de capacidades → Regras de nota** (coordenação).

Cada linha define:

| Campo | Regra |
| --- | --- |
| `level` | Número do nível (ex.: 10, 9, ... 1); único por matéria. |
| `grade` | Nota de 0 a 100 quando a regra casar. |
| `critical_mode` | `all` (todos os críticos), `any` (não exige) ou `range` (faixa). |
| `critical_min`, `critical_max` | Faixa de críticos; `critical_max` nulo = sem teto. |
| `desirable_mode`, `desirable_min`, `desirable_max` | O mesmo para os desejáveis. |
| `description` | Texto do nível (ex.: "Atingiu todos os críticos e de 5 a 7 desejáveis"). |

O aluno recebe a regra de **maior `level`** que casar com os totais de critérios
atendidos na matéria. A tabela de exemplo (botão **Usar tabela de exemplo**) reproduz o
modelo anexado:

| Nível | Nota | Críticos | Desejáveis |
| --- | --- | --- | --- |
| 10 | 100 | Todos | Todos |
| 9 | 90 | Todos | 8 a 9 |
| 8 | 80 | Todos | 5 a 7 |
| 7 | 70 | Todos | 3 a 4 |
| 6 | 60 | Todos | 1 a 2 |
| 5 | 50 | Todos | 0 |
| 4 | 40 | 9 a 11 | — |
| 3 | 30 | 5 a 8 | — |
| 2 | 20 | 1 a 4 | — |
| 1 | 10 | 0 | — |

## Fórmula alternativa (sem tabela)

Se a matéria **não tiver nenhuma regra** cadastrada, continua valendo a fórmula por
capacidades. Cada matéria tem `subjects.min_desirable_percent` (padrão **60%**, editável
em **Matérias → Configurar matéria**).

Uma capacidade é **atingida** quando:

1. todos os critérios **Críticos** estão atendidos; **e**
2. `desejáveis atendidos × 100 ≥ total de desejáveis × min_desirable_percent`
   (quando a capacidade não tem desejáveis, a condição 2 é ignorada).

A **nota da matéria** é a porcentagem de capacidades atingidas, arredondada:

```
nota = round(100 × capacidades atingidas / total de capacidades)
```

A geração é **por matéria**: cada vínculo turma-matéria tem uma única nota por aluno
(`grades` é única por `student_id` + `class_subject_id`). O botão **Gerar notas** recalcula
somente a matéria selecionada.

Exemplos com 9 capacidades e mínimo de 60%:

| Situação | Resultado |
| --- | --- |
| Todos os críticos e todos os desejáveis | 100 |
| Só os críticos (sem os desejáveis mínimos) | 0 |
| Críticos + exatamente 60% dos desejáveis | 100 |

## Regras

1. **Toda capacidade precisa de pelo menos um critério.** O professor da matéria pode
   criar, alterar e excluir capacidades; as que vierem da importação do plano nascem sem
   critério e ficam pendentes até o professor (ou a coordenação) cadastrar o primeiro.
2. O banco impede excluir o **último** critério de uma capacidade
   (`capability_criteria_guard_delete`).
3. Enquanto a matéria tiver qualquer capacidade sem critério, o trigger
   `grades_require_criteria` **bloqueia inserir ou atualizar notas** da matéria.
4. O cadastro fica disponível para o **professor responsável pela matéria**: na turma,
   aba **Critérios → Editar critérios**, agrupado por tipo de capacidade. A coordenação
   também pode cadastrar pela tela **Matérias**.
5. A policy `Staff manage capability criteria` permite ao professor escrever apenas nos
   critérios das capacidades de matérias que ele leciona; a coordenação escreve em todas.
   A policy `Staff manage subject capabilities` aplica a mesma regra às próprias
   capacidades (criar, alterar tipo/descrição e excluir).
6. Reimportar o plano de curso **preserva os critérios**: as capacidades são atualizadas
   pela chave (matéria, tipo, posição), mantendo o id.
7. Matérias sem capacidades não são bloqueadas — não há capacidade pendente.
8. A avaliação e a geração de notas são restritas ao **professor da matéria** e à
   **coordenação** (verificado nas RPCs `security definer`).
9. A **Tabela de Níveis de Desempenho** também é gerenciada pelo professor da matéria ou
   pela coordenação (`subject_grade_levels`). Se a matéria tiver tabela, ela prevalece;
   sem tabela, vale a fórmula por capacidades.

## Fluxo na tela

### Cadastro dos critérios (professor da matéria)

1. **Turma → Critérios** e escolha a matéria.
2. Se houver capacidade sem critério, o aviso traz o botão **Cadastrar critérios**; a
   qualquer momento use **Editar critérios**.
3. No topo do diálogo, use **Adicionar capacidade** para criar uma capacidade nova
   (escolha Básica, Técnica ou Socioemocional). Em cada capacidade, os ícones de lápis e
   lixeira **alteram** a descrição/tipo ou **excluem** a capacidade.
   Excluir uma capacidade remove junto os critérios e as avaliações lançadas nela.
4. Os critérios aparecem agrupados por capacidade (Básicas / Técnicas / Socioemocionais),
   com as pendentes já abertas. Em cada uma, cadastre critérios escolhendo **Desejável**
   ou **Crítico**; todo critério novo já vem como **Crítico** e você muda para Desejável
   quando for o caso.
5. As alterações do diálogo ficam em memória e são gravadas de uma vez ao sair do
   quadro (**Salvar e fechar**, X, clique fora ou Esc), sem recarregar a tela durante a
   edição. Se a gravação falhar, o diálogo continua aberto e mostra o erro.
6. Com todas as capacidades criterizadas, a avaliação e a geração de notas são liberadas
   na própria aba.

### Importar critérios do plano de ensino (PDF)

1. Na aba **Critérios** (ou no diálogo **Capacidades** da tela **Matérias**), clique em
   **Importar do plano de ensino**.
2. Selecione o PDF do **Instrumento de Registro**, com a coluna de capacidades e a coluna
   de critérios de avaliação. O arquivo é lido no navegador; nada é enviado para fora.
3. O sistema propõe a capacidade de destino de cada bloco do PDF. Confira e ajuste no
   seletor quando necessário; para capacidades que ainda não existem, escolha
   **Criar nova capacidade** e o tipo (Básica/Técnica/Socioemocional). Escolha
   **Desejável/Crítico** e desmarque o que não deve entrar. O PDF não indica o tipo dos
   critérios: todos entram como **Desejável**.
4. **Importar critérios** cria as capacidades marcadas como novas e adiciona os critérios
   às demais, sem apagar os já cadastrados. Capacidades do plano que não vieram no PDF
   continuam pendentes.
5. Reimportar o mesmo PDF duplica os critérios: ajuste a seleção antes de confirmar.

O PDF precisa ter **texto selecionável** (não pode ser digitalização/foto) e duas colunas:
as capacidades numeradas (ex.: `1. Preparar ambiente...`) à esquerda e os critérios de
avaliação à direita. Os critérios podem ser numerados (`1 - O aluno...`) ou apenas
frases (`O aluno...?`). Cabeçalhos, coluna de resultado Aluno/Docente, número de página e
a legenda são ignorados. Se a leitura não encontrar critérios, confira se o PDF é uma
imagem escaneada ou se os critérios não estão na coluna da direita.

A coordenação pode fazer o mesmo pela tela **Matérias**, que também permite configurar o
mínimo de desejáveis no ícone de engrenagem da matéria.

### Regras de nota (Tabela de Níveis de Desempenho)

1. Na aba **Critérios**, clique em **Regras de nota**.
2. Use **Usar tabela de exemplo** para criar os 10 níveis do modelo anexado ou
   **Adicionar nível** para montar a sua tabela.
3. Cada nível define o número, a nota, a condição dos críticos (todos / faixa / não exige),
   a condição dos desejáveis e a descrição.
4. Ao salvar uma avaliação, o sistema escolhe o nível de maior número que casar e grava a
   nota correspondente em `grades`.
5. As regras valem para todas as turmas daquela matéria.

### Avaliação por aluno (professor / coordenação)

1. **Turma → Critérios**.
2. Escolha a matéria. A tabela mostra por aluno: capacidades atingidas, critérios
   atendidos, nota prevista e situação.
3. **Avaliar** abre os critérios agrupados por capacidade. Na primeira avaliação, os
   **Críticos** já vêm marcados; desmarque os não atingidos. O rodapé mostra a **nota
   prevista** antes de salvar.
4. **Salvar avaliação** regrava os critérios do aluno e atualiza a nota da matéria.
5. **Gerar notas** recalcula e grava a nota de todos os alunos ativos da matéria na
   tabela `grades`, que alimenta a matriz **Alunos e notas**, o boletim do aluno e o
   fechamento do semestre.
6. A nota gerada usa o mesmo espaço da nota manual (uma nota por matéria); ao salvar
   uma avaliação ou gerar notas, ela é sobrescrita pelo cálculo dos critérios.

### Avaliação por critério (professor / coordenação)

Além da avaliação aluno a aluno, a aba **Critérios** tem o botão **Avaliar por critério**.

1. A tela lista os **critérios** agrupados por capacidade; cada coluna é um aluno da turma.
2. Marque, em cada critério, quais alunos o atingiram. Os botões **Todos** e **Nenhum** da
   linha marcam a turma inteira naquele critério.
3. Células ainda não avaliadas aparecem com o padrão (críticos marcados). Ao avaliar um
   aluno, os críticos que ficaram nesse padrão são gravados como atingidos; quem não teve
   nenhuma marcação continua **sem avaliação**.
4. **Salvar avaliação** grava as marcações em `criterion_assessments` e recalcula a nota
   dos alunos alterados.
5. Para salvar é preciso que todas as capacidades da matéria já tenham critério.

## Banco

| Item | Definido em |
| --- | --- |
| `capability_criteria`, view, triggers e importação | `supabase/migrations/20261207000400_criterios_capacidades.sql` |
| `criterion_assessments`, funções e geração de notas | `supabase/migrations/20261207000500_avaliacao_criterios.sql` |
| Permissão do professor para cadastrar critérios | `supabase/migrations/20261207000600_professor_cadastra_criterios.sql` |
| Tabela de Níveis de Desempenho e cálculo da nota por nível | `supabase/migrations/20261207000700_niveis_desempenho.sql` |
| Crítico começa atingido e gravação de todos os critérios | `supabase/migrations/20261207000800_criterio_critico_padrao_atingido.sql` |
| Avaliação por critério (matriz critério × aluno) | `supabase/migrations/20261207000900_avaliacao_por_criterio.sql` |
| Críticos padrão gravados na matriz e recálculo das notas | `supabase/migrations/20261211000000_criticos_padrao_na_avaliacao.sql` |
| Gravação do quadro de critérios em lote (ao fechar o modal) | `supabase/migrations/20261211000200_salvar_criterios_em_lote.sql` |

### Funções

| Função | Papel |
| --- | --- |
| `student_capability_status(p_class_subject_id)` | Situação de cada capacidade por aluno (críticos/desejáveis atendidos, atingida). |
| `class_criteria_summary(p_class_subject_id)` | Uma linha por aluno com totais e nota calculada (sem gravar). |
| `student_criteria_detail(p_class_subject_id, p_student_id)` | Critérios do aluno com o estado de atendimento, para o diálogo. |
| `class_criteria_matrix(p_class_subject_id)` | Critérios × alunos da turma com `met` e `assessed`, para a avaliação por critério. |
| `save_class_criterion_assessments(p_class_subject_id, p_rows)` | Grava as marcações da matriz em `criterion_assessments` e recalcula a nota dos alunos alterados. |
| `save_criterion_assessments(p_class_subject_id, p_student_id, p_met_criterion_ids)` | Substitui a avaliação do aluno, valida a matéria e grava a nota. |
| `save_subject_criteria(p_subject_id, ...)` | Grava em lote o rascunho do quadro de critérios (capacidades/critérios novos, alterados e removidos). |
| `generate_grades_from_criteria(p_class_subject_id)` | Recalcula e grava a nota de todos os alunos ativos; devolve alunos e média. |
| `resolve_grade_level(subject_id, crit_met, crit_total, des_met, des_total)` | Escolhe o nível de maior número que casa com os totais de critérios. |
| `student_grade_result(class_subject_id, student_id)` | Totais do aluno, nível e nota (tabela de níveis ou fórmula alternativa). |

A view `subject_criteria_status` devolve, por matéria: `capabilities` (total),
`criteria` (cadastrados) e `pending` (capacidades sem nenhum critério).

## Testes executados

Em transação com `rollback` no banco de produção:

- excluir o único critério de uma capacidade → bloqueado;
- com dois critérios, excluir um → permitido;
- lançar nota com capacidade pendente → bloqueado;
- completar os critérios → nota liberada;
- reimportar o plano → id da capacidade e critério preservados, descrição atualizada;
- aluno com todos os critérios → nota 100;
- aluno só com os críticos e mínimo de 60% → nota 0;
- aluno com críticos + 50% dos desejáveis → nota 0 com mínimo 60 e nota 100 com mínimo 50;
- `save_criterion_assessments` grava a nota em `grades`;
- `generate_grades_from_criteria` grava os 3 alunos avaliados e devolve média 66,7;
- professor insere critério numa capacidade de matéria que leciona → permitido;
- professor tenta inserir em matéria de outro professor → bloqueado pela RLS;
- tabela de níveis: aluno com tudo → nível 10/nota 100; só críticos → nível 5/nota 50;
  nenhum critério → nível 1/nota 10;
- sem tabela de níveis, a nota volta à fórmula por capacidades (100 e 0 nos mesmos casos);
- avaliar com todos os críticos desmarcados grava as linhas com `met = false` e mantém o
  aluno como avaliado; **Gerar notas** grava apenas alunos avaliados;
- avaliação por critério: matriz devolve critérios × alunos; salvar aluno1 com tudo → nota
  100 e 18 linhas `met`; salvar aluno2 só com críticos falsos → nota 0 e 9 linhas;
  critério de outra matéria → bloqueado.

## Próximos passos

- Testar o fluxo logado de ponta a ponta no navegador (professor e coordenação).
- Exibir o detalhamento por capacidade/critério no boletim do aluno.
- Opcional: copiar critérios entre matérias equivalentes (`PBE1`/`PBE2`,
  `PSOF1`/`PSOF2`), que hoje precisam ser cadastrados separadamente.
- Definir se a nota gerada deve impedir edição manual posterior na matriz.
