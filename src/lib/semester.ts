import { supabase } from "@/integrations/supabase/client";
import { semesterLessons } from "@/lib/workload";

/** Matérias da turma no semestre ativo (vínculos sem semestre contam sempre). */
export async function activeClassSubjects(classId: string) {
  const { data: cls } = await supabase.from("classes").select("semester").eq("id", classId).maybeSingle();
  const n = cls?.semester ?? 1;
  return supabase
    .from("class_subjects")
    .select("id, subject_id")
    .eq("class_id", classId)
    .or(`semester_number.is.null,semester_number.eq.${n}`);
}

export interface SubjectCheck {
  code: string;
  name: string;
  taught: number;
  required: number | null;
  missingGrades: string[];
}

export function subjectReady(s: SubjectCheck) {
  return s.required != null && s.taught >= s.required && s.missingGrades.length === 0;
}

export async function checkSemester(classId: string, semester: number): Promise<SubjectCheck[]> {
  const [{ data: cs }, { data: enr }] = await Promise.all([
    supabase.from("class_subjects").select("id, subject_id, workload_hours").eq("class_id", classId)
      .or(`semester_number.is.null,semester_number.eq.${semester}`),
    supabase.from("enrollments").select("student_id").eq("class_id", classId),
  ]);
  const links = cs || [];
  const studentIds = (enr || []).map((e) => e.student_id);
  if (!links.length) return [];
  const csIds = links.map((l) => l.id);
  const [{ data: subs }, { data: taught }, { data: grades }, { data: profs }] = await Promise.all([
    supabase.from("subjects").select("id, name, code, total_lessons").in("id", links.map((l) => l.subject_id)),
    supabase.rpc("class_taught_lessons", { p_class_id: classId }),
    supabase.from("grades").select("class_subject_id, student_id").in("class_subject_id", csIds),
    studentIds.length ? supabase.from("profiles").select("id, full_name").in("id", studentIds) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
  ]);
  return links.map((l) => {
    const s = subs?.find((x) => x.id === l.subject_id);
    const graded = new Set((grades || []).filter((g) => g.class_subject_id === l.id).map((g) => g.student_id));
    return {
      code: s?.code ?? "?",
      name: s?.name ?? "",
      taught: (taught ?? []).find((t) => t.class_subject_id === l.id)?.taught_lessons ?? 0,
      required: semesterLessons(l.workload_hours, s?.total_lessons),
      missingGrades: studentIds.filter((id) => !graded.has(id)).map((id) => profs?.find((p) => p.id === id)?.full_name ?? "Aluno"),
    };
  });
}

/** Fecha o semestre ativo e ativa o próximo, vinculando as matérias dele. */
export interface CloseSemesterResult {
  finished: boolean;
  semester: number;
}

export async function closeSemester(classId: string): Promise<CloseSemesterResult> {
  const { data, error } = await supabase.rpc("close_semester", { p_class_id: classId });
  if (error) throw error;
  return data as unknown as CloseSemesterResult;
}

/** Reabre o semestre anterior ao ativo (ou o último, se o curso terminou). */
export async function reopenSemester(classId: string, semester?: number) {
  const args = semester ? { p_class_id: classId, p_semester: semester } : { p_class_id: classId };
  const { data, error } = await supabase.rpc("reopen_semester", args);
  if (error) throw error;
  return data as unknown as { semester: number };
}
