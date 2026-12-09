-- Critério crítico começa como atingido.
--
-- Para o padrão não atrapalhar quem desmarca um crítico, a avaliação passa a
-- gravar TODOS os critérios da matéria (com `met` verdadeiro ou falso), e não
-- apenas os atendidos. Assim dá para distinguir "ainda não avaliado" de
-- "avaliado com o crítico não atingido".
--
-- No diálogo, se o aluno ainda não tem nenhuma avaliação, os critérios
-- críticos vêm marcados; se já tem, vale o que foi salvo.

-- 1) Grava também os critérios não atingidos.
create or replace function public.save_criterion_assessments(
  p_class_subject_id uuid,
  p_student_id uuid,
  p_met_criterion_ids uuid[]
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
  v_total int;
  v_attained int;
  v_grade int;
  v_level int;
  v_met int;
  v_ids uuid[] := coalesce(p_met_criterion_ids, '{}'::uuid[]);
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

  if not exists (
    select 1
    from public.class_subjects cs
    join public.enrollments e on e.class_id = cs.class_id
    where cs.id = p_class_subject_id
      and e.student_id = p_student_id
      and e.status = 'active'
  ) then
    raise exception 'Aluno não está ativo nesta turma.';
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

  if exists (
    select 1
    from unnest(v_ids) as x(id)
    left join public.capability_criteria cc on cc.id = x.id
    left join public.subject_capabilities sc on sc.id = cc.capability_id
    where cc.id is null
       or sc.subject_id is distinct from v_subject_id
  ) then
    raise exception 'Um ou mais critérios não pertencem a esta matéria.';
  end if;

  delete from public.criterion_assessments
  where class_subject_id = p_class_subject_id
    and student_id = p_student_id;

  insert into public.criterion_assessments
    (criterion_id, student_id, class_subject_id, met, assessed_by, assessed_at)
  select cc.id,
         p_student_id,
         p_class_subject_id,
         (cc.id = any(v_ids)),
         auth.uid(),
         now()
  from public.capability_criteria cc
  join public.subject_capabilities sc on sc.id = cc.capability_id
  where sc.subject_id = v_subject_id;

  select count(*)::int into v_met
  from public.capability_criteria cc
  join public.subject_capabilities sc on sc.id = cc.capability_id
  where sc.subject_id = v_subject_id
    and cc.id = any(v_ids);

  select r.capabilities_total, r.capabilities_attained, r.grade, r.performance_level
    into v_total, v_attained, v_grade, v_level
  from public.student_grade_result(p_class_subject_id, p_student_id) r;

  insert into public.grades (student_id, class_subject_id, grade_value, updated_at)
  values (p_student_id, p_class_subject_id, v_grade, now())
  on conflict (student_id, class_subject_id)
  do update set grade_value = excluded.grade_value, updated_at = now();

  return jsonb_build_object(
    'met', v_met,
    'capabilities_total', v_total,
    'capabilities_attained', v_attained,
    'level', v_level,
    'grade', v_grade
  );
end;
$$;

grant execute on function public.save_criterion_assessments(uuid, uuid, uuid[]) to authenticated;

-- 2) Detalhe do aluno informa se o critério já foi avaliado.
drop function if exists public.student_criteria_detail(uuid, uuid);
create function public.student_criteria_detail(
  p_class_subject_id uuid,
  p_student_id uuid
)
returns table (
  capability_id uuid,
  capability_kind text,
  capability_position integer,
  capability_description text,
  criterion_id uuid,
  criterion_kind text,
  criterion_position integer,
  criterion_description text,
  met boolean,
  assessed boolean,
  capability_attained boolean,
  min_desirable_percent integer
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
       coalesce(a.met, false),
       a.id is not null,
       coalesce(st.attained, false),
       coalesce(s.min_desirable_percent, 60)
from public.class_subjects cs
join public.subjects s on s.id = cs.subject_id
join public.subject_capabilities sc on sc.subject_id = cs.subject_id
join public.capability_criteria cc on cc.capability_id = sc.id
left join public.criterion_assessments a
  on a.criterion_id = cc.id
 and a.student_id = p_student_id
 and a.class_subject_id = p_class_subject_id
left join public.student_capability_status(p_class_subject_id) st
  on st.student_id = p_student_id
 and st.capability_id = sc.id
where cs.id = p_class_subject_id
order by sc.kind, sc.position, cc.kind, cc.position;
$$;

grant execute on function public.student_criteria_detail(uuid, uuid) to authenticated;

-- 3) Resumo informa se o aluno já foi avaliado (mesmo com zero critérios).
drop function if exists public.class_criteria_summary(uuid);
create function public.class_criteria_summary(p_class_subject_id uuid)
returns table (
  student_id uuid,
  full_name text,
  roll_number integer,
  capabilities_total integer,
  capabilities_attained integer,
  criteria_total integer,
  criteria_met integer,
  assessed boolean,
  performance_level integer,
  grade integer
)
language sql
stable
security invoker
set search_path = public
as $$
select e.student_id,
       p.full_name,
       e.roll_number,
       r.capabilities_total,
       r.capabilities_attained,
       r.criteria_total,
       r.criteria_met,
       exists (
         select 1
         from public.criterion_assessments a
         where a.student_id = e.student_id
           and a.class_subject_id = p_class_subject_id
       ) as assessed,
       r.performance_level,
       r.grade
from public.enrollments e
join public.class_subjects cs
  on cs.id = p_class_subject_id
 and cs.class_id = e.class_id
join public.profiles p on p.id = e.student_id
cross join lateral public.student_grade_result(p_class_subject_id, e.student_id) r
where e.status = 'active'
order by coalesce(e.roll_number, 2147483647), p.full_name;
$$;

grant execute on function public.class_criteria_summary(uuid) to authenticated;

-- 4) Gera nota apenas para quem já foi avaliado.
create or replace function public.generate_grades_from_criteria(p_class_subject_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_subject_id uuid;
  v_teacher_id uuid;
  v_pending int;
  v_students int := 0;
  v_average numeric;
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
    raise exception 'Apenas o professor da matéria ou o coordenador pode gerar as notas.';
  end if;

  select count(*)::int into v_pending
  from public.subject_capabilities sc
  where sc.subject_id = v_subject_id
    and not exists (
      select 1 from public.capability_criteria cc where cc.capability_id = sc.id
    );

  if v_pending > 0 then
    raise exception 'A matéria tem % capacidade(s) sem critério. Complete os critérios antes de gerar as notas.', v_pending;
  end if;

  with summary as (
    select * from public.class_criteria_summary(p_class_subject_id)
  ),
  saved as (
    insert into public.grades (student_id, class_subject_id, grade_value, updated_at)
    select s.student_id, p_class_subject_id, s.grade, now()
    from summary s
    where s.assessed
    on conflict (student_id, class_subject_id)
    do update set grade_value = excluded.grade_value, updated_at = now()
    returning grade_value
  )
  select count(*)::int, round(avg(grade_value), 1)
    into v_students, v_average
  from saved;

  return jsonb_build_object(
    'students', v_students,
    'average', coalesce(v_average, 0)
  );
end;
$$;

grant execute on function public.generate_grades_from_criteria(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000800', 'criterio_critico_padrao_atingido')
on conflict (version) do update set name = excluded.name;
