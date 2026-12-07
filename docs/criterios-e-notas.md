# Critérios de avaliação e notas

Este documento registra o modelo que liga **critérios** às **capacidades** do plano de
curso e o cálculo da **nota da matéria** a partir do atendimento desses critérios por
aluno.

## Modelo

```
subjects 1─N subject_capabilities 1─N capability_criteria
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

## Fórmula da nota

Cada matéria tem `subjects.min_desirable_percent` (padrão **60%**, editável em
**Matérias → Configurar matéria**).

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

1. **Toda capacidade precisa de pelo menos um critério.** As capacidades importadas do
   plano nascem sem critério e ficam pendentes até o coordenador cadastrar o primeiro.
2. O banco impede excluir o **último** critério de uma capacidade
   (`capability_criteria_guard_delete`).
3. Enquanto a matéria tiver qualquer capacidade sem critério, o trigger
   `grades_require_criteria` **bloqueia inserir ou atualizar notas** da matéria.
4. A tela **Matérias** mostra as capacidades sem critério e permite cadastrar, editar e
   excluir critérios (Básicas / Técnicas / Socioemocionais).
5. Reimportar o plano de curso **preserva os critérios**: as capacidades são atualizadas
   pela chave (matéria, tipo, posição), mantendo o id.
6. Matérias sem capacidades não são bloqueadas — não há capacidade pendente.
7. A avaliação e a geração de notas são restritas ao **professor da matéria** e à
   **coordenação** (verificado nas RPCs `security definer`).

## Fluxo na tela

### Cadastro dos critérios (coordenação)

1. **Matérias** → badge **Critérios** mostra `N sem critério` enquanto houver pendência.
2. O ícone de lista abre as capacidades em abas (Básicas / Técnicas / Socioemocionais).
3. Em cada capacidade, cadastre critérios escolhendo **Desejável** ou **Crítico**.
4. Configure o mínimo de desejáveis no ícone de engrenagem da matéria.
5. Com todas as capacidades criterizadas, a avaliação e as notas são liberadas.

### Avaliação por aluno (professor / coordenação)

1. **Turma → Critérios**.
2. Escolha a matéria. A tabela mostra por aluno: capacidades atingidas, critérios
   atendidos, nota prevista e situação.
3. **Avaliar** abre os critérios agrupados por capacidade. Marque os atendidos; o rodapé
   mostra a **nota prevista** antes de salvar.
4. **Salvar avaliação** regrava os critérios do aluno e atualiza a nota da matéria.
5. **Gerar notas** recalcula e grava a nota de todos os alunos ativos da matéria na
   tabela `grades`, que alimenta a matriz **Alunos e notas**, o boletim do aluno e o
   fechamento do semestre.
6. A nota gerada usa o mesmo espaço da nota manual (uma nota por matéria); ao salvar
   uma avaliação ou gerar notas, ela é sobrescrita pelo cálculo dos critérios.

## Banco

| Item | Definido em |
| --- | --- |
| `capability_criteria`, view, triggers e importação | `supabase/migrations/20261207000400_criterios_capacidades.sql` |
| `criterion_assessments`, funções e geração de notas | `supabase/migrations/20261207000500_avaliacao_criterios.sql` |

### Funções

| Função | Papel |
| --- | --- |
| `student_capability_status(p_class_subject_id)` | Situação de cada capacidade por aluno (críticos/desejáveis atendidos, atingida). |
| `class_criteria_summary(p_class_subject_id)` | Uma linha por aluno com totais e nota calculada (sem gravar). |
| `student_criteria_detail(p_class_subject_id, p_student_id)` | Critérios do aluno com o estado de atendimento, para o diálogo. |
| `save_criterion_assessments(p_class_subject_id, p_student_id, p_met_criterion_ids)` | Substitui a avaliação do aluno, valida a matéria e grava a nota. |
| `generate_grades_from_criteria(p_class_subject_id)` | Recalcula e grava a nota de todos os alunos ativos; devolve alunos e média. |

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
- `generate_grades_from_criteria` grava os 3 alunos avaliados e devolve média 66,7.

## Próximos passos

- Testar o fluxo logado de ponta a ponta no navegador (professor e coordenação).
- Exibir o detalhamento por capacidade/critério no boletim do aluno.
- Opcional: copiar critérios entre matérias equivalentes (`PBE1`/`PBE2`,
  `PSOF1`/`PSOF2`), que hoje precisam ser cadastrados separadamente.
- Definir se a nota gerada deve impedir edição manual posterior na matriz.
