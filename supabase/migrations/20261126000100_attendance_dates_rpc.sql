-- Datas com chamada salva por turma. A consulta direta em `attendance`
-- esbarrava no limite de 1000 linhas do PostgREST: com mais de mil registros
-- o calendário só marcava os primeiros dias e parecia que as chamadas
-- seguintes não tinham sido salvas.
create or replace function public.attendance_dates(p_class_id uuid)
returns table (attendance_date date)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct a.attendance_date
  from public.attendance a
  join public.class_subjects cs on cs.id = a.class_subject_id
  where cs.class_id = p_class_id
    and (
      cs.semester_number is null
      or cs.semester_number = (select c.semester from public.classes c where c.id = p_class_id)
    )
  order by a.attendance_date;
$$;

grant execute on function public.attendance_dates(uuid) to authenticated;
