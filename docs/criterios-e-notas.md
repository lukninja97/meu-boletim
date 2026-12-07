# Critérios de avaliação e notas

Este documento registra o modelo criado para ligar **critérios** às **capacidades** do
plano de curso. É a base para a avaliação por capacidade e para o cálculo da nota da
matéria; a nota por critério ainda será implementada.

## Modelo

```
subjects 1─N subject_capabilities 1─N capability_criteria
```

| Campo | Regra |
| --- | --- |
| `capability_criteria.capability_id` | Critério pertence a **uma** capacidade (não é catálogo reutilizável). |
| `kind` | `desejavel` ou `critico`. |
| `position` | Ordem dentro do tipo; único por (`capability_id`, `kind`). |
| `description` | Texto do critério, obrigatório. |

O critério **Desejável** soma para o atendimento da capacidade. O **Crítico** é
obrigatório: se não for atendido, a capacidade não é atingida, independentemente dos
desejáveis.

## Regras

1. **Toda capacidade precisa de pelo menos um critério.** As capacidades importadas do
   plano nascem sem critério e ficam pendentes até o coordenador cadastrar o primeiro.
2. O banco impede excluir o **último** critério de uma capacidade
   (`capability_criteria_guard_delete`). Para trocar, edite o critério existente ou
   cadastre outro antes de excluir.
3. Enquanto a matéria tiver qualquer capacidade sem critério, o trigger
   `grades_require_criteria` **bloqueia inserir ou atualizar notas** da matéria. A
   mensagem informa o código da matéria e quantas capacidades faltam.
4. A tela **Matérias** mostra, por matéria, quantas capacidades estão sem critério e,
   ao abrir a lista, permite cadastrar/editar/excluir os critérios de cada capacidade.
5. Reimportar o plano de curso **preserva os critérios**: as capacidades são atualizadas
   pela chave (matéria, tipo, posição), mantendo o id. Capacidades removidas do plano
   levam seus critérios junto (cascade).
6. Matérias sem capacidades (por exemplo, cadastradas manualmente e sem plano) não são
   bloqueadas — não há capacidade pendente.

## Onde está

| Item | Arquivo |
| --- | --- |
| Tabela, view, triggers e RPC | `supabase/migrations/20261207000400_criterios_capacidades.sql` |
| Componente de edição | `src/components/CapabilityCriteria.tsx` |
| Tela | `src/pages/professor/Materias.tsx` |
| Tipos do Supabase | `src/integrations/supabase/types.ts` |

A view `subject_criteria_status` devolve, por matéria:

| Coluna | Significado |
| --- | --- |
| `capabilities` | Total de capacidades da matéria. |
| `criteria` | Total de critérios cadastrados. |
| `pending` | Capacidades **sem nenhum** critério. |

## Fluxo na tela

1. **Coordenador → Matérias.**
2. O badge da coluna **Critérios** mostra `N sem critério` enquanto houver pendência.
3. O ícone de lista abre as capacidades em abas (Básicas / Técnicas / Socioemocionais).
4. Em cada capacidade, cadastre critérios escolhendo **Desejável** ou **Crítico**.
5. Quando todas as capacidades da matéria tiverem ao menos um critério, o lançamento de
   notas é liberado.

## Testes executados

Em transação com `rollback` no banco de produção:

- excluir o único critério de uma capacidade → bloqueado;
- com dois critérios, excluir um → permitido;
- lançar nota com capacidade pendente → bloqueado;
- completar os critérios → nota liberada;
- reimportar o plano → id da capacidade e critério preservados, descrição atualizada.

## Próximos passos

- Registrar o **atendimento de cada critério por aluno** (`student_criterion_assessment`
  ou equivalente), com data e observação.
- Definir a regra de cálculo: capacidade atingida = todos os críticos atendidos e, no
  mínimo, os desejáveis acordados; nota da matéria = proporção de capacidades atingidas
  (ou outra fórmula definida pela coordenação).
- Exibir o detalhamento por capacidade/critério na tela de notas do professor e no
  boletim do aluno.
