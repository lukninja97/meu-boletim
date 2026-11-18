-- =============================================================================
-- meu-boletim — baseline consolidado
--
-- Substitui as migrações antigas de supabase/migrations/ e drizzle/migrations/
-- (preservadas em supabase/migrations_legacy/ apenas como histórico).
--
-- Este arquivo representa o estado FINAL do schema, já com:
--   * escala de notas 0–100 e tipo "projeto" (0000/0001 do drizzle)
--   * horários de aula (0002/0003)
--   * frequência por aulas (0004)
--   * carga horária de matéria (0005)
--   * cursos e grade curricular (0006)
--   * semestre da turma 1–12 (0007)
--   * semestres da turma com status (0008)
--   * papel "coordenador" (0009)
--   * políticas do coordenador (0010)
--   * atribuição de papéis apenas via Edge Function/service_role (0011)
--
-- Alvo: projeto Supabase novo (Postgres 15+), executado pelo SQL Editor ou por
-- `supabase db push`.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
create type public.app_role as enum ('professor', 'aluno', 'coordenador');

-- -----------------------------------------------------------------------------
-- Tabelas
-- -----------------------------------------------------------------------------

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null,
  total_semesters integer not null default 1,
  created_at timestamptz default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  description text,
  workload_hours integer,
  total_lessons integer generated always as (
    case
      when workload_hours is null then null
      else round(workload_hours * 60 / 45.0)::integer
    end
  ) stored,
  created_at timestamptz default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  avatar_url text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  year integer not null,
  semester integer not null check (semester >= 1 and semester <= 12),
  teacher_id uuid references auth.users(id) on delete set null,
  course_id uuid references public.courses(id) on delete set null,
  city text,
  -- DEPRECATED: substituído por course_id. Mantido porque Turmas/Materias
  -- ainda leem/escrevem esta coluna (ver README > Pendências).
  course text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table public.course_subjects (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  semester_number integer not null,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  created_at timestamptz default now(),
  unique (course_id, semester_number, subject_id)
);

create table public.class_subjects (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  teacher_id uuid references auth.users(id) on delete set null,
  semester_number integer,
  created_at timestamptz default now(),
  unique (class_id, subject_id)
);

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  enrollment_date timestamptz default now(),
  status text default 'active' check (status in ('active', 'inactive', 'completed')),
  unique (student_id, class_id)
);

create table public.grades (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  class_subject_id uuid not null references public.class_subjects(id) on delete cascade,
  grade_value numeric(5,2) not null check (grade_value >= 0 and grade_value <= 100),
  grade_type text not null check (
    grade_type in ('prova', 'trabalho', 'participacao', 'final', 'projeto')
  ),
  grade_date date not null,
  observations text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  -- permite upsert de nota por aluno/turma-matéria/tipo/data
  unique (student_id, class_subject_id, grade_type, grade_date)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references auth.users(id) on delete cascade,
  class_subject_id uuid not null references public.class_subjects(id) on delete cascade,
  attendance_date date not null,
  present boolean not null default true,
  total_classes integer not null default 1,
  missed_classes integer not null default 0,
  status text not null default 'presente' check (status in ('presente', 'falta')),
  created_at timestamptz default now(),
  unique (student_id, class_subject_id, attendance_date)
);

create table public.class_schedules (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  day_of_week integer not null check (day_of_week between 1 and 6),
  lessons_count integer not null default 0 check (lessons_count between 0 and 20),
  order_index integer not null default 1,
  created_at timestamptz default now()
);

create table public.class_semesters (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  semester_number integer not null,
  status text not null default 'pendente' check (status in ('pendente', 'ativo', 'concluido')),
  closed_at timestamptz,
  created_at timestamptz default now(),
  unique (class_id, semester_number)
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz default now(),
  unique (user_id, role)
);

-- -----------------------------------------------------------------------------
-- Índices
-- -----------------------------------------------------------------------------
create index idx_user_roles_user_id on public.user_roles (user_id);
create index idx_enrollments_student_id on public.enrollments (student_id);
create index idx_enrollments_class_id on public.enrollments (class_id);
create index idx_grades_student_id on public.grades (student_id);
create index idx_attendance_student_id on public.attendance (student_id);
create index idx_class_subjects_class_id on public.class_subjects (class_id);
create index idx_class_subjects_teacher_id on public.class_subjects (teacher_id);
create index class_schedules_class_day_idx on public.class_schedules (class_id, day_of_week, order_index);

-- Uma turma só pode ter um semestre ativo por vez.
create unique index class_semesters_one_active
  on public.class_semesters (class_id)
  where status = 'ativo';

-- -----------------------------------------------------------------------------
-- Funções
-- -----------------------------------------------------------------------------

-- Checagem de papel usada nas políticas. SECURITY DEFINER evita recursão de RLS
-- (a própria user_roles também tem RLS).
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = _user_id and role = _role
  )
$$;

-- Cria o perfil automaticamente quando um usuário nasce no Auth.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', 'Usuário'));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.subjects enable row level security;
alter table public.class_subjects enable row level security;
alter table public.enrollments enable row level security;
alter table public.grades enable row level security;
alter table public.attendance enable row level security;
alter table public.class_schedules enable row level security;
alter table public.courses enable row level security;
alter table public.course_subjects enable row level security;
alter table public.class_semesters enable row level security;
alter table public.user_roles enable row level security;

-- user_roles: leitura do próprio papel, de professor e de coordenador.
-- NÃO existe política de INSERT/UPDATE/DELETE: papéis só são atribuídos pelas
-- Edge Functions com service_role (que ignora RLS).
create policy "Users can view their own roles"
  on public.user_roles for select to authenticated
  using (auth.uid() = user_id);

create policy "Professors can view all roles"
  on public.user_roles for select to authenticated
  using (public.has_role(auth.uid(), 'professor'));

create policy "Coordinators view roles"
  on public.user_roles for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- profiles
create policy "Users can view their own profile"
  on public.profiles for select to authenticated
  using (auth.uid() = id);

create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "Professors can view all profiles"
  on public.profiles for select to authenticated
  using (public.has_role(auth.uid(), 'professor'));

create policy "Coordinators view profiles"
  on public.profiles for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- classes
create policy "Professors can manage classes"
  on public.classes for all to authenticated
  using (public.has_role(auth.uid(), 'professor'))
  with check (public.has_role(auth.uid(), 'professor'));

create policy "Students can view their classes"
  on public.classes for select to authenticated
  using (
    public.has_role(auth.uid(), 'aluno')
    and exists (
      select 1 from public.enrollments
      where enrollments.student_id = auth.uid()
        and enrollments.class_id = classes.id
    )
  );

create policy "Coordinators view classes"
  on public.classes for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- subjects (escrita é do coordenador; professor apenas lê)
create policy "Everyone can view subjects"
  on public.subjects for select to authenticated
  using (auth.uid() is not null);

create policy "Coordinators manage subjects"
  on public.subjects for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

-- class_subjects
create policy "Professors can manage class subjects"
  on public.class_subjects for all to authenticated
  using (public.has_role(auth.uid(), 'professor'))
  with check (public.has_role(auth.uid(), 'professor'));

create policy "Students can view their class subjects"
  on public.class_subjects for select to authenticated
  using (
    public.has_role(auth.uid(), 'aluno')
    and exists (
      select 1 from public.enrollments
      where enrollments.student_id = auth.uid()
        and enrollments.class_id = class_subjects.class_id
    )
  );

create policy "Coordinators view class subjects"
  on public.class_subjects for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- enrollments
create policy "Professors can manage enrollments"
  on public.enrollments for all to authenticated
  using (public.has_role(auth.uid(), 'professor'))
  with check (public.has_role(auth.uid(), 'professor'));

create policy "Students can view their own enrollments"
  on public.enrollments for select to authenticated
  using (auth.uid() = student_id);

create policy "Coordinators view enrollments"
  on public.enrollments for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- grades
create policy "Professors can manage grades"
  on public.grades for all to authenticated
  using (public.has_role(auth.uid(), 'professor'))
  with check (public.has_role(auth.uid(), 'professor'));

create policy "Students can view their own grades"
  on public.grades for select to authenticated
  using (auth.uid() = student_id);

create policy "Coordinators view grades"
  on public.grades for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- attendance
create policy "Professors can manage attendance"
  on public.attendance for all to authenticated
  using (public.has_role(auth.uid(), 'professor'))
  with check (public.has_role(auth.uid(), 'professor'));

create policy "Students can view their own attendance"
  on public.attendance for select to authenticated
  using (auth.uid() = student_id);

create policy "Coordinators view attendance"
  on public.attendance for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- class_schedules
create policy "Professors manage schedules"
  on public.class_schedules for all to authenticated
  using (public.has_role(auth.uid(), 'professor'))
  with check (public.has_role(auth.uid(), 'professor'));

create policy "Students view their schedules"
  on public.class_schedules for select to authenticated
  using (
    exists (
      select 1 from public.enrollments e
      where e.student_id = auth.uid()
        and e.class_id = class_schedules.class_id
    )
  );

create policy "Coordinators view schedules"
  on public.class_schedules for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- courses
create policy "Authenticated view courses"
  on public.courses for select to authenticated
  using (auth.uid() is not null);

create policy "Coordinators manage courses"
  on public.courses for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

-- course_subjects
create policy "Authenticated view course subjects"
  on public.course_subjects for select to authenticated
  using (auth.uid() is not null);

create policy "Coordinators manage course subjects"
  on public.course_subjects for all to authenticated
  using (public.has_role(auth.uid(), 'coordenador'))
  with check (public.has_role(auth.uid(), 'coordenador'));

-- class_semesters
create policy "Professors manage class semesters"
  on public.class_semesters for all to authenticated
  using (public.has_role(auth.uid(), 'professor'))
  with check (public.has_role(auth.uid(), 'professor'));

create policy "Students view class semesters"
  on public.class_semesters for select to authenticated
  using (
    exists (
      select 1 from public.enrollments e
      where e.student_id = auth.uid()
        and e.class_id = class_semesters.class_id
    )
  );

create policy "Coordinators view class semesters"
  on public.class_semesters for select to authenticated
  using (public.has_role(auth.uid(), 'coordenador'));

-- -----------------------------------------------------------------------------
-- Privilégios
-- -----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant all on tables to service_role;
