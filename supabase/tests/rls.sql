-- Testes de RLS do baseline. Roda depois de bootstrap.sql + baseline.sql.
-- As datas e UUIDs são fixos para as asserções serem determinísticas.
\set ON_ERROR_STOP on

create or replace function public.test_assert(cond boolean, msg text)
returns void
language plpgsql
as $$
begin
  if cond is not true then
    raise exception 'FALHOU: %', msg;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Seed (como postgres, que ignora RLS)
-- -----------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'aluno1@teste.local', '{"full_name":"Aluno Um"}'),
  ('22222222-2222-2222-2222-222222222222', 'aluno2@teste.local', '{"full_name":"Aluno Dois"}'),
  ('33333333-3333-3333-3333-333333333333', 'prof@teste.local',   '{"full_name":"Professor"}'),
  ('44444444-4444-4444-4444-444444444444', 'coord@teste.local',  '{"full_name":"Coordenador"}');

insert into public.user_roles (user_id, role) values
  ('11111111-1111-1111-1111-111111111111', 'aluno'),
  ('22222222-2222-2222-2222-222222222222', 'aluno'),
  ('33333333-3333-3333-3333-333333333333', 'professor'),
  ('44444444-4444-4444-4444-444444444444', 'coordenador');

insert into public.courses (id, name, code, total_semesters)
values ('66666666-6666-6666-6666-666666666666', 'Informática', 'INFO', 4);

insert into public.subjects (id, name, code, workload_hours)
values ('77777777-7777-7777-7777-777777777777', 'Banco de Dados', 'BD', 60);

insert into public.classes (id, name, year, semester, teacher_id, course_id)
values ('55555555-5555-5555-5555-555555555555', 'INFO 2026-1', 2026, 1,
        '33333333-3333-3333-3333-333333333333', '66666666-6666-6666-6666-666666666666');

insert into public.class_subjects (id, class_id, subject_id, teacher_id, semester_number)
values ('88888888-8888-8888-8888-888888888888',
        '55555555-5555-5555-5555-555555555555',
        '77777777-7777-7777-7777-777777777777',
        '33333333-3333-3333-3333-333333333333', 1);

insert into public.enrollments (student_id, class_id) values
  ('11111111-1111-1111-1111-111111111111', '55555555-5555-5555-5555-555555555555'),
  ('22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-555555555555');

insert into public.grades (student_id, class_subject_id, grade_value, grade_type, grade_date) values
  ('11111111-1111-1111-1111-111111111111', '88888888-8888-8888-8888-888888888888', 85, 'prova', '2026-03-10'),
  ('22222222-2222-2222-2222-222222222222', '88888888-8888-8888-8888-888888888888', 70, 'prova', '2026-03-10');

insert into public.class_semesters (class_id, semester_number, status) values
  ('55555555-5555-5555-5555-555555555555', 1, 'ativo');

-- O trigger on_auth_user_created deve ter criado 4 perfis.
select public.test_assert(
  (select count(*) from public.profiles) = 4,
  'trigger handle_new_user não criou os perfis'
);

-- -----------------------------------------------------------------------------
-- Aluno
-- -----------------------------------------------------------------------------
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

select public.test_assert(
  (select count(*) from public.grades) = 1,
  'aluno deveria ver apenas a própria nota'
);
select public.test_assert(
  (select count(*) from public.profiles) = 1,
  'aluno deveria ver apenas o próprio perfil'
);
select public.test_assert(
  (select count(*) from public.classes) = 1,
  'aluno deveria ver apenas a turma em que está matriculado'
);
select public.test_assert(
  (select count(*) from public.attendance) = 0,
  'aluno não deveria ver frequência de terceiros'
);

do $$
begin
  begin
    insert into public.grades (student_id, class_subject_id, grade_value, grade_type, grade_date)
    values ('11111111-1111-1111-1111-111111111111',
            '88888888-8888-8888-8888-888888888888', 100, 'prova', '2026-04-01');
    raise exception 'FALHOU: aluno conseguiu inserir nota';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

do $$
begin
  begin
    insert into public.user_roles (user_id, role)
    values ('11111111-1111-1111-1111-111111111111', 'coordenador');
    raise exception 'FALHOU: aluno conseguiu se autopromover';
  exception when insufficient_privilege then
    null;
  end;
end
$$;
rollback;

-- -----------------------------------------------------------------------------
-- Professor
-- -----------------------------------------------------------------------------
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);

select public.test_assert(
  (select count(*) from public.grades) = 2,
  'professor deveria ver as notas de todos os alunos'
);
select public.test_assert(
  (select count(*) from public.profiles) = 4,
  'professor deveria ver todos os perfis'
);

-- pode lançar nota
insert into public.grades (student_id, class_subject_id, grade_value, grade_type, grade_date)
values ('11111111-1111-1111-1111-111111111111',
        '88888888-8888-8888-8888-888888888888', 90, 'trabalho', '2026-04-02');

-- NÃO pode atribuir papéis (correção da escalada de privilégio)
do $$
begin
  begin
    insert into public.user_roles (user_id, role)
    values ('33333333-3333-3333-3333-333333333333', 'coordenador');
    raise exception 'FALHOU: professor conseguiu se promover a coordenador';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

-- NÃO pode escrever no catálogo (matérias são do coordenador)
do $$
begin
  begin
    insert into public.subjects (name, code) values ('Matéria do professor', 'MP');
    raise exception 'FALHOU: professor conseguiu inserir matéria';
  exception when insufficient_privilege then
    null;
  end;
end
$$;
rollback;

-- -----------------------------------------------------------------------------
-- Coordenador
-- -----------------------------------------------------------------------------
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);

select public.test_assert(
  (select count(*) from public.grades) = 2,
  'coordenador deveria ver todas as notas'
);
select public.test_assert(
  (select count(*) from public.classes) = 1,
  'coordenador deveria ver todas as turmas'
);

insert into public.subjects (name, code, workload_hours) values ('Redes', 'REDES', 60);
insert into public.courses (name, code, total_semesters) values ('Redes', 'CURSO-REDES', 2);

do $$
begin
  begin
    insert into public.user_roles (user_id, role)
    values ('44444444-4444-4444-4444-444444444444', 'professor');
    raise exception 'FALHOU: coordenador conseguiu atribuir papel via cliente';
  exception when insufficient_privilege then
    null;
  end;
end
$$;
rollback;

-- -----------------------------------------------------------------------------
-- Anônimo: sem acesso de leitura a nenhuma tabela
-- -----------------------------------------------------------------------------
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from public.courses;
    raise exception 'FALHOU: anônimo conseguiu ler courses';
  exception when insufficient_privilege then
    null;
  end;
end
$$;
rollback;

select 'RLS OK' as resultado;
