-- Na matriz por critério, o crítico começa marcado. Quando o professor avalia
-- um aluno e deixa o crítico nesse padrão, a marcação precisa ser gravada:
-- antes ela só entrava na nota se o professor clicasse no crítico, e o aluno
-- ficava com zero críticos avaliados (nota 10 na tabela de níveis).
--
-- 1. A gravação da matriz passa a completar os críticos ainda não avaliados
--    como atingidos para os alunos que tiveram alguma marcação salva.
-- 2. Corrige as avaliações já existentes e recalcula as notas.

create or replace function public.save_class_criterion_assessments(
  p_class_subject_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_subject_id uuid;
  v_teacher_id uuid;
  v_pending int;
  v_student uuid;
  v_students int := 0;
  v_grade int;
  v_level int;
  v_total int;
  v_attained int;
  v_rows int;
begin
  select cs.subject_id, cs.teacher_id
    into v_subject_id, v_teacher_id
  from public.class_subjects cs
  where cs.id = p_class_subject_id;

  if not found then
    raise exception 'Vínculo turma-matéria não encontrado.';
  end if;

  if auth.uid() is not null
     and not public.has_role(auth.uid(), 'coordenador')
     and v_teacher_id is distinct from auth.uid() then
    raise exception 'Apenas o professor da matéria ou o coordenador pode avaliar os critérios.';
  end if;

  select count(*)::int into v_pending
  from public.subject_capabilities sc
  where sc.subject_id = v_subject_id
    and not exists (
      select 1 from public.capability_criteria cc where cc.capability_id = sc.id
    );

  if v_pending > 0 then
    raise exception 'A matéria tem % capacidade(s) sem critério. Complete os critérios antes de avaliar.', v_pending;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return jsonb_build_object('students', 0, 'rows', 0);
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as r(student_id uuid, criterion_id uuid, met boolean)
    where r.student_id is null or r.criterion_id is null
  ) then
    raise exception 'Linha de avaliação inválida.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as r(student_id uuid, criterion_id uuid, met boolean)
    where not exists (
      select 1
      from public.class_subjects cs
      join public.enrollments e on e.class_id = cs.class_id
      where cs.id = p_class_subject_id
        and e.student_id = r.student_id
        and e.status = 'active'
    )
  ) then
    raise exception 'Um ou mais alunos não estão ativos nesta turma.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as r(student_id uuid, criterion_id uuid, met boolean)
    where not exists (
      select 1
      from public.class_subjects cs
      join public.subject_capabilities sc on sc.subject_id = cs.subject_id
      join public.capability_criteria cc on cc.capability_id = sc.id
      where cs.id = p_class_subject_id
        and cc.id = r.criterion_id
    )
  ) then
    raise exception 'Um ou mais critérios não pertencem a esta matéria.';
  end if;

  insert into public.criterion_assessments
    (criterion_id, student_id, class_subject_id, met, assessed_by, assessed_at)
  select r.criterion_id, r.student_id, p_class_subject_id, coalesce(r.met, false), auth.uid(), now()
  from jsonb_to_recordset(p_rows) as r(student_id uuid, criterion_id uuid, met boolean)
  on conflict (student_id, class_subject_id, criterion_id)
  do update set
    met = excluded.met,
    assessed_by = excluded.assessed_by,
    assessed_at = excluded.assessed_at;

  get diagnostics v_rows = row_count;

  -- Críticos que continuam no padrão "atingido" entram junto com a avaliação.
  insert into public.criterion_assessments
    (criterion_id, student_id, class_subject_id, met, assessed_by, assessed_at)
  select cc.id, r.student_id, p_class_subject_id, true, auth.uid(), now()
  from (
    select distinct student_id
    from jsonb_to_recordset(p_rows) as x(student_id uuid, criterion_id uuid, met boolean)
  ) r
  join public.subject_capabilities sc on sc.subject_id = v_subject_id
  join public.capability_criteria cc
    on cc.capability_id = sc.id
   and cc.kind = 'critico'
  on conflict (student_id, class_subject_id, criterion_id) do nothing;

  for v_student in
    select distinct r.student_id
    from jsonb_to_recordset(p_rows) as r(student_id uuid, criterion_id uuid, met boolean)
  loop
    select g.capabilities_total, g.capabilities_attained, g.grade, g.performance_level
      into v_total, v_attained, v_grade, v_level
    from public.student_grade_result(p_class_subject_id, v_student) g;

    insert into public.grades (student_id, class_subject_id, grade_value, updated_at)
    values (v_student, p_class_subject_id, v_grade, now())
    on conflict (student_id, class_subject_id)
    do update set grade_value = excluded.grade_value, updated_at = now();

    v_students := v_students + 1;
  end loop;

  return jsonb_build_object('students', v_students, 'rows', v_rows);
end;
$$;

grant execute on function public.save_class_criterion_assessments(uuid, jsonb) to authenticated;

-- Corrige quem já foi avaliado pela matriz antes desta regra: para cada aluno
-- com alguma avaliação na matéria, grava como atingido o crítico que ficou sem
-- linha (ou seja, permaneceu no padrão marcado da tela).
with evaluated as (
  select distinct a.student_id, a.class_subject_id
  from public.criterion_assessments a
),
missing as (
  select e.student_id, e.class_subject_id, cc.id as criterion_id
  from evaluated e
  join public.class_subjects cs on cs.id = e.class_subject_id
  join public.subject_capabilities sc on sc.subject_id = cs.subject_id
  join public.capability_criteria cc
    on cc.capability_id = sc.id
   and cc.kind = 'critico'
  where not exists (
    select 1
    from public.criterion_assessments a
    where a.student_id = e.student_id
      and a.class_subject_id = e.class_subject_id
      and a.criterion_id = cc.id
  )
)
insert into public.criterion_assessments
  (criterion_id, student_id, class_subject_id, met, assessed_by, assessed_at)
select criterion_id, student_id, class_subject_id, true, null, now()
from missing
on conflict (student_id, class_subject_id, criterion_id) do nothing;

-- Recalcula a nota de quem já tem avaliação para refletir os críticos padrão.
insert into public.grades (student_id, class_subject_id, grade_value, updated_at)
select a.student_id, a.class_subject_id, r.grade, now()
from (
  select distinct student_id, class_subject_id
  from public.criterion_assessments
) a
cross join lateral public.student_grade_result(a.class_subject_id, a.student_id) r
on conflict (student_id, class_subject_id)
do update set grade_value = excluded.grade_value, updated_at = now();

insert into supabase_migrations.schema_migrations (version, name)
values ('20261211000000', 'criticos_padrao_na_avaliacao')
on conflict (version) do update set name = excluded.name;
