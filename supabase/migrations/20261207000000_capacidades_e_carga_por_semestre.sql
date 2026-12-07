-- Plano de curso: capacidades e carga horária por semestre.
--
-- 1. Uma matéria pode atravessar dois semestres (no curso DEV, `PEND`, `PPDM` e
--    `PSOF2` aparecem no 3º e no 4º semestre com metade da carga em cada um).
--    A carga de cada semestre fica no vínculo (`course_subjects.workload_hours`)
--    e é copiada para a turma (`class_subjects.workload_hours`), com fallback
--    para a carga total da matéria.
-- 2. `close_semester` passava a validar `aulas dadas >= subjects.total_lessons`.
--    Com a matéria dividida, um semestre de 75h de PEND (100 aulas) seria
--    comparado com as 200 aulas do total e o fechamento travaria. A validação
--    passa a usar a carga do vínculo.
-- 3. Novas tabelas para a importação do Plano de Curso: capacidades das matérias
--    e histórico das importações.

alter table public.courses add column if not exists total_hours integer;
alter table public.courses add column if not exists eixo_tecnologico text;
alter table public.courses add column if not exists habilitation text;

alter table public.course_subjects add column if not exists workload_hours integer;
alter table public.class_subjects add column if not exists workload_hours integer;

create table if not exists public.subject_capabilities (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  kind text not null check (kind in ('basica', 'tecnica', 'socioemocional')),
  position integer not null check (position > 0),
  description text not null check (length(btrim(description)) > 0),
  created_at timestamptz default now(),
  unique (subject_id, kind, position)
);

create index if not exists idx_subject_capabilities_subject
  on public.subject_capabilities (subject_id);

create table if not exists public.course_plan_imports (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  file_name text not null,
  file_hash text,
  ucs_count integer not null default 0,
  warnings jsonb not null default '[]'::jsonb,
  imported_by uuid references auth.users(id),
  created_at timestamptz default now()
);

alter table public.subject_capabilities enable row level security;
alter table public.course_plan_imports enable row level security;

drop policy if exists "Authenticated view subject capabilities" on public.subject_capabilities;
create policy "Authenticated view subject capabilities"
  on public.subject_capabilities for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Coordinators manage subject capabilities" on public.subject_capabilities;
create policy "Coordinators manage subject capabilities"
  on public.subject_capabilities for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

drop policy if exists "Coordinators view plan imports" on public.course_plan_imports;
create policy "Coordinators view plan imports"
  on public.course_plan_imports for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

drop policy if exists "Coordinators manage plan imports" on public.course_plan_imports;
create policy "Coordinators manage plan imports"
  on public.course_plan_imports for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

-- Aulas esperadas a partir de uma carga em horas (aula de 45 min).
create or replace function public.workload_lessons(p_hours integer)
returns integer
language sql
immutable
as $$
  select case when p_hours is null then null else round(p_hours * 60 / 45.0)::integer end
$$;

grant execute on function public.workload_lessons(integer) to authenticated;

create or replace function public.close_semester(p_class_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_class record;
  v_current int;
  v_next int;
  v_total int;
  v_missing text;
  v_links int;
begin
  select * into v_class from public.classes where id = p_class_id for update;
  if not found then
    raise exception 'Turma não encontrada.';
  end if;

  v_current := v_class.semester;

  if not exists (
    select 1 from public.class_semesters
    where class_id = p_class_id and semester_number = v_current and status = 'ativo'
  ) then
    raise exception 'O %º semestre não está ativo.', v_current;
  end if;

  select count(*) into v_links
  from public.class_subjects cs
  where cs.class_id = p_class_id
    and (cs.semester_number is null or cs.semester_number = v_current);
  if v_links = 0 then
    raise exception 'Nenhuma matéria vinculada a este semestre.';
  end if;

  select string_agg(s.code, ', ' order by s.code) into v_missing
  from public.class_subjects cs
  join public.subjects s on s.id = cs.subject_id
  where cs.class_id = p_class_id
    and (cs.semester_number is null or cs.semester_number = v_current)
    and coalesce(cs.workload_hours, s.workload_hours) is null;
  if v_missing is not null then
    raise exception 'Defina a carga horária das matérias: %.', v_missing;
  end if;

  select string_agg(
           s.code || ' (' || t.taught || '/' ||
           public.workload_lessons(coalesce(cs.workload_hours, s.workload_hours)) || ')',
           ', ' order by s.code)
    into v_missing
  from public.class_subjects cs
  join public.subjects s on s.id = cs.subject_id
  cross join lateral (
    select coalesce(sum(d.total), 0)::int as taught
    from (
      select a.attendance_date, max(a.total_classes) as total
      from public.attendance a
      where a.class_subject_id = cs.id
      group by a.attendance_date
    ) d
  ) t
  where cs.class_id = p_class_id
    and (cs.semester_number is null or cs.semester_number = v_current)
    and coalesce(cs.workload_hours, s.workload_hours) is not null
    and t.taught < public.workload_lessons(coalesce(cs.workload_hours, s.workload_hours));
  if v_missing is not null then
    raise exception 'Aulas dadas insuficientes em: %.', v_missing;
  end if;

  select string_agg(p.full_name || ' (' || s.code || ')', ', ' order by p.full_name, s.code)
    into v_missing
  from public.enrollments e
  join public.profiles p on p.id = e.student_id
  cross join public.class_subjects cs
  join public.subjects s on s.id = cs.subject_id
  where e.class_id = p_class_id
    and e.status = 'active'
    and cs.class_id = p_class_id
    and (cs.semester_number is null or cs.semester_number = v_current)
    and not exists (
      select 1 from public.grades g
      where g.student_id = e.student_id and g.class_subject_id = cs.id
    );
  if v_missing is not null then
    raise exception 'Alunos sem nota: %.', v_missing;
  end if;

  select coalesce(c.total_semesters, (select count(*) from public.class_semesters s where s.class_id = p_class_id))
    into v_total
  from public.courses c
  where c.id = v_class.course_id;

  update public.class_semesters
     set status = 'concluido', closed_at = now()
   where class_id = p_class_id and semester_number = v_current;

  v_next := v_current + 1;
  if v_total is not null and v_next > v_total then
    return jsonb_build_object('finished', true, 'semester', v_current);
  end if;

  if not exists (
    select 1 from public.class_semesters
    where class_id = p_class_id and semester_number = v_next
  ) then
    return jsonb_build_object('finished', true, 'semester', v_current);
  end if;

  -- Herda o professor de matérias repetidas e leva junto a carga do semestre.
  insert into public.class_subjects (class_id, subject_id, teacher_id, semester_number, workload_hours)
  select p_class_id, crs.subject_id,
         (select cs.teacher_id
            from public.class_subjects cs
           where cs.class_id = p_class_id
             and cs.subject_id = crs.subject_id
             and cs.semester_number = v_current
           limit 1),
         v_next,
         crs.workload_hours
  from public.course_subjects crs
  where crs.course_id = v_class.course_id
    and crs.semester_number = v_next
  on conflict do nothing;

  update public.class_semesters
     set status = 'ativo'
   where class_id = p_class_id and semester_number = v_next;

  update public.classes set semester = v_next where id = p_class_id;

  return jsonb_build_object('finished', false, 'semester', v_next);
end;
$$;

grant execute on function public.close_semester(uuid) to authenticated;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000000', 'capacidades_e_carga_por_semestre')
on conflict (version) do update set name = excluded.name;
