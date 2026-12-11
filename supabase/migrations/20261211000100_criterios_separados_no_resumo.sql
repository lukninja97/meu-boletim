-- A tabela de alunos da aba Critérios passa a mostrar críticos e desejáveis
-- separadamente. O resumo já calcula esses totais em `student_grade_result`;
-- agora eles também são expostos por `class_criteria_summary`.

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
  critical_total integer,
  critical_met integer,
  desirable_total integer,
  desirable_met integer,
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
       r.critical_total,
       r.critical_met,
       r.desirable_total,
       r.desirable_met,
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

insert into supabase_migrations.schema_migrations (version, name)
values ('20261211000100', 'criterios_separados_no_resumo')
on conflict (version) do update set name = excluded.name;
