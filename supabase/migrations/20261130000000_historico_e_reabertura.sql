-- Histórico por semestre e reabertura segura.
--
-- 1. `class_subjects` tinha `unique (class_id, subject_id)`, sem o semestre:
--    se a grade do próximo semestre repetisse uma matéria, o fechamento
--    falhava no insert. O índice passa a considerar o semestre.
-- 2. O fechamento agora roda em uma RPC transacional, validando carga horária
--    e notas no servidor, herdando o professor de matérias repetidas e sem
--    deixar estado parcial se algo falhar.
-- 3. `reopen_semester` reabre o semestre anterior ao ativo (ou o último, quando
--    o curso terminou), desde que o semestre seguinte não tenha notas/chamadas.

alter table public.class_subjects
  drop constraint if exists class_subjects_class_id_subject_id_key;

alter table public.class_subjects
  drop constraint if exists class_subjects_class_subject_semester_key;

alter table public.class_subjects
  add constraint class_subjects_class_subject_semester_key
  unique (class_id, subject_id, semester_number);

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
    and s.total_lessons is null;
  if v_missing is not null then
    raise exception 'Defina a carga horária das matérias: %.', v_missing;
  end if;

  select string_agg(s.code || ' (' || t.taught || '/' || s.total_lessons || ')', ', ' order by s.code)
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
    and s.total_lessons is not null
    and t.taught < s.total_lessons;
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

  insert into public.class_subjects (class_id, subject_id, teacher_id, semester_number)
  select p_class_id, crs.subject_id,
         (select cs.teacher_id
            from public.class_subjects cs
           where cs.class_id = p_class_id
             and cs.subject_id = crs.subject_id
             and cs.semester_number = v_current
           limit 1),
         v_next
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

create or replace function public.reopen_semester(p_class_id uuid, p_semester int default null)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_class record;
  v_semester int;
  v_next int;
  v_status text;
  v_next_status text;
  v_data int;
begin
  select * into v_class from public.classes where id = p_class_id for update;
  if not found then
    raise exception 'Turma não encontrada.';
  end if;

  if p_semester is null then
    select max(semester_number) into v_semester
    from public.class_semesters
    where class_id = p_class_id
      and status = 'concluido'
      and semester_number in (v_class.semester - 1, v_class.semester);
  else
    v_semester := p_semester;
  end if;

  if v_semester is null then
    raise exception 'Nenhum semestre concluído para reabrir.';
  end if;

  if v_semester not in (v_class.semester - 1, v_class.semester) then
    raise exception 'Só é possível reabrir o semestre anterior ao ativo.';
  end if;

  select status into v_status
  from public.class_semesters
  where class_id = p_class_id and semester_number = v_semester;
  if v_status is distinct from 'concluido' then
    raise exception 'O %º semestre não está concluído.', v_semester;
  end if;

  v_next := v_semester + 1;

  select status into v_next_status
  from public.class_semesters
  where class_id = p_class_id and semester_number = v_next;

  if v_next_status = 'concluido' then
    raise exception 'O %º semestre já está concluído.', v_next;
  end if;

  select count(*) into v_data
  from public.class_subjects cs
  where cs.class_id = p_class_id
    and cs.semester_number = v_next
    and (
      exists (select 1 from public.grades g where g.class_subject_id = cs.id)
      or exists (select 1 from public.attendance a where a.class_subject_id = cs.id)
    );
  if v_data > 0 then
    raise exception 'O %º semestre já tem notas ou chamadas lançadas; não é possível reabrir o %º.', v_next, v_semester;
  end if;

  delete from public.class_subjects
   where class_id = p_class_id and semester_number = v_next;

  update public.class_semesters
     set status = 'pendente'
   where class_id = p_class_id and semester_number = v_next;

  update public.class_semesters
     set status = 'ativo', closed_at = null
   where class_id = p_class_id and semester_number = v_semester;

  update public.classes set semester = v_semester where id = p_class_id;

  return jsonb_build_object('semester', v_semester);
end;
$$;

grant execute on function public.close_semester(uuid) to authenticated;
grant execute on function public.reopen_semester(uuid, int) to authenticated;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261130000000', 'historico_e_reabertura')
on conflict (version) do update set name = excluded.name;
