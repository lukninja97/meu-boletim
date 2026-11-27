import { supabase } from "@/integrations/supabase/client";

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
    supabase.from("class_subjects").select("id, subject_id").eq("class_id", classId)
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
      required: s?.total_lessons ?? null,
      missingGrades: studentIds.filter((id) => !graded.has(id)).map((id) => profs?.find((p) => p.id === id)?.full_name ?? "Aluno"),
    };
  });
}

/** Fecha o semestre ativo e ativa o próximo, vinculando as matérias dele. */
export async function closeSemester(classId: string, courseId: string | null, semester: number, totalSemesters: number) {
  const { error } = await supabase.from("class_semesters")
    .update({ status: "concluido", closed_at: new Date().toISOString() })
    .eq("class_id", classId).eq("semester_number", semester);
  if (error) throw error;
  const next = semester + 1;
  if (next > totalSemesters) return { finished: true };
  const { error: e2 } = await supabase.from("class_semesters").update({ status: "ativo" })
    .eq("class_id", classId).eq("semester_number", next);
  if (e2) throw e2;
  await supabase.from("classes").update({ semester: next }).eq("id", classId);
  if (courseId) {
    const { data: crs } = await supabase.from("course_subjects").select("subject_id")
      .eq("course_id", courseId).eq("semester_number", next);
    const { data: { user } } = await supabase.auth.getUser();
    if (crs?.length) {
      const { error: e3 } = await supabase.from("class_subjects").insert(
        crs.map((c) => ({ class_id: classId, subject_id: c.subject_id, teacher_id: user?.id, semester_number: next }))
      );
      if (e3) throw e3;
    }
  }
  return { finished: false };
}
