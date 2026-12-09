-- Tabela de Níveis de Desempenho para montar as regras da nota.
--
-- Cada matéria pode ter a própria tabela. Cada linha (nível) tem:
--   * `level` — o nível (ex.: 10, 9, ... 1);
--   * `grade` — a nota (0 a 100) quando a regra casa;
--   * `critical_mode` e `desirable_mode`:
--       - `all`   = exige todos os critérios (críticos ou desejáveis);
--       - `any`   = não exige nada desse tipo;
--       - `range` = exige uma faixa (mín./máx., máx. nulo = sem teto).
--
-- Exemplo (como a tabela anexada): nível 10 = todos os críticos + todos os
-- desejáveis; níveis 9..5 = todos os críticos + faixas de desejáveis; níveis
-- 4..1 = faixas de críticos, sem exigência de desejáveis.
--
-- A nota do aluno usa a regra de maior `level` que casar. Se a matéria não
-- tiver nenhuma regra, continua valendo a fórmula antiga: porcentagem de
-- capacidades atingidas.

create table if not exists public.subject_grade_levels (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  level integer not null check (level > 0),
  grade integer not null check (grade between 0 and 100),
  description text not null default '',
  critical_mode text not null default 'range' check (critical_mode in ('any', 'all', 'range')),
  critical_min integer not null default 0 check (critical_min >= 0),
  critical_max integer check (critical_max is null or critical_max >= critical_min),
  desirable_mode text not null default 'range' check (desirable_mode in ('any', 'all', 'range')),
  desirable_min integer not null default 0 check (desirable_min >= 0),
  desirable_max integer check (desirable_max is null or desirable_max >= desirable_min),
  created_at timestamptz not null default now(),
  unique (subject_id, level)
);

create index if not exists idx_subject_grade_levels_subject
  on public.subject_grade_levels (subject_id, level desc);

alter table public.subject_grade_levels enable row level security;

-- Quem gerencia: coordenação ou professor que leciona a matéria.
create or replace function public.can_manage_subject(p_subject_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.has_role(auth.uid(), 'coordenador')
    or exists (
      select 1
      from public.class_subjects cs
      where cs.subject_id = p_subject_id
        and cs.teacher_id = auth.uid()
    );
$$;

grant execute on function public.can_manage_subject(uuid) to authenticated;

drop policy if exists "Authenticated view grade levels" on public.subject_grade_levels;
create policy "Authenticated view grade levels"
  on public.subject_grade_levels for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Staff manage grade levels" on public.subject_grade_levels;
create policy "Staff manage grade levels"
  on public.subject_grade_levels for all to authenticated
  using (public.can_manage_subject(subject_id))
  with check (public.can_manage_subject(subject_id));

grant select on public.subject_grade_levels to authenticated;

-- Resolve o nível/nota de um aluno a partir dos totais de critérios.
create or replace function public.resolve_grade_level(
  p_subject_id uuid,
  p_critical_met integer,
  p_critical_total integer,
  p_desirable_met integer,
  p_desirable_total integer
)
returns table (performance_level integer, grade integer, description text)
language sql
stable
security invoker
set search_path = public
as $$
  select gl.level, gl.grade, gl.description
  from public.subject_grade_levels gl
  where gl.subject_id = p_subject_id
    and case gl.critical_mode
          when 'any' then true
          when 'all' then p_critical_met = p_critical_total
          else p_critical_met >= gl.critical_min
               and (gl.critical_max is null or p_critical_met <= gl.critical_max)
        end
    and case gl.desirable_mode
          when 'any' then true
          when 'all' then p_desirable_met = p_desirable_total
          else p_desirable_met >= gl.desirable_min
               and (gl.desirable_max is null or p_desirable_met <= gl.desirable_max)
        end
  order by gl.level desc
  limit 1;
$$;

grant execute on function public.resolve_grade_level(uuid, integer, integer, integer, integer) to authenticated;

-- Resultado de um aluno: totais, nível e nota (regra quando existir; senão,
-- porcentagem de capacidades atingidas).
create or replace function public.student_grade_result(
  p_class_subject_id uuid,
  p_student_id uuid
)
returns table (
  performance_level integer,
  grade integer,
  capabilities_total integer,
  capabilities_attained integer,
  criteria_total integer,
  criteria_met integer,
  critical_total integer,
  critical_met integer,
  desirable_total integer,
  desirable_met integer
)
language sql
stable
security invoker
set search_path = public
as $$
with totals as (
  select
    count(*)::int as capabilities_total,
    count(*) filter (where attained)::int as capabilities_attained,
    coalesce(sum(critical_total), 0)::int as critical_total,
    coalesce(sum(critical_met), 0)::int as critical_met,
    coalesce(sum(desirable_total), 0)::int as desirable_total,
    coalesce(sum(desirable_met), 0)::int as desirable_met
  from public.student_capability_status(p_class_subject_id)
  where student_id = p_student_id
),
subject as (
  select cs.subject_id
  from public.class_subjects cs
  where cs.id = p_class_subject_id
),
rule as (
  select r.performance_level, r.grade
  from subject
  cross join lateral public.resolve_grade_level(
    subject.subject_id,
    (select critical_met from totals),
    (select critical_total from totals),
    (select desirable_met from totals),
    (select desirable_total from totals)
  ) r
)
select rule.performance_level,
       coalesce(
         rule.grade,
         case when totals.capabilities_total > 0
              then round(100.0 * totals.capabilities_attained / totals.capabilities_total)::int
              else 0
         end
       ) as grade,
       totals.capabilities_total,
       totals.capabilities_attained,
       totals.critical_total + totals.desirable_total,
       totals.critical_met + totals.desirable_met,
       totals.critical_total,
       totals.critical_met,
       totals.desirable_total,
       totals.desirable_met
from totals
left join rule on true;
$$;

grant execute on function public.student_grade_result(uuid, uuid) to authenticated;

-- Resumo por aluno agora inclui o nível de desempenho.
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

-- Recalcula a avaliação de um aluno usando a mesma regra.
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
  select distinct x.id, p_student_id, p_class_subject_id, true, auth.uid(), now()
  from unnest(v_ids) as x(id);

  get diagnostics v_met = row_count;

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

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000700', 'niveis_desempenho')
on conflict (version) do update set name = excluded.name;
