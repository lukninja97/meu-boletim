-- Relatórios de frequência e acompanhamento pedagógico.
--
-- A aba "Relatórios" da turma lê os percentuais de falta por UC e emite dois
-- documentos:
--   * Controle de Frequência (FR-901-045-V9), por aluno + UC;
--   * Acompanhamento Pedagógico (FR-901-045-V8), por aluno, com as UCs em alerta.
--
-- O percentual usa a carga total da UC no semestre (não as aulas dadas), como
-- nos modelos da escola, e o limite de faltas é 25%. Relatórios só são emitidos
-- a partir de 10% de ausência.
--
-- O conteúdo é congelado em `snapshot`/`content` no momento da emissão. As
-- assinaturas obrigatórias são do docente e do aluno, ambas pelo login.

create table if not exists public.attendance_reports (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  semester_number integer not null check (semester_number between 1 and 12),
  student_id uuid not null references auth.users(id) on delete cascade,
  report_type text not null check (
    report_type in ('controle_frequencia', 'acompanhamento_pedagogico')
  ),
  class_subject_id uuid references public.class_subjects(id) on delete set null,
  class_subject_ids uuid[] not null default '{}'::uuid[],
  band text not null check (
    band in ('alerta_10', 'alerta_15', 'alerta_20', 'alerta_25')
  ),
  absence_pct numeric(5,1) not null check (absence_pct >= 0),
  missed_lessons integer not null default 0 check (missed_lessons >= 0),
  reference_lessons integer not null default 0 check (reference_lessons >= 0),
  status text not null default 'emitido' check (
    status in ('emitido', 'assinado_parcial', 'assinado', 'cancelado')
  ),
  snapshot jsonb not null,
  content jsonb not null default '{}'::jsonb,
  content_hash text not null,
  issued_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz not null default now(),
  supersedes_report_id uuid references public.attendance_reports(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists attendance_reports_class_semester_idx
  on public.attendance_reports (class_id, semester_number);
create index if not exists attendance_reports_student_idx
  on public.attendance_reports (student_id);
create index if not exists attendance_reports_status_idx
  on public.attendance_reports (status);

create table if not exists public.report_signatures (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.attendance_reports(id) on delete cascade,
  role text not null check (role in ('aluno', 'docente')),
  signer_name text not null,
  signer_user_id uuid references auth.users(id) on delete set null,
  method text not null default 'login' check (method in ('login', 'canvas')),
  signature text,
  content_hash text not null,
  verification_code text not null,
  signed_at timestamptz not null default now(),
  unique (report_id, role)
);

create index if not exists report_signatures_report_idx
  on public.report_signatures (report_id);

alter table public.attendance_reports enable row level security;
alter table public.report_signatures enable row level security;

drop policy if exists "Students view own attendance reports" on public.attendance_reports;
create policy "Students view own attendance reports"
  on public.attendance_reports for select to authenticated
  using (student_id = auth.uid());

drop policy if exists "Staff view attendance reports" on public.attendance_reports;
create policy "Staff view attendance reports"
  on public.attendance_reports for select to authenticated
  using (
    public.has_role(auth.uid(), 'professor')
    or public.has_role(auth.uid(), 'coordenador')
  );

drop policy if exists "Signatures visible with report" on public.report_signatures;
create policy "Signatures visible with report"
  on public.report_signatures for select to authenticated
  using (
    exists (
      select 1
      from public.attendance_reports r
      where r.id = report_signatures.report_id
        and (
          r.student_id = auth.uid()
          or public.has_role(auth.uid(), 'professor')
          or public.has_role(auth.uid(), 'coordenador')
        )
    )
  );

grant select on public.attendance_reports to authenticated;
grant select on public.report_signatures to authenticated;

-- -----------------------------------------------------------------------------
-- Agregação para a aba Relatórios
-- -----------------------------------------------------------------------------

-- Uma linha por aluno × UC do semestre, com a carga total da UC, faltas e
-- percentual. O cálculo no banco evita o limite de 1000 linhas do PostgREST.
create or replace function public.class_attendance_report(
  p_class_id uuid,
  p_semester_number integer
)
returns table (
  student_id uuid,
  student_name text,
  roll_number integer,
  class_subject_id uuid,
  subject_code text,
  subject_name text,
  reference_lessons integer,
  missed_lessons integer,
  absence_pct numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with base as (
    select e.student_id,
           coalesce(p.full_name, 'Aluno') as student_name,
           e.roll_number,
           cs.id as class_subject_id,
           s.code as subject_code,
           s.name as subject_name,
           coalesce(
             public.workload_lessons(cs.workload_hours),
             public.workload_lessons(s.workload_hours),
             s.total_lessons,
             0
           )::int as reference_lessons,
           coalesce(m.missed, 0)::int as missed_lessons
    from public.enrollments e
    join public.class_subjects cs on cs.class_id = e.class_id
    join public.subjects s on s.id = cs.subject_id
    left join public.profiles p on p.id = e.student_id
    left join (
      select a.student_id, a.class_subject_id, sum(a.missed_classes)::int as missed
      from public.attendance a
      group by a.student_id, a.class_subject_id
    ) m on m.student_id = e.student_id and m.class_subject_id = cs.id
    where e.class_id = p_class_id
      and e.status = 'active'
      and (cs.semester_number is null or cs.semester_number = p_semester_number)
  )
  select student_id,
         student_name,
         roll_number,
         class_subject_id,
         subject_code,
         subject_name,
         reference_lessons,
         missed_lessons,
         case
           when reference_lessons > 0
             then round(100.0 * missed_lessons / reference_lessons, 1)
           else 0
         end as absence_pct
  from base
  order by coalesce(roll_number, 2147483647), student_name, subject_code;
$$;

grant execute on function public.class_attendance_report(uuid, integer) to authenticated;

-- Dias com falta do aluno, para preencher a lista do Acompanhamento Pedagógico.
create or replace function public.student_attendance_days(
  p_class_id uuid,
  p_student_id uuid,
  p_semester_number integer
)
returns table (
  class_subject_id uuid,
  attendance_date date,
  missed_classes integer
)
language sql
stable
security invoker
set search_path = public
as $$
  select a.class_subject_id, a.attendance_date, a.missed_classes
  from public.attendance a
  join public.class_subjects cs on cs.id = a.class_subject_id
  where cs.class_id = p_class_id
    and (cs.semester_number is null or cs.semester_number = p_semester_number)
    and a.student_id = p_student_id
    and a.missed_classes > 0
  order by a.attendance_date;
$$;

grant execute on function public.student_attendance_days(uuid, uuid, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- Emissão e assinatura
-- -----------------------------------------------------------------------------

create or replace function public.create_attendance_report(
  p_class_id uuid,
  p_student_id uuid,
  p_semester_number integer,
  p_report_type text,
  p_class_subject_ids uuid[],
  p_content jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_class record;
  v_course text;
  v_student_name text;
  v_issuer_name text;
  v_ids uuid[] := coalesce(p_class_subject_ids, '{}'::uuid[]);
  v_subject_count int;
  v_subjects jsonb;
  v_reference int;
  v_missed int;
  v_max_pct numeric;
  v_band text;
  v_snapshot jsonb;
  v_content jsonb := coalesce(p_content, '{}'::jsonb);
  v_hash text;
  v_id uuid;
  v_form_code text;
  v_title text;
  v_allowed boolean;
begin
  if v_uid is null then
    raise exception 'Faça login para emitir relatórios.';
  end if;

  if p_report_type not in ('controle_frequencia', 'acompanhamento_pedagogico') then
    raise exception 'Tipo de relatório inválido.';
  end if;

  if p_semester_number is null or p_semester_number < 1 or p_semester_number > 12 then
    raise exception 'Semestre inválido.';
  end if;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception 'Selecione ao menos uma UC.';
  end if;

  if jsonb_typeof(v_content) <> 'object' then
    raise exception 'Conteúdo do relatório inválido.';
  end if;

  select * into v_class from public.classes where id = p_class_id;
  if not found then
    raise exception 'Turma não encontrada.';
  end if;

  if v_class.course_id is not null then
    select c.name into v_course from public.courses c where c.id = v_class.course_id;
  end if;
  v_course := coalesce(v_course, v_class.course);

  select p.full_name into v_student_name
  from public.profiles p
  where p.id = p_student_id;
  if v_student_name is null then
    raise exception 'Aluno não encontrado.';
  end if;

  if not exists (
    select 1
    from public.enrollments e
    where e.class_id = p_class_id
      and e.student_id = p_student_id
      and e.status = 'active'
  ) then
    raise exception 'Aluno não está ativo nesta turma.';
  end if;

  select count(*)::int into v_subject_count
  from public.class_subjects cs
  where cs.id = any(v_ids)
    and cs.class_id = p_class_id
    and (cs.semester_number is null or cs.semester_number = p_semester_number);

  if v_subject_count <> coalesce(array_length(v_ids, 1), 0) then
    raise exception 'Uma ou mais UCs não pertencem a esta turma/semestre.';
  end if;

  if p_report_type = 'controle_frequencia' and v_subject_count <> 1 then
    raise exception 'O Controle de Frequência é emitido por UC.';
  end if;

  select public.has_role(v_uid, 'coordenador') or exists (
    select 1
    from public.class_subjects cs
    where cs.id = any(v_ids)
      and cs.teacher_id = v_uid
  ) into v_allowed;

  if not v_allowed then
    raise exception 'Apenas o professor das UCs ou a coordenação pode emitir relatórios.';
  end if;

  select p.full_name into v_issuer_name
  from public.profiles p
  where p.id = v_uid;

  select jsonb_agg(
           jsonb_build_object(
             'classSubjectId', x.class_subject_id,
             'code', x.subject_code,
             'name', x.subject_name,
             'referenceLessons', x.reference_lessons,
             'missedLessons', x.missed_lessons,
             'absencePct', x.absence_pct,
             'teacherName', x.teacher_name,
             'missedDays', coalesce(
               (
                 select jsonb_agg(
                          jsonb_build_object(
                            'date', to_char(a.attendance_date, 'DD/MM'),
                            'dateIso', a.attendance_date,
                            'missed', a.missed_classes
                          )
                          order by a.attendance_date
                        )
                 from public.attendance a
                 where a.student_id = p_student_id
                   and a.class_subject_id = x.class_subject_id
                   and a.missed_classes > 0
               ),
               '[]'::jsonb
             )
           )
           order by x.subject_code
         )
    into v_subjects
  from (
    select cs.id as class_subject_id,
           s.code as subject_code,
           s.name as subject_name,
           coalesce(
             public.workload_lessons(cs.workload_hours),
             public.workload_lessons(s.workload_hours),
             s.total_lessons,
             0
           )::int as reference_lessons,
           coalesce(m.missed, 0)::int as missed_lessons,
           tp.full_name as teacher_name,
           case
             when coalesce(
                    public.workload_lessons(cs.workload_hours),
                    public.workload_lessons(s.workload_hours),
                    s.total_lessons,
                    0
                  ) > 0
               then round(
                 100.0 * coalesce(m.missed, 0) /
                 coalesce(
                   public.workload_lessons(cs.workload_hours),
                   public.workload_lessons(s.workload_hours),
                   s.total_lessons,
                   0
                 ),
                 1
               )
             else 0
           end as absence_pct
    from public.class_subjects cs
    join public.subjects s on s.id = cs.subject_id
    left join public.profiles tp on tp.id = cs.teacher_id
    left join (
      select a.student_id, a.class_subject_id, sum(a.missed_classes)::int as missed
      from public.attendance a
      where a.student_id = p_student_id
      group by a.student_id, a.class_subject_id
    ) m on m.class_subject_id = cs.id
    where cs.id = any(v_ids)
  ) x;

  select coalesce(sum((s ->> 'referenceLessons')::int), 0),
         coalesce(sum((s ->> 'missedLessons')::int), 0),
         coalesce(max(
           case
             when (s ->> 'referenceLessons')::numeric > 0
               then 100.0 * (s ->> 'missedLessons')::numeric / (s ->> 'referenceLessons')::numeric
             else 0
           end
         ), 0)
    into v_reference, v_missed, v_max_pct
  from jsonb_array_elements(v_subjects) s;

  if v_max_pct < 10 then
    raise exception 'O aluno não atingiu 10%% de faltas em nenhuma UC selecionada.';
  end if;

  v_band := case
    when v_max_pct >= 25 then 'alerta_25'
    when v_max_pct >= 20 then 'alerta_20'
    when v_max_pct >= 15 then 'alerta_15'
    else 'alerta_10'
  end;

  v_form_code := case p_report_type
    when 'controle_frequencia' then 'FR-901-045-V9'
    else 'FR-901-045-V8'
  end;

  v_title := case p_report_type
    when 'controle_frequencia' then 'Controle de Frequência do Aluno - Guararapes'
    else 'Acompanhamento Pedagógico - Guararapes'
  end;

  v_snapshot := jsonb_build_object(
    'schoolName', 'Escola SENAI "Duque de Caxias"',
    'unit', 'Guararapes',
    'formCode', v_form_code,
    'title', v_title,
    'className', v_class.name,
    'course', v_course,
    'city', v_class.city,
    'year', v_class.year,
    'semesterNumber', p_semester_number,
    'studentName', v_student_name,
    'studentId', p_student_id,
    'issuedByName', v_issuer_name,
    'generatedAt', now(),
    'subjects', v_subjects
  );

  v_hash := encode(sha256(convert_to(v_snapshot::text || v_content::text, 'UTF8')), 'hex');

  insert into public.attendance_reports (
    class_id,
    semester_number,
    student_id,
    report_type,
    class_subject_id,
    class_subject_ids,
    band,
    absence_pct,
    missed_lessons,
    reference_lessons,
    status,
    snapshot,
    content,
    content_hash,
    issued_by
  ) values (
    p_class_id,
    p_semester_number,
    p_student_id,
    p_report_type,
    case when p_report_type = 'controle_frequencia' then v_ids[1] else null end,
    v_ids,
    v_band,
    v_max_pct,
    v_missed,
    v_reference,
    'emitido',
    v_snapshot,
    v_content,
    v_hash,
    v_uid
  ) returning id into v_id;

  return jsonb_build_object(
    'id', v_id,
    'status', 'emitido',
    'band', v_band,
    'absence_pct', v_max_pct
  );
end;
$$;

grant execute on function public.create_attendance_report(uuid, uuid, integer, text, uuid[], jsonb) to authenticated;

create or replace function public.sign_attendance_report(
  p_report_id uuid,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_report public.attendance_reports%rowtype;
  v_name text;
  v_allowed boolean;
  v_code text;
  v_signed_at timestamptz;
  v_status text;
  v_count int;
begin
  if v_uid is null then
    raise exception 'Faça login para assinar o relatório.';
  end if;

  if p_role not in ('aluno', 'docente') then
    raise exception 'Papel de assinatura inválido.';
  end if;

  select * into v_report
  from public.attendance_reports
  where id = p_report_id
  for update;

  if not found then
    raise exception 'Relatório não encontrado.';
  end if;

  if v_report.status = 'cancelado' then
    raise exception 'Este relatório foi cancelado.';
  end if;

  if v_report.status = 'assinado' then
    raise exception 'Este relatório já está assinado.';
  end if;

  if exists (
    select 1 from public.report_signatures s
    where s.report_id = p_report_id and s.role = p_role
  ) then
    raise exception 'Este relatório já foi assinado como %.', p_role;
  end if;

  if p_role = 'aluno' then
    if v_report.student_id <> v_uid then
      raise exception 'Somente o próprio aluno pode assinar como aluno.';
    end if;
  else
    select public.has_role(v_uid, 'coordenador') or exists (
      select 1
      from public.class_subjects cs
      where cs.id = any(v_report.class_subject_ids)
        and cs.teacher_id = v_uid
    ) into v_allowed;

    if not v_allowed then
      raise exception 'Apenas o professor das UCs ou a coordenação pode assinar como docente.';
    end if;
  end if;

  select p.full_name into v_name from public.profiles p where p.id = v_uid;
  v_name := coalesce(v_name, 'Usuário');

  v_code := upper(
    substr(
      encode(sha256(convert_to(random()::text || clock_timestamp()::text, 'UTF8')), 'hex'),
      1,
      10
    )
  );

  insert into public.report_signatures (
    report_id,
    role,
    signer_name,
    signer_user_id,
    method,
    content_hash,
    verification_code
  ) values (
    p_report_id,
    p_role,
    v_name,
    v_uid,
    'login',
    v_report.content_hash,
    v_code
  ) returning signed_at into v_signed_at;

  select count(*)::int into v_count
  from public.report_signatures
  where report_id = p_report_id and role in ('aluno', 'docente');

  v_status := case when v_count >= 2 then 'assinado' else 'assinado_parcial' end;

  update public.attendance_reports
     set status = v_status,
         updated_at = now()
   where id = p_report_id;

  return jsonb_build_object(
    'status', v_status,
    'signed_at', v_signed_at,
    'verification_code', v_code
  );
end;
$$;

grant execute on function public.sign_attendance_report(uuid, text) to authenticated;

create or replace function public.cancel_attendance_report(p_report_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_report public.attendance_reports%rowtype;
begin
  if v_uid is null then
    raise exception 'Faça login para cancelar relatórios.';
  end if;

  select * into v_report
  from public.attendance_reports
  where id = p_report_id
  for update;

  if not found then
    raise exception 'Relatório não encontrado.';
  end if;

  if v_report.status = 'assinado' then
    raise exception 'Relatório assinado não pode ser cancelado. Emita uma retificação.';
  end if;

  if v_report.issued_by is distinct from v_uid
     and not public.has_role(v_uid, 'coordenador') then
    raise exception 'Apenas quem emitiu o relatório ou a coordenação pode cancelá-lo.';
  end if;

  update public.attendance_reports
     set status = 'cancelado',
         updated_at = now()
   where id = p_report_id;

  return jsonb_build_object('status', 'cancelado');
end;
$$;

grant execute on function public.cancel_attendance_report(uuid) to authenticated;
