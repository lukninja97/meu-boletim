-- O professor também cria, altera e exclui as capacidades das matérias que leciona.
--
-- Antes só a coordenação gerenciar `subject_capabilities` (as capacidades vinham
-- apenas da importação do plano de curso). Agora o professor responsável por um
-- vínculo turma-matéria pode manter as capacidades daquela matéria, usando a mesma
-- checagem de `can_manage_subject` já usada pelas regras de nota: coordenação ou
-- professor do vínculo.
--
-- A policy antiga de coordenação é substituída porque `can_manage_subject` já
-- inclui o papel `coordenador`.

drop policy if exists "Coordinators manage subject capabilities" on public.subject_capabilities;
drop policy if exists "Staff manage subject capabilities" on public.subject_capabilities;

create policy "Staff manage subject capabilities"
  on public.subject_capabilities for all to authenticated
  using (public.can_manage_subject(subject_id))
  with check (public.can_manage_subject(subject_id));

insert into supabase_migrations.schema_migrations (version, name)
values ('20261210000000', 'professor_gerencia_capacidades')
on conflict (version) do update set name = excluded.name;
