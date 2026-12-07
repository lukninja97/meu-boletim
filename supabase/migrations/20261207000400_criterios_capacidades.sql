-- Critérios de avaliação das capacidades.
--
-- Cada critério pertence a uma capacidade (não é um catálogo reutilizável) e é
-- classificado como:
--   * `desejavel` — soma para o atendimento da capacidade;
--   * `critico`   — obrigatório: se não for atendido, a capacidade não é atingida.
--
-- Regra: toda capacidade precisa de pelo menos um critério para gerar notas.
-- A importação do plano de curso cria as capacidades sem critérios (ficam
-- pendentes); a tela de Matérias mostra a pendência e o lançamento de notas é
-- bloqueado até a capacidade ser completada.
--
-- Reimportar o plano não apaga os critérios já cadastrados: as capacidades são
-- atualizadas pela chave (matéria, tipo, posição), preservando o id e os
-- critérios das que continuam no plano.

create table if not exists public.capability_criteria (
  id uuid primary key default gen_random_uuid(),
  capability_id uuid not null references public.subject_capabilities(id) on delete cascade,
  kind text not null check (kind in ('desejavel', 'critico')),
  position integer not null check (position > 0),
  description text not null check (length(btrim(description)) > 0),
  created_at timestamptz default now(),
  unique (capability_id, kind, position)
);

alter table public.capability_criteria enable row level security;

drop policy if exists "Authenticated view capability criteria" on public.capability_criteria;
create policy "Authenticated view capability criteria"
  on public.capability_criteria for select to authenticated
  using (auth.uid() is not null);

drop policy if exists "Coordinators manage capability criteria" on public.capability_criteria;
create policy "Coordinators manage capability criteria"
  on public.capability_criteria for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

-- Resumo por matéria: quantas capacidades existem, quantas já têm critério e
-- quantas estão pendentes. Usado na listagem de Matérias.
create or replace view public.subject_criteria_status
with (security_invoker = true) as
select
  sc.subject_id,
  count(*)::int as capabilities,
  count(cc.id)::int as criteria,
  count(*) filter (where cc.id is null)::int as pending
from public.subject_capabilities sc
left join public.capability_criteria cc on cc.capability_id = sc.id
group by sc.subject_id;

grant select on public.subject_criteria_status to authenticated;

-- Não deixa uma capacidade ficar sem critério pela exclusão do último.
-- O cascade de subject_capabilities continua funcionando: quando a capacidade
-- é removida, a linha-pai já não existe e a checagem é ignorada.
create or replace function public.capability_criteria_guard_delete()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if exists (
    select 1 from public.subject_capabilities where id = old.capability_id
  ) and not exists (
    select 1
    from public.capability_criteria
    where capability_id = old.capability_id
      and id <> old.id
  ) then
    raise exception
      'Cada capacidade precisa de pelo menos um critério. Edite o critério atual ou cadastre outro antes de excluir.';
  end if;
  return old;
end;
$$;

drop trigger if exists capability_criteria_guard_delete on public.capability_criteria;
create trigger capability_criteria_guard_delete
before delete on public.capability_criteria
for each row execute function public.capability_criteria_guard_delete();

-- Bloqueia o lançamento de nota quando a matéria tem capacidade sem critério.
create or replace function public.grades_require_criteria()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_code text;
  v_pending int;
begin
  select s.code, count(*)
    into v_code, v_pending
  from public.class_subjects cs
  join public.subjects s on s.id = cs.subject_id
  join public.subject_capabilities sc on sc.subject_id = cs.subject_id
  where cs.id = new.class_subject_id
    and not exists (
      select 1
      from public.capability_criteria cc
      where cc.capability_id = sc.id
    )
  group by s.code;

  if coalesce(v_pending, 0) > 0 then
    raise exception
      'A matéria % tem % capacidade(s) sem critério. Cadastre pelo menos um critério (Desejável ou Crítico) antes de lançar notas.',
      v_code, v_pending;
  end if;
  return new;
end;
$$;

drop trigger if exists grades_require_criteria on public.grades;
create trigger grades_require_criteria
before insert or update of class_subject_id, grade_value on public.grades
for each row execute function public.grades_require_criteria();

-- Importação: além do comportamento anterior, atualiza as capacidades pela
-- chave (matéria, tipo, posição) para preservar os critérios já cadastrados.
create or replace function public.import_course_plan(
  p_course_id uuid,
  p_payload jsonb,
  p_options jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uc jsonb;
  v_target jsonb;
  v_course record;
  v_subject_id uuid;
  v_code text;
  v_name text;
  v_hours numeric;
  v_expected numeric;
  v_semester int;
  v_created int := 0;
  v_linked int := 0;
  v_caps int := 0;
  v_rows int := 0;
  v_warnings jsonb := '[]'::jsonb;
  v_seen uuid[] := '{}';
  v_replace boolean := coalesce((p_options->>'replace_capacities')::boolean, true);
  v_update_course boolean := coalesce((p_options->>'update_course')::boolean, false);
  v_file text := nullif(btrim(p_options->>'file_name'), '');
  v_hash text := nullif(btrim(p_options->>'file_hash'), '');
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'coordenador') then
    raise exception 'Apenas o coordenador pode importar o plano de curso.';
  end if;

  select * into v_course from public.courses where id = p_course_id;
  if not found then
    raise exception 'Curso não encontrado.';
  end if;

  if v_update_course and p_payload ? 'course' then
    update public.courses
       set total_hours = coalesce(nullif(p_payload->'course'->>'total_hours', '')::int, total_hours),
           total_semesters = coalesce(nullif(p_payload->'course'->>'total_semesters', '')::int, total_semesters),
           eixo_tecnologico = coalesce(nullif(btrim(p_payload->'course'->>'eixo_tecnologico'), ''), eixo_tecnologico),
           habilitation = coalesce(nullif(btrim(p_payload->'course'->>'habilitation'), ''), habilitation)
     where id = p_course_id;
  end if;

  for v_uc in select value from jsonb_array_elements(coalesce(p_payload->'ucs', '[]'::jsonb))
  loop
    v_name := nullif(btrim(v_uc->>'name'), '');
    if v_name is null then
      v_warnings := v_warnings || to_jsonb('Unidade curricular sem nome ignorada.'::text);
      continue;
    end if;

    if jsonb_typeof(v_uc->'targets') is distinct from 'array'
       or jsonb_array_length(v_uc->'targets') = 0 then
      v_warnings := v_warnings || to_jsonb(v_name || ': sem matéria de destino; ignorada.');
      continue;
    end if;

    for v_target in select value from jsonb_array_elements(v_uc->'targets')
    loop
      v_code := upper(nullif(btrim(v_target->>'code'), ''));
      v_semester := nullif(v_target->>'semester', '')::int;
      v_hours := nullif(v_target->>'hours', '')::numeric;

      if v_code is null then
        v_warnings := v_warnings || to_jsonb(v_name || ': destino sem código; ignorado.');
        continue;
      end if;

      if v_semester is null or v_semester < 1 or v_semester > 12 then
        v_warnings := v_warnings || to_jsonb(
          format('%s (%s): semestre inválido; ignorado.', v_name, v_code));
        continue;
      end if;

      -- Carga esperada da matéria = soma dos destinos com o mesmo código nesta UC.
      select sum(nullif(t.value->>'hours', '')::numeric)
        into v_expected
      from jsonb_array_elements(v_uc->'targets') t
      where upper(btrim(t.value->>'code')) = v_code;

      select id into v_subject_id
      from public.subjects
      where upper(code) = v_code
      limit 1;

      if v_subject_id is null then
        insert into public.subjects (code, name, workload_hours)
        values (
          v_code,
          v_name,
          coalesce(v_expected, nullif(v_uc->>'hours', '')::numeric)
        )
        returning id into v_subject_id;
        v_created := v_created + 1;
      elsif v_expected is not null then
        -- A matéria existe: confere a carga sem sobrescrever sozinha.
        select workload_hours into v_hours from public.subjects where id = v_subject_id;
        if v_hours is not null and v_hours <> v_expected then
          v_warnings := v_warnings || to_jsonb(
            format('%s (%s): carga da matéria é %sh, plano somaria %sh; mantida.', v_name, v_code, v_hours, v_expected));
        end if;
        v_hours := nullif(v_target->>'hours', '')::numeric;
      end if;

      insert into public.course_subjects (course_id, semester_number, subject_id, workload_hours)
      values (p_course_id, v_semester, v_subject_id, v_hours)
      on conflict (course_id, semester_number, subject_id)
      do update set workload_hours = excluded.workload_hours;
      v_linked := v_linked + 1;

      -- Capacidades: atualiza uma vez por matéria.
      if v_replace and not (v_subject_id = any(v_seen)) then
        v_seen := v_seen || v_subject_id;

        if jsonb_typeof(v_uc->'capacities') = 'array'
           and jsonb_array_length(v_uc->'capacities') > 0 then
          -- Remove só as capacidades que saíram do plano. As que continuam na
          -- mesma (tipo, posição) mantêm o id e, com ele, os critérios.
          delete from public.subject_capabilities sc
          where sc.subject_id = v_subject_id
            and not exists (
              select 1
              from jsonb_array_elements(v_uc->'capacities') with ordinality as c(value, ordinality)
              where (case
                       when c.value->>'kind' in ('basica', 'tecnica', 'socioemocional')
                         then c.value->>'kind'
                       else 'basica'
                     end) = sc.kind
                and coalesce(nullif(c.value->>'position', '')::int, c.ordinality::int) = sc.position
                and btrim(coalesce(c.value->>'description', '')) <> ''
            );

          insert into public.subject_capabilities (subject_id, kind, position, description)
          select v_subject_id,
                 case
                   when c.value->>'kind' in ('basica', 'tecnica', 'socioemocional')
                     then c.value->>'kind'
                   else 'basica'
                 end,
                 coalesce(nullif(c.value->>'position', '')::int, c.ordinality::int),
                 btrim(c.value->>'description')
          from jsonb_array_elements(v_uc->'capacities') with ordinality as c(value, ordinality)
          where btrim(coalesce(c.value->>'description', '')) <> ''
          on conflict (subject_id, kind, position)
          do update set description = excluded.description;

          get diagnostics v_rows = row_count;
          v_caps := v_caps + v_rows;
        else
          v_warnings := v_warnings || to_jsonb(
            v_name || ': capacidades vazias; mantidas as existentes.');
        end if;
      end if;
    end loop;
  end loop;

  insert into public.course_plan_imports
    (course_id, file_name, file_hash, ucs_count, warnings, imported_by)
  values
    (p_course_id,
     coalesce(v_file, 'plano de curso'),
     v_hash,
     jsonb_array_length(coalesce(p_payload->'ucs', '[]'::jsonb)),
     v_warnings,
     auth.uid());

  return jsonb_build_object(
    'created', v_created,
    'updated', cardinality(v_seen),
    'linked', v_linked,
    'capacities', v_caps,
    'warnings', v_warnings
  );
end;
$$;

grant execute on function public.import_course_plan(uuid, jsonb, jsonb) to authenticated;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000400', 'criterios_capacidades')
on conflict (version) do update set name = excluded.name;
