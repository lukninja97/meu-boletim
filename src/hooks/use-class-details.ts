import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { taughtLessons } from "@/lib/semester";

export interface ClassInfo {
  id: string;
  name: string;
  year: number;
  semester: number;
  city: string | null;
  course: string | null;
  courseId: string | null;
  teacherId: string | null;
}

export interface CourseInfo {
  name: string;
  code: string;
  totalSemesters: number;
}

export interface SemesterInfo {
  semesterNumber: number;
  status: string;
}

export interface SubjectProgress {
  classSubjectId: string;
  subjectId: string;
  code: string;
  name: string;
  requiredLessons: number | null;
  taughtLessons: number;
  teacherId: string | null;
  teacherName: string | null;
}

export interface ScheduleBlock {
  dayOfWeek: number;
  orderIndex: number;
  lessonsCount: number;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherId: string | null;
  teacherName: string | null;
}

export interface StudentGrade {
  value: number;
  observations: string | null;
}

export interface StudentDetails {
  id: string;
  fullName: string;
  /** Número de chamada fixo na matrícula (turma + aluno). */
  rollNumber: number | null;
  /** Faltas por vínculo turma/matéria. */
  missed: Record<string, number>;
  /** Nota única por vínculo turma/matéria. */
  grades: Record<string, StudentGrade>;
}

export interface ClassDetails {
  classInfo: ClassInfo;
  course: CourseInfo | null;
  semesters: SemesterInfo[];
  subjects: SubjectProgress[];
  schedule: ScheduleBlock[];
  students: StudentDetails[];
  meId: string | null;
  totals: {
    taught: number;
    required: number;
    progressPct: number;
  };
}

interface AttendanceRow {
  class_subject_id: string;
  student_id: string;
  attendance_date: string;
  total_classes: number;
  missed_classes: number | null;
}

/**
 * Carrega tudo o que a tela de detalhes da turma mostra, no semestre ativo:
 * matérias/professores, aulas dadas (via chamada), horário, alunos e notas.
 */
export function useClassDetails(classId: string | undefined) {
  const [data, setData] = useState<ClassDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!classId) {
      setData(null);
      setError("Turma não informada.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data: cls, error: clsError } = await supabase
        .from("classes")
        .select("id, name, year, semester, city, course, course_id, teacher_id")
        .eq("id", classId)
        .maybeSingle();

      if (clsError) throw clsError;
      if (!cls) {
        setData(null);
        setError("Turma não encontrada.");
        setLoading(false);
        return;
      }

      const [courseRes, semestersRes, linksRes, scheduleRes, enrollRes, authRes] = await Promise.all([
        cls.course_id
          ? supabase.from("courses").select("name, code, total_semesters").eq("id", cls.course_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from("class_semesters")
          .select("semester_number, status")
          .eq("class_id", cls.id)
          .order("semester_number"),
        supabase
          .from("class_subjects")
          .select("id, subject_id, teacher_id, semester_number")
          .eq("class_id", cls.id)
          .or(`semester_number.is.null,semester_number.eq.${cls.semester}`),
        supabase
          .from("class_schedules")
          .select("subject_id, day_of_week, lessons_count, order_index")
          .eq("class_id", cls.id)
          .gt("lessons_count", 0)
          .order("day_of_week")
          .order("order_index"),
        supabase
          .from("enrollments")
          .select("student_id, roll_number")
          .eq("class_id", cls.id)
          .eq("status", "active"),
        supabase.auth.getUser(),
      ]);

      const firstError =
        courseRes.error || semestersRes.error || linksRes.error || scheduleRes.error || enrollRes.error;
      if (firstError) throw firstError;

      const links = linksRes.data ?? [];
      const scheduleRows = scheduleRes.data ?? [];
      const enrollmentRows = enrollRes.data ?? [];
      const studentIds = enrollmentRows.map((e) => e.student_id);
      const rollByStudent = new Map(enrollmentRows.map((e) => [e.student_id, e.roll_number]));

      // Uma matéria pode estar no horário sem estar no vínculo ativo; buscamos
      // as duas origens para nunca exibir "?" no quadro.
      const subjectIds = Array.from(
        new Set([...links.map((l) => l.subject_id), ...scheduleRows.map((s) => s.subject_id)])
      );
      const teacherIds = Array.from(
        new Set(links.map((l) => l.teacher_id).filter((id): id is string => Boolean(id)))
      );
      const classSubjectIds = links.map((l) => l.id);

      const [subjectsRes, teachersRes, attendanceRes, studentsRes, gradesRes] = await Promise.all([
        subjectIds.length
          ? supabase.from("subjects").select("id, code, name, total_lessons").in("id", subjectIds)
          : Promise.resolve({ data: [], error: null }),
        teacherIds.length
          ? supabase.from("profiles").select("id, full_name").in("id", teacherIds)
          : Promise.resolve({ data: [], error: null }),
        classSubjectIds.length
          ? supabase
              .from("attendance")
              .select("class_subject_id, student_id, attendance_date, total_classes, missed_classes")
              .in("class_subject_id", classSubjectIds)
          : Promise.resolve({ data: [], error: null }),
        studentIds.length
          ? supabase.from("profiles").select("id, full_name").in("id", studentIds)
          : Promise.resolve({ data: [], error: null }),
        classSubjectIds.length
          ? supabase
              .from("grades")
              .select("student_id, class_subject_id, grade_value, observations")
              .in("class_subject_id", classSubjectIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const secondError =
        subjectsRes.error || teachersRes.error || attendanceRes.error || studentsRes.error || gradesRes.error;
      if (secondError) throw secondError;

      const subjectById = new Map((subjectsRes.data ?? []).map((s) => [s.id, s]));
      const teacherById = new Map((teachersRes.data ?? []).map((p) => [p.id, p]));
      const linkBySubject = new Map(links.map((l) => [l.subject_id, l]));

      const attendanceRows = (attendanceRes.data ?? []) as AttendanceRow[];
      const attendanceByLink = new Map<string, AttendanceRow[]>();
      const missedByStudent = new Map<string, Record<string, number>>();
      attendanceRows.forEach((row) => {
        const list = attendanceByLink.get(row.class_subject_id) ?? [];
        list.push(row);
        attendanceByLink.set(row.class_subject_id, list);

        const missed = missedByStudent.get(row.student_id) ?? {};
        missed[row.class_subject_id] = (missed[row.class_subject_id] ?? 0) + (row.missed_classes ?? 0);
        missedByStudent.set(row.student_id, missed);
      });

      const gradesByStudent = new Map<string, Record<string, StudentGrade>>();
      (gradesRes.data ?? []).forEach((row) => {
        const grades = gradesByStudent.get(row.student_id) ?? {};
        grades[row.class_subject_id] = {
          value: Number(row.grade_value),
          observations: row.observations,
        };
        gradesByStudent.set(row.student_id, grades);
      });

      const subjects: SubjectProgress[] = links
        .map((link) => {
          const subject = subjectById.get(link.subject_id);
          return {
            classSubjectId: link.id,
            subjectId: link.subject_id,
            code: subject?.code ?? "?",
            name: subject?.name ?? "Matéria",
            requiredLessons: subject?.total_lessons ?? null,
            taughtLessons: taughtLessons(attendanceByLink.get(link.id) ?? []),
            teacherId: link.teacher_id,
            teacherName: link.teacher_id ? teacherById.get(link.teacher_id)?.full_name ?? null : null,
          };
        })
        .sort((a, b) => a.code.localeCompare(b.code));

      const schedule: ScheduleBlock[] = scheduleRows.map((row) => {
        const subject = subjectById.get(row.subject_id);
        const link = linkBySubject.get(row.subject_id);
        const teacherId = link?.teacher_id ?? null;
        return {
          dayOfWeek: row.day_of_week,
          orderIndex: row.order_index,
          lessonsCount: row.lessons_count,
          subjectId: row.subject_id,
          subjectCode: subject?.code ?? "?",
          subjectName: subject?.name ?? "Matéria",
          teacherId,
          teacherName: teacherId ? teacherById.get(teacherId)?.full_name ?? null : null,
        };
      });

      const students: StudentDetails[] = (studentsRes.data ?? [])
        .map((profile) => ({
          id: profile.id,
          fullName: profile.full_name,
          rollNumber: rollByStudent.get(profile.id) ?? null,
          missed: missedByStudent.get(profile.id) ?? {},
          grades: gradesByStudent.get(profile.id) ?? {},
        }))
        .sort((a, b) => {
          const ra = a.rollNumber ?? Number.MAX_SAFE_INTEGER;
          const rb = b.rollNumber ?? Number.MAX_SAFE_INTEGER;
          return ra - rb || a.fullName.localeCompare(b.fullName, "pt-BR");
        });

      const totals = subjects.reduce(
        (acc, subject) => {
          acc.taught += subject.taughtLessons;
          acc.required += subject.requiredLessons ?? 0;
          return acc;
        },
        { taught: 0, required: 0 }
      );

      setData({
        classInfo: {
          id: cls.id,
          name: cls.name,
          year: cls.year,
          semester: cls.semester,
          city: cls.city,
          course: cls.course,
          courseId: cls.course_id,
          teacherId: cls.teacher_id,
        },
        course: courseRes.data
          ? {
              name: courseRes.data.name,
              code: courseRes.data.code,
              totalSemesters: courseRes.data.total_semesters,
            }
          : null,
        semesters: (semestersRes.data ?? []).map((s) => ({
          semesterNumber: s.semester_number,
          status: s.status,
        })),
        subjects,
        schedule,
        students,
        meId: authRes.data.user?.id ?? null,
        totals: {
          ...totals,
          progressPct: totals.required > 0 ? Math.round((totals.taught / totals.required) * 100) : 0,
        },
      });
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : "Erro ao carregar a turma.");
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, loading, error, reload: load };
}
