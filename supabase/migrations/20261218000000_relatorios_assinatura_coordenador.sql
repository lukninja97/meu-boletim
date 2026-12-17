-- Relatórios de frequência: a coordenação não emite relatórios (apenas o
-- professor emite) e ganha assinatura própria na coluna "Coordenação".
-- A assinatura da coordenação é opcional e pode ser registrada mesmo depois
-- que docente e aluno já assinaram (status "assinado").

alter table public.report_signatures
  drop constraint if exists report_signatures_role_check;
alter table public.report_signatures
  add constraint report_signatures_role_check
  check (role in ('aluno', 'docente', 'coordenador'));
-- Relatórios de frequência: professores também podem emitir e assinar
-- relatórios de UCs de outros docentes da turma (ex.: SOP), não apenas
-- das UCs em que estão vinculados como teacher_id.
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

  select public.has_role(v_uid, 'professor')
    into v_allowed;

  if not v_allowed then
    raise exception 'Apenas o professor pode emitir relatórios. A coordenação assina o documento.';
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

  if p_role not in ('aluno', 'docente', 'coordenador') then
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

  if v_report.status = 'assinado' and p_role <> 'coordenador' then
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
  elsif p_role = 'coordenador' then
    select public.has_role(v_uid, 'coordenador') into v_allowed;

    if not v_allowed then
      raise exception 'Apenas a coordenação pode assinar como coordenação.';
    end if;
  else
    select public.has_role(v_uid, 'professor') into v_allowed;

    if not v_allowed then
      raise exception 'Apenas o professor pode assinar como docente.';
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
