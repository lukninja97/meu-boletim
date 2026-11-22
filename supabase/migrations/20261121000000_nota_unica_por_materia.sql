-- Nota única por matéria: a nota passa a ser "da matéria na turma/semestre"
-- (class_subject), sem tipo de avaliação nem data. Como cada semestre tem seu
-- próprio class_subject, o histórico continua separado ao fechar o semestre.
alter table public.grades
  drop constraint if exists grades_student_id_class_subject_id_grade_type_grade_date_key;

alter table public.grades
  drop constraint if exists grades_grade_type_check;

alter table public.grades
  drop column if exists grade_type,
  drop column if exists grade_date;

alter table public.grades
  add constraint grades_student_id_class_subject_id_key
  unique (student_id, class_subject_id);
