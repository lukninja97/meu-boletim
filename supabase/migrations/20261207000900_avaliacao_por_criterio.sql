-- Avaliação por critério: lista os critérios da matéria e marca, para cada um,
-- quais alunos o atingiram (matriz critério × aluno).
--
-- A gravação recebe as linhas já montadas pela tela e faz upsert em
-- `criterion_assessments`, recalculando a nota dos alunos alterados.

create or replace function public.class_criteria_matrix(p_class_subject_id uuid)
returns table (
  capability_id uuid,
  capability_kind text,
  capability_position integer,
  capability_description text,
  criterion_id uuid,
  criterion_kind text,
  criterion_position integer,
  criterion_description text,
  student_id uuid,
  met boolean,
  assessed boolean
)
language sql
stable
security invoker
set search_path = public
as $$
select sc.id,
       sc.kind,
       sc.position,
       sc.description,
       cc.id,
       cc.kind,
       cc.position,
       cc.description,
       e.student_id,
       coalesce(a.met, false),
       a.id is not null
from public.class_subjects cs
join public.subject_capabilities sc on sc.subject_id = cs.subject_id
join public.capability_criteria cc on cc.capability_id = sc.id
join public.enrollments e
  on e.class_id = cs.class_id
 and e.status = 'active'
left join public.criterion_assessments a
  on a.criterion_id = cc.id
 and a.student_id = e.student_id
 and a.class_subject_id = cs.id
where cs.id = p_class_subject_id
order by sc.kind, sc.position, cc.kind, cc.position, e.roll_number nulls last, e.student_id;
$$;

grant execute on function public.class_criteria_matrix(uuid) to authenticated;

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

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000900', 'avaliacao_por_criterio')
on conflict (version) do update set name = excluded.name;
