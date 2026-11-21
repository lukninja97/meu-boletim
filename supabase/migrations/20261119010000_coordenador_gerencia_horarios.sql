-- -----------------------------------------------------------------------------
-- Coordenador passa a gerenciar horários
--
-- Até aqui o coordenador só tinha SELECT em class_schedules: montar a grade de
-- horários de uma turma falhava com "new row violates row-level security policy".
-- Notas e presença continuam exclusivas do professor.
-- -----------------------------------------------------------------------------

drop policy if exists "Coordinators view schedules" on public.class_schedules;
create policy "Coordinators manage schedules"
  on public.class_schedules for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));
