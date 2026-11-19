-- -----------------------------------------------------------------------------
-- Coordenador passa a gerenciar turmas
--
-- A tela /professor/turmas é acessível pelo painel do coordenador e oferece
-- Nova Turma, Vincular matérias, editar, excluir e matricular alunos. Até aqui
-- o coordenador só tinha SELECT nessas tabelas, então o insert falhava com
-- "new row violates row-level security policy for table \"classes\"".
--
-- Passa a valer a mesma regra do professor: coordenador também escreve.
-- Notas, presença e horários continuam exclusivos do professor.
-- -----------------------------------------------------------------------------

drop policy if exists "Coordinators view classes" on public.classes;
create policy "Coordinators manage classes"
  on public.classes for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

drop policy if exists "Coordinators view class semesters" on public.class_semesters;
create policy "Coordinators manage class semesters"
  on public.class_semesters for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

drop policy if exists "Coordinators view class subjects" on public.class_subjects;
create policy "Coordinators manage class subjects"
  on public.class_subjects for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

drop policy if exists "Coordinators view enrollments" on public.enrollments;
create policy "Coordinators manage enrollments"
  on public.enrollments for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));
