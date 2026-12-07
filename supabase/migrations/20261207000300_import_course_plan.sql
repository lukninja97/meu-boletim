-- Importação do Plano de Curso (JSON).
--
-- Recebe o JSON produzido pelo extrator (`tools/plano-curso/extract.py`) e, em
-- uma única transação:
--   * reaproveita matérias pelo código (nunca duplica);
--   * grava/atualiza o vínculo com o semestre e a carga do semestre;
--   * substitui as capacidades da matéria (uma vez por matéria, mesmo quando a
--     UC aponta para dois semestres);
--   * registra o resumo em `course_plan_imports`.
--
-- `targets` é a ponte entre a UC do PDF e a grade: uma UC pode virar várias
-- linhas (PBE1/PBE2) e a mesma matéria pode aparecer em dois semestres
-- (PEND 3º e 4º).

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

      -- Capacidades: substitui uma vez por matéria.
      if v_replace and not (v_subject_id = any(v_seen)) then
        v_seen := v_seen || v_subject_id;

        if jsonb_typeof(v_uc->'capacities') = 'array'
           and jsonb_array_length(v_uc->'capacities') > 0 then
          delete from public.subject_capabilities where subject_id = v_subject_id;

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
          where btrim(coalesce(c.value->>'description', '')) <> '';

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
values ('20261207000300', 'import_course_plan')
on conflict (version) do update set name = excluded.name;
