-- Grade do curso DEV em 4 semestres (Plano de Curso 2023).
--
-- 1º e 2º já existiam. Este arquivo completa o 3º e o 4º com as horas por
-- semestre: `PEND`, `PPDM` e `PSOF2` atravessam dois semestres e por isso a
-- carga é dividida (75+75, 60+60, 45+45). As demais matérias ficam com
-- `workload_hours` nulo e usam a carga total da matéria.
--
--   1º: LOPAL 75, SOP 90, ARI 75, LER 60                       = 300h
--   2º: BCD 75, LIMA 75, PBE1 105, PSOF1 45                    = 300h
--   3º: PBE2 120, PEND 75, PPDM 60, PSOF2 45                   = 300h
--   4º: PEND 75, PPDM 60, PSOF2 45, ITCOI 75, TSOF 45          = 300h

with curso as (
  select id from public.courses where code = 'DEV'
),
grade (semester_number, code, workload_hours) as (
  values
    (3, 'PBE2', 120),
    (3, 'PEND', 75),
    (3, 'PPDM', 60),
    (3, 'PSOF2', 45),
    (4, 'PEND', 75),
    (4, 'PPDM', 60),
    (4, 'PSOF2', 45),
    (4, 'ITCOI', 75),
    (4, 'TSOF', 45)
)
insert into public.course_subjects (course_id, semester_number, subject_id, workload_hours)
select curso.id, grade.semester_number, s.id, grade.workload_hours
from curso
cross join grade
join public.subjects s on s.code = grade.code
on conflict (course_id, semester_number, subject_id)
do update set workload_hours = excluded.workload_hours;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000100', 'grade_dev_quatro_semestres')
on conflict (version) do update set name = excluded.name;
