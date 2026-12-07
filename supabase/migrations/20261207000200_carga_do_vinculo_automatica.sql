-- Preenche `class_subjects.workload_hours` a partir da grade do curso.
--
-- Existem vários caminhos que criam vínculo de matéria com a turma (criação da
-- turma, editor de matérias, lançamento de presença e `close_semester`). Sem
-- isso, um vínculo criado sem carga faria o fechamento cobrar a carga total da
-- matéria — errado quando ela atravessa dois semestres (PEND, PPDM, PSOF2).
-- O trigger só age quando a carga vem nula; quem informa um valor manda.

create or replace function public.set_class_subject_workload()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_hours integer;
begin
  if new.workload_hours is null then
    select crs.workload_hours
      into v_hours
    from public.classes c
    join public.course_subjects crs
      on crs.course_id = c.course_id
     and crs.semester_number = coalesce(new.semester_number, c.semester)
    where c.id = new.class_id
      and crs.subject_id = new.subject_id
    limit 1;

    new.workload_hours := v_hours;
  end if;

  return new;
end;
$$;

drop trigger if exists class_subjects_fill_workload on public.class_subjects;

create trigger class_subjects_fill_workload
before insert or update of subject_id, semester_number on public.class_subjects
for each row execute function public.set_class_subject_workload();

-- Preenche os vínculos que já existem (os que não têm carga).
update public.class_subjects cs
   set workload_hours = crs.workload_hours
  from public.classes c, public.course_subjects crs
 where c.id = cs.class_id
   and cs.workload_hours is null
   and crs.course_id = c.course_id
   and crs.subject_id = cs.subject_id
   and crs.semester_number = coalesce(cs.semester_number, c.semester)
   and crs.workload_hours is not null;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000200', 'carga_do_vinculo_automatica')
on conflict (version) do update set name = excluded.name;
