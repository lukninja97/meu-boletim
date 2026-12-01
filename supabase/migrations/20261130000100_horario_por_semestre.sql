-- Horário por semestre.
--
-- `class_schedules` era único por turma: ao fechar o semestre, o horário
-- continuava apontando para as matérias antigas e a chamada do novo semestre
-- carregava blocos errados. Cada bloco passa a pertencer a um semestre.
--
-- O backfill usa o semestre do vínculo turma-matéria correspondente, que é
-- exato quando a matéria só existe em um semestre (caso atual).

alter table public.class_schedules
  add column if not exists semester_number integer;

update public.class_schedules s
   set semester_number = m.semester_number
  from (
    select class_id, subject_id, min(semester_number) as semester_number
    from public.class_subjects
    where semester_number is not null
    group by class_id, subject_id
  ) m
 where s.class_id = m.class_id
   and s.subject_id = m.subject_id
   and s.semester_number is null;

create index if not exists class_schedules_semester_idx
  on public.class_schedules (class_id, semester_number, day_of_week, order_index);

insert into supabase_migrations.schema_migrations (version, name)
values ('20261130000100', 'horario_por_semestre')
on conflict (version) do update set name = excluded.name;
