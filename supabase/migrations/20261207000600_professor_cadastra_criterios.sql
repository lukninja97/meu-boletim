-- O professor também cadastra os critérios das capacidades das matérias que leciona.
--
-- Antes só a coordenação podia gerenciar `capability_criteria`. Agora o professor
-- responsável por um vínculo turma-matéria pode cadastrar, editar e excluir os
-- critérios daquela matéria (os critérios são por matéria, não por turma).
--
-- A checagem fica em uma função `security definer` para não depender das policies
-- de `class_subjects`/`subject_capabilities` dentro da policy.

create or replace function public.can_manage_capability_criteria(p_capability_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.has_role(auth.uid(), 'coordenador')
    or exists (
      select 1
      from public.subject_capabilities sc
      join public.class_subjects cs on cs.subject_id = sc.subject_id
      where sc.id = p_capability_id
        and cs.teacher_id = auth.uid()
    );
$$;

grant execute on function public.can_manage_capability_criteria(uuid) to authenticated;

drop policy if exists "Coordinators manage capability criteria" on public.capability_criteria;
drop policy if exists "Staff manage capability criteria" on public.capability_criteria;

create policy "Staff manage capability criteria"
  on public.capability_criteria for all to authenticated
  using (public.can_manage_capability_criteria(capability_id))
  with check (public.can_manage_capability_criteria(capability_id));

insert into supabase_migrations.schema_migrations (version, name)
values ('20261207000600', 'professor_cadastra_criterios')
on conflict (version) do update set name = excluded.name;
