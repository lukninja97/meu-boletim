-- Salva, de uma vez, o rascunho do quadro de critérios da matéria.
--
-- O modal "Critérios da matéria" passou a manter as edições em memória e só
-- gravar ao fechar. Esta função recebe o que foi adicionado/alterado e o que foi
-- removido, aplica tudo em uma única transação e devolve os contadores.
--
-- A validação garante que as capacidades/critérios pertencem à matéria e que só
-- a coordenação ou o professor da matéria pode gravar.

create or replace function public.save_subject_criteria(
  p_subject_id uuid,
  p_capabilities jsonb default '[]'::jsonb,
  p_criteria jsonb default '[]'::jsonb,
  p_removed_capabilities jsonb default '[]'::jsonb,
  p_removed_criteria jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_capabilities int := 0;
  v_criteria int := 0;
  v_removed_capabilities int := 0;
  v_removed_criteria int := 0;
  v_caps jsonb := coalesce(p_capabilities, '[]'::jsonb);
  v_crit jsonb := coalesce(p_criteria, '[]'::jsonb);
  v_rm_caps jsonb := coalesce(p_removed_capabilities, '[]'::jsonb);
  v_rm_crit jsonb := coalesce(p_removed_criteria, '[]'::jsonb);
begin
  if auth.uid() is not null and not public.can_manage_subject(p_subject_id) then
    raise exception 'Apenas a coordenação ou o professor da matéria pode alterar os critérios.';
  end if;

  if jsonb_typeof(v_caps) <> 'array'
     or jsonb_typeof(v_crit) <> 'array'
     or jsonb_typeof(v_rm_caps) <> 'array'
     or jsonb_typeof(v_rm_crit) <> 'array' then
    raise exception 'Dados de critérios inválidos.';
  end if;

  -- Capacidade removida precisa ser desta matéria.
  if exists (
    select 1
    from jsonb_array_elements_text(v_rm_caps) as r(id)
    where not exists (
      select 1
      from public.subject_capabilities sc
      where sc.id = r.id::uuid
        and sc.subject_id = p_subject_id
    )
  ) then
    raise exception 'Capacidade removida não pertence a esta matéria.';
  end if;

  -- Critério removido precisa ser desta matéria.
  if exists (
    select 1
    from jsonb_array_elements_text(v_rm_crit) as r(id)
    where not exists (
      select 1
      from public.capability_criteria cc
      join public.subject_capabilities sc on sc.id = cc.capability_id
      where cc.id = r.id::uuid
        and sc.subject_id = p_subject_id
    )
  ) then
    raise exception 'Critério removido não pertence a esta matéria.';
  end if;

  -- Capacidades do rascunho: validação e proteção contra id de outra matéria.
  if exists (
    select 1
    from jsonb_to_recordset(v_caps)
      as c(id uuid, kind text, position integer, description text)
    where c.id is null
       or c.kind not in ('basica', 'tecnica', 'socioemocional')
       or c.position is null
       or c.position < 1
       or btrim(coalesce(c.description, '')) = ''
  ) then
    raise exception 'Capacidade inválida.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(v_caps) as c(id uuid)
    where exists (
      select 1
      from public.subject_capabilities sc
      where sc.id = c.id
        and sc.subject_id <> p_subject_id
    )
  ) then
    raise exception 'Capacidade não pertence a esta matéria.';
  end if;

  -- Critérios do rascunho não podem apontar para id de outra matéria.
  if exists (
    select 1
    from jsonb_to_recordset(v_crit) as c(id uuid)
    where exists (
      select 1
      from public.capability_criteria cc
      join public.subject_capabilities sc on sc.id = cc.capability_id
      where cc.id = c.id
        and sc.subject_id <> p_subject_id
    )
  ) then
    raise exception 'Critério não pertence a esta matéria.';
  end if;

  -- 1) Remove os critérios apagados (os de capacidades removidas caem no cascade).
  delete from public.capability_criteria cc
  using jsonb_array_elements_text(v_rm_crit) as r(id)
  where cc.id = r.id::uuid
    and not exists (
      select 1
      from jsonb_array_elements_text(v_rm_caps) as rc(id)
      where rc.id::uuid = cc.capability_id
    );
  get diagnostics v_removed_criteria = row_count;

  -- 2) Remove as capacidades apagadas (o cascade leva os critérios junto).
  delete from public.subject_capabilities sc
  using jsonb_array_elements_text(v_rm_caps) as r(id)
  where sc.id = r.id::uuid
    and sc.subject_id = p_subject_id;
  get diagnostics v_removed_capabilities = row_count;

  -- 3) Grava capacidades novas e alteradas.
  insert into public.subject_capabilities (id, subject_id, kind, position, description)
  select c.id, p_subject_id, c.kind, c.position, btrim(c.description)
  from jsonb_to_recordset(v_caps)
    as c(id uuid, kind text, position integer, description text)
  on conflict (id) do update
    set kind = excluded.kind,
        position = excluded.position,
        description = excluded.description
    where public.subject_capabilities.subject_id = p_subject_id;
  get diagnostics v_capabilities = row_count;

  -- 4) Confere se cada critério aponta para uma capacidade desta matéria.
  if exists (
    select 1
    from jsonb_to_recordset(v_crit)
      as c(id uuid, capability_id uuid, kind text, position integer, description text)
    where c.id is null
       or c.capability_id is null
       or c.kind not in ('desejavel', 'critico')
       or c.position is null
       or c.position < 1
       or btrim(coalesce(c.description, '')) = ''
       or not exists (
         select 1
         from public.subject_capabilities sc
         where sc.id = c.capability_id
           and sc.subject_id = p_subject_id
       )
  ) then
    raise exception 'Critério inválido ou fora desta matéria.';
  end if;

  -- 5) Grava critérios novos e alterados.
  insert into public.capability_criteria (id, capability_id, kind, position, description)
  select c.id, c.capability_id, c.kind, c.position, btrim(c.description)
  from jsonb_to_recordset(v_crit)
    as c(id uuid, capability_id uuid, kind text, position integer, description text)
  on conflict (id) do update
    set capability_id = excluded.capability_id,
        kind = excluded.kind,
        position = excluded.position,
        description = excluded.description;
  get diagnostics v_criteria = row_count;

  return jsonb_build_object(
    'capabilities', v_capabilities,
    'criteria', v_criteria,
    'removed_capabilities', v_removed_capabilities,
    'removed_criteria', v_removed_criteria
  );
end;
$$;

grant execute on function public.save_subject_criteria(uuid, jsonb, jsonb, jsonb, jsonb)
  to authenticated;

insert into supabase_migrations.schema_migrations (version, name)
values ('20261211000200', 'salvar_criterios_em_lote')
on conflict (version) do update set name = excluded.name;
