import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import StudentHeader from "@/components/StudentHeader";
import StudentAttendanceReports from "@/components/StudentAttendanceReports";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { absencePercent, absenceTone } from "@/lib/absence";
import { toast } from "@/hooks/use-toast";

interface SubjectRow {
  classSubjectId: string;
  name: string;
  code: string;
  grade: number | null;
  absence: number;
  givenLessons: number;
}

interface ClassInfo {
  name: string;
  course: string | null;
  year: number;
  semester: number;
  city: string | null;
}

const gradeTone = (value: number) =>
  value >= 50 ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800";

const AlunoTurmaDetalhes = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [studentName, setStudentName] = useState("");
  const [studentId, setStudentId] = useState("");
  const [classInfo, setClassInfo] = useState<ClassInfo | null>(null);
  const [semesters, setSemesters] = useState<{ semesterNumber: number; status: string }[]>([]);
  const [viewSemester, setViewSemester] = useState<number | null>(null);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      if (!id) {
        setError("Turma não informada.");
        setLoading(false);
        return;
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate("/auth");
        return;
      }
      setStudentId(user.id);

      const [profileRes, enrollmentRes] = await Promise.all([
        supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
        supabase
          .from("enrollments")
          .select("id")
          .eq("student_id", user.id)
          .eq("class_id", id)
          .maybeSingle(),
      ]);

      setStudentName(
        profileRes.data?.full_name ?? user.user_metadata?.full_name ?? user.email ?? "Aluno"
      );

      if (!enrollmentRes.data) {
        setError("Turma não encontrada entre as suas matrículas.");
        setLoading(false);
        return;
      }

      const { data: cls, error: classError } = await supabase
        .from("classes")
        .select("id, name, course, year, semester, city")
        .eq("id", id)
        .maybeSingle();

      if (classError || !cls) {
        setError(classError?.message ?? "Turma não encontrada.");
        setLoading(false);
        return;
      }

      setClassInfo({
        name: cls.name,
        course: cls.course,
        year: cls.year,
        semester: cls.semester,
        city: cls.city,
      });

      const { data: sems } = await supabase
        .from("class_semesters")
        .select("semester_number, status")
        .eq("class_id", cls.id)
        .order("semester_number");
      setSemesters(
        (sems ?? []).map((s) => ({ semesterNumber: s.semester_number, status: s.status }))
      );

      const targetSemester = viewSemester ?? cls.semester;

      const { data: links, error: linksError } = await supabase
        .from("class_subjects")
        .select("id, subject_id, semester_number")
        .eq("class_id", cls.id)
        .or(`semester_number.is.null,semester_number.eq.${targetSemester}`);

      if (linksError) {
        setError(linksError.message);
        setLoading(false);
        return;
      }

      const linkRows = links ?? [];
      const classSubjectIds = linkRows.map((link) => link.id);
      const subjectIds = Array.from(new Set(linkRows.map((link) => link.subject_id)));

      const [gradesRes, attendanceRes, subjectsRes] = await Promise.all([
        classSubjectIds.length
          ? supabase
              .from("grades")
              .select("class_subject_id, grade_value")
              .eq("student_id", user.id)
              .in("class_subject_id", classSubjectIds)
          : Promise.resolve({ data: [], error: null }),
        classSubjectIds.length
          ? supabase
              .from("attendance")
              .select("class_subject_id, total_classes, missed_classes")
              .eq("student_id", user.id)
              .in("class_subject_id", classSubjectIds)
          : Promise.resolve({ data: [], error: null }),
        subjectIds.length
          ? supabase.from("subjects").select("id, name, code").in("id", subjectIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      const firstError = gradesRes.error || attendanceRes.error || subjectsRes.error;
      if (firstError) {
        setError(firstError.message);
        setLoading(false);
        return;
      }

      const subjectById = new Map((subjectsRes.data ?? []).map((subject) => [subject.id, subject]));
      const gradeByLink = new Map(
        (gradesRes.data ?? []).map((grade) => [grade.class_subject_id, Number(grade.grade_value)])
      );

      const attendanceByLink = new Map<string, { missed: number; given: number }>();
      (attendanceRes.data ?? []).forEach((row) => {
        const totals = attendanceByLink.get(row.class_subject_id) ?? { missed: 0, given: 0 };
        totals.missed += row.missed_classes ?? 0;
        totals.given += row.total_classes ?? 0;
        attendanceByLink.set(row.class_subject_id, totals);
      });

      const rows = linkRows
        .map((link) => {
          const subject = subjectById.get(link.subject_id);
          const attendance = attendanceByLink.get(link.id) ?? { missed: 0, given: 0 };
          return {
            classSubjectId: link.id,
            name: subject?.name ?? "Matéria",
            code: subject?.code ?? "?",
            grade: gradeByLink.get(link.id) ?? null,
            absence: absencePercent(attendance.missed, attendance.given),
            givenLessons: attendance.given,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

      setSubjects(rows);
      setLoading(false);
    };

    load();
  }, [id, navigate, viewSemester]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background">
        <StudentHeader
          studentName={studentName}
          title="Turma"
          onBack={() => navigate("/aluno")}
        />
        <main className="container mx-auto px-4 py-8">
          <Card>
            <CardHeader>
              <CardTitle>Turma não encontrada</CardTitle>
              <CardDescription>{error}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Volte para a área do aluno e escolha uma das suas turmas.
              </p>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  const shownSemester = viewSemester ?? classInfo?.semester ?? 1;
  const subtitle = classInfo
    ? [classInfo.course, classInfo.city, `${classInfo.year} · ${shownSemester}º semestre`]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  return (
    <div className="min-h-screen bg-background">
      <StudentHeader
        studentName={studentName}
        title={classInfo?.name ?? "Turma"}
        subtitle={subtitle}
        onBack={() => navigate("/aluno")}
      />

      <main className="container mx-auto space-y-6 px-4 py-8">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Notas e frequência</CardTitle>
              <CardDescription>
                Nota única por matéria e percentual de falta sobre as aulas dadas.
              </CardDescription>
            </div>
            {semesters.length > 0 && (
              <Select value={String(shownSemester)} onValueChange={(value) => setViewSemester(Number(value))}>
                <SelectTrigger className="w-[210px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {semesters.map((semester) => (
                    <SelectItem key={semester.semesterNumber} value={String(semester.semesterNumber)}>
                      {semester.semesterNumber}º semestre ·{" "}
                      {semester.status === "concluido" ? "concluído" : semester.status === "ativo" ? "ativo" : "pendente"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </CardHeader>
          <CardContent>
            {shownSemester !== classInfo?.semester && (
              <p className="mb-3 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                Você está consultando o {shownSemester}º semestre concluído. Os dados são somente para leitura.
              </p>
            )}
            {subjects.length === 0 ? (
              <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
                Nenhuma matéria vinculada a esta turma.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Matéria</TableHead>
                      <TableHead className="text-center">Nota</TableHead>
                      <TableHead className="text-center">Frequência</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subjects.map((subject) => (
                      <TableRow key={subject.classSubjectId}>
                        <TableCell>
                          <div className="font-medium text-foreground">{subject.name}</div>
                          <div className="text-xs text-muted-foreground">{subject.code}</div>
                        </TableCell>
                        <TableCell className="text-center">
                          {subject.grade === null ? (
                            <span className="text-sm text-muted-foreground">Sem nota</span>
                          ) : (
                            <span
                              className={`inline-flex min-w-12 justify-center rounded-lg px-3 py-1 text-base font-bold ${gradeTone(
                                subject.grade
                              )}`}
                            >
                              {Math.round(subject.grade)}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          <span
                            className={`inline-flex min-w-14 justify-center rounded-lg px-3 py-1 text-base font-bold ${absenceTone(
                              subject.absence
                            )}`}
                          >
                            {subject.absence}%
                          </span>
                          <div className="mt-1 text-[11px] text-muted-foreground">
                            {subject.givenLessons} aula
                            {subject.givenLessons === 1 ? "" : "s"} dada
                            {subject.givenLessons === 1 ? "" : "s"}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <StudentAttendanceReports
          classId={id ?? ""}
          semester={shownSemester}
          studentId={studentId}
        />
      </main>
    </div>
  );
};

export default AlunoTurmaDetalhes;
