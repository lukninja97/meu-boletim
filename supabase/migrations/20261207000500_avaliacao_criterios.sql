-- Avaliação dos critérios por aluno e geração da nota da matéria.
--
-- Fórmula (por capacidade):
--   * todos os critérios CRÍTICOS precisam estar atendidos;
--   * pelo menos `subjects.min_desirable_percent`% dos critérios DESEJÁVEIS
--     precisam estar atendidos (0 = só os críticos; 100 = todos).
-- A nota da matéria é a porcentagem de capacidades atingidas (0 a 100).
--
-- O professor marca os critérios atendidos por aluno; a gravação é transacional
-- e recalcula a nota do aluno. "Gerar notas" recalcula a turma inteira.

alter table public.subjects
  add column if not exists min_desirable_percent integer not null default 60
  check (min_desirable_percent between 0 and 100);

create table if not exists public.criterion_assessments (
  id uuid primary key default gen_random_uuid(),
  criterion_id uuid not null references public.capability_criteria(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  class_subject_id uuid not null references public.class_subjects(id) on delete cascade,
  met boolean not null default true,
  assessed_by uuid references auth.users(id) on delete set null,
  assessed_at timestamptz not null default now(),
  unique (student_id, class_subject_id, criterion_id)
);

create index if not exists idx_criterion_assessments_class_student
  on public.criterion_assessments (class_subject_id, student_id);

alter table public.criterion_assessments enable row level security;

drop policy if exists "View own or staff criterion assessments" on public.criterion_assessments;
create policy "View own or staff criterion assessments"
  on public.criterion_assessments for select to authenticated
  using (
    student_id = auth.uid()
    or public.has_role(auth.uid(), 'professor')
    or public.has_role(auth.uid(), 'coordenador')
  );

-- Escrita só pelas RPCs (security definer), que validam professor/coordenação.
grant select on public.criterion_assessments to authenticated;

-- Garante que o critério é da matéria do vínculo e que o aluno está ativo.
create or replace function public.criterion_assessments_validate()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.capability_criteria cc
    join public.subject_capabilities sc on sc.id = cc.capability_id
    join public.class_subjects cs on cs.id = new.class_subject_id
    where cc.id = new.criterion_id
      and sc.subject_id = cs.subject_id
  ) then
    raise exception 'O critério não pertence à matéria deste vínculo turma-matéria.';
  end if;

  if not exists (
    select 1
    from public.class_subjects cs
    join public.enrollments e on e.class_id = cs.class_id
    where cs.id = new.class_subject_id
      and e.student_id = new.student_id
      and e.status = 'active'
  ) then
    raise exception 'O aluno não está ativo nesta turma.';
  end if;

  return new;
end;
$$;

drop trigger if exists criterion_assessments_validate on public.criterion_assessments;
create trigger criterion_assessments_validate
before insert or update on public.criterion_assessments
for each row execute function public.criterion_assessments_validate();

-- Situação de cada capacidade por aluno (usada internamente e pelas telas).
create or replace function public.student_capability_status(p_class_subject_id uuid)
returns table (
  student_id uuid,
  capability_id uuid,
  kind text,
  capability_position integer,
  description text,
  critical_total integer,
  critical_met integer,
  desirable_total integer,
  desirable_met integer,
  attained boolean
)
language sql
stable
security invoker
set search_path = public
as $$
with cs as (
  select cs.id,
         cs.class_id,
         cs.subject_id,
         coalesce(s.min_desirable_percent, 60) as min_desirable_percent
  from public.class_subjects cs
  join public.subjects s on s.id = cs.subject_id
  where cs.id = p_class_subject_id
),
active_students as (
  select e.student_id
  from public.enrollments e
  join cs on cs.class_id = e.class_id
  where e.status = 'active'
),
caps as (
  select sc.id, sc.kind, sc.position, sc.description
  from public.subject_capabilities sc
  join cs on cs.subject_id = sc.subject_id
),
tally as (
  select st.student_id,
         c.id as capability_id,
         c.kind,
         c.position,
         c.description,
         count(cc.id) filter (where cc.kind = 'critico')::int as critical_total,
         count(cc.id) filter (where cc.kind = 'critico' and coalesce(a.met, false))::int as critical_met,
         count(cc.id) filter (where cc.kind = 'desejavel')::int as desirable_total,
         count(cc.id) filter (where cc.kind = 'desejavel' and coalesce(a.met, false))::int as desirable_met
  from active_students st
  cross join caps c
  left join public.capability_criteria cc on cc.capability_id = c.id
  left join public.criterion_assessments a
    on a.criterion_id = cc.id
   and a.student_id = st.student_id
   and a.class_subject_id = p_class_subject_id
  group by st.student_id, c.id, c.kind, c.position, c.description
)
select t.student_id,
       t.capability_id,
       t.kind,
       t.position,
       t.description,
       t.critical_total,
       t.critical_met,
       t.desirable_total,
       t.desirable_met,
       (
         (t.critical_total + t.desirable_total) > 0
         and t.critical_met = t.critical_total
         and (
           t.desirable_total = 0
           or t.desirable_met * 100 >= t.desirable_total * cs.min_desirable_percent
         )
       ) as attained
from tally t
cross join cs;
$$;

-- Uma linha por aluno com a nota calculada a partir dos critérios.
create or replace function public.class_criteria_summary(p_class_subject_id uuid)
returns table (
  student_id uuid,
  full_name text,
  roll_number integer,
  capabilities_total integer,
  capabilities_attained integer,
  criteria_total integer,
  criteria_met integer,
  grade integer
)
language sql
stable
security invoker
set search_path = public
as $$
with status as (
  select * from public.student_capability_status(p_class_subject_id)
),
per_student as (
  select s.student_id,
         count(*)::int as capabilities_total,
         count(*) filter (where s.attained)::int as capabilities_attained
  from status s
  group by s.student_id
),
criteria as (
  select s.student_id,
         count(cc.id)::int as criteria_total,
         count(cc.id) filter (where coalesce(a.met, false))::int as criteria_met
  from status s
  join public.capability_criteria cc on cc.capability_id = s.capability_id
  left join public.criterion_assessments a
    on a.criterion_id = cc.id
   and a.student_id = s.student_id
   and a.class_subject_id = p_class_subject_id
  group by s.student_id
)
select e.student_id,
       p.full_name,
       e.roll_number,
       ps.capabilities_total,
       ps.capabilities_attained,
       coalesce(cr.criteria_total, 0),
       coalesce(cr.criteria_met, 0),
       case when ps.capabilities_total > 0
            then round(100.0 * ps.capabilities_attained / ps.capabilities_total)::int
            else null
       end as grade
from public.enrollments e
join public.class_subjects cs
  on cs.id = p_class_subject_id
 and cs.class_id = e.class_id
join public.profiles p on p.id = e.student_id
join per_student ps on ps.student_id = e.student_id
left join criteria cr on cr.student_id = e.student_id
where e.status = 'active'
order by coalesce(e.roll_number, 2147483647), p.full_name;
$$;

-- Critérios de um aluno com o estado de atendimento (para o diálogo).
create or replace function public.student_criteria_detail(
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

-- Substitui a avaliação de um aluno e recalcula a nota dele.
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
  select distinct x.id, p_student_id, p_class_subject_id, true, auth.uid(), now()
  from unnest(v_ids) as x(id);

  get diagnostics v_met = row_count;

  select count(*)::int,
         count(*) filter (where st.attained)::int
    into v_total, v_attained
  from public.student_capability_status(p_class_subject_id) st
  where st.student_id = p_student_id;

  v_grade := case when v_total > 0
                  then round(100.0 * v_attained / v_total)::int
                  else 0 end;

  insert into public.grades (student_id, class_subject_id, grade_value, updated_at)
  values (p_student_id, p_class_subject_id, v_grade, now())
  on conflict (student_id, class_subject_id)
  do update set grade_value = excluded.grade_value, updated_at = now();

  return jsonb_build_object(
    'met', v_met,
    'capabilities_total', v_total,
    'capabilities_attained', v_attained,
    'grade', v_grade
  );
end;
$$;

-- Recalcula e grava a nota de todos os alunos ativos da matéria.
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
    where s.grade is not null
      and s.criteria_met > 0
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

grant execute on function public.student_capability_status(uuid) to authenticated;
grant execute on function public.class_criteria_summary(uuid) to authenticated;
grant execute on function public.student_criteria_detail(uuid, uuid) to authenticated;
grant execute on function public.save_criterion_assessments(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.generate_grades_from_criteria(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000500', 'avaliacao_criterios')
on conflict (version) do update set name = excluded.name;
