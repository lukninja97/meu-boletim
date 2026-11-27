-- Agregados de frequência por turma. As consultas diretas em `attendance`
-- param no limite de 1000 linhas do PostgREST; com mais de mil registros a
-- barra de progresso e o fechamento do semestre contavam menos aulas dadas
-- do que o real. As funções abaixo devolvem só os totais já agregados.

create or replace function public.class_taught_lessons(p_class_id uuid)
returns table (class_subject_id uuid, taught_lessons integer)
language sql
stable
security invoker
set search_path = public
as $$
  select cs.id as class_subject_id,
         coalesce(sum(d.total), 0)::int as taught_lessons
  from public.class_subjects cs
  left join (
    select a.class_subject_id, a.attendance_date, max(a.total_classes) as total
    from public.attendance a
    group by a.class_subject_id, a.attendance_date
  ) d on d.class_subject_id = cs.id
  where cs.class_id = p_class_id
  group by cs.id;
$$;

create or replace function public.class_missed_by_student(p_class_id uuid)
returns table (class_subject_id uuid, student_id uuid, missed_classes integer)
language sql
stable
security invoker
set search_path = public
as $$
  select a.class_subject_id, a.student_id, sum(a.missed_classes)::int as missed_classes
  from public.attendance a
  join public.class_subjects cs on cs.id = a.class_subject_id
  where cs.class_id = p_class_id
  group by a.class_subject_id, a.student_id;
$$;

grant execute on function public.class_taught_lessons(uuid) to authenticated;
grant execute on function public.class_missed_by_student(uuid) to authenticated;
