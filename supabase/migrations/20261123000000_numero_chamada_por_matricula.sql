-- Número de chamada fixo por matrícula (turma + aluno).
--
-- O número fica gravado em enrollments, e não é recalculado pela ordem
-- alfabética da tela: quando um aluno sai da turma, os números dos demais
-- continuam os mesmos.

alter table public.enrollments
  add column if not exists roll_number integer;

-- Preenche as matrículas existentes na ordem alfabética dentro de cada turma.
with ranked as (
  select
    e.id,
    row_number() over (
      partition by e.class_id
      order by coalesce(p.full_name, ''), e.id
    ) as rn
  from public.enrollments e
  left join public.profiles p on p.id = e.student_id
)
update public.enrollments e
set roll_number = r.rn
from ranked r
where e.id = r.id
  and e.roll_number is null;

create unique index if not exists enrollments_class_roll_number_key
  on public.enrollments (class_id, roll_number)
  where roll_number is not null;

-- Novas matrículas recebem o próximo número livre da turma.
create or replace function public.assign_enrollment_roll_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.roll_number is null then
    perform pg_advisory_xact_lock(hashtext('enrollments_roll:' || new.class_id::text));

    select coalesce(max(roll_number), 0) + 1
      into new.roll_number
      from public.enrollments
     where class_id = new.class_id;
  end if;

  return new;
end;
$$;

drop trigger if exists enrollments_assign_roll_number on public.enrollments;

create trigger enrollments_assign_roll_number
  before insert on public.enrollments
  for each row execute function public.assign_enrollment_roll_number();

revoke all on function public.assign_enrollment_roll_number() from public;
