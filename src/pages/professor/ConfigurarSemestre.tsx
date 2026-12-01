import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, CheckCircle2, Clock, Users } from "lucide-react";
import ClassScheduleEditor from "@/components/ClassScheduleEditor";
import { toast } from "@/hooks/use-toast";

interface ClassInfo {
  id: string;
  name: string;
  semester: number;
}

interface SubjectLink {
  id: string;
  subject_id: string;
  teacher_id: string | null;
}

interface Subject {
  id: string;
  code: string;
  name: string;
}

interface Teacher {
  id: string;
  full_name: string;
}

const ConfigurarSemestre = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [classInfo, setClassInfo] = useState<ClassInfo | null>(null);
  const [links, setLinks] = useState<SubjectLink[]>([]);
  const [subjects, setSubjects] = useState<Map<string, Subject>>(new Map());
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [teacherChoice, setTeacherChoice] = useState<Record<string, string>>({});
  const [schedule, setSchedule] = useState({ blocks: 0, lessons: 0 });
  const [loading, setLoading] = useState(true);
  const [savingTeachers, setSavingTeachers] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSchedule = async (classId: string, semester: number) => {
    const { data } = await supabase
      .from("class_schedules")
      .select("lessons_count")
      .eq("class_id", classId)
      .eq("semester_number", semester)
      .gt("lessons_count", 0);
    setSchedule({
      blocks: data?.length ?? 0,
      lessons: (data ?? []).reduce((sum, row) => sum + row.lessons_count, 0),
    });
  };

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const { data: cls, error: classError } = await supabase
        .from("classes")
        .select("id, name, semester")
        .eq("id", id)
        .maybeSingle();

      if (cancelled) return;
      if (classError || !cls) {
        setError(classError?.message ?? "Turma não encontrada.");
        setLoading(false);
        return;
      }

      const [{ data: linkRows, error: linkError }, { data: profRoles }] = await Promise.all([
        supabase
          .from("class_subjects")
          .select("id, subject_id, teacher_id, semester_number")
          .eq("class_id", cls.id)
          .or(`semester_number.is.null,semester_number.eq.${cls.semester}`),
        supabase.from("user_roles").select("user_id").eq("role", "professor"),
      ]);

      if (cancelled) return;
      if (linkError) {
        setError(linkError.message);
        setLoading(false);
        return;
      }

      const subjectIds = Array.from(new Set((linkRows ?? []).map((l) => l.subject_id)));
      const teacherIds = Array.from(new Set((profRoles ?? []).map((r) => r.user_id)));

      const [subs, profs] = await Promise.all([
        subjectIds.length
          ? supabase.from("subjects").select("id, code, name").in("id", subjectIds).order("code")
          : Promise.resolve({ data: [] as Subject[] }),
        teacherIds.length
          ? supabase.from("profiles").select("id, full_name").in("id", teacherIds).order("full_name")
          : Promise.resolve({ data: [] as Teacher[] }),
      ]);

      if (cancelled) return;
      const rows = linkRows ?? [];
      setClassInfo(cls);
      setLinks(rows);
      setSubjects(new Map((subs.data ?? []).map((s) => [s.id, s])));
      setTeachers(profs.data ?? []);
      setTeacherChoice(Object.fromEntries(rows.map((l) => [l.id, l.teacher_id ?? "none"])));
      await loadSchedule(cls.id, cls.semester);
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const saveTeachers = async () => {
    setSavingTeachers(true);
    const next = links.map((link) => ({
      ...link,
      teacher_id: teacherChoice[link.id] && teacherChoice[link.id] !== "none" ? teacherChoice[link.id] : null,
    }));
    let failure: string | null = null;
    for (const link of next) {
      const current = links.find((l) => l.id === link.id);
      if ((current?.teacher_id ?? null) === link.teacher_id) continue;
      const { error: updateError } = await supabase
        .from("class_subjects")
        .update({ teacher_id: link.teacher_id })
        .eq("id", link.id);
      if (updateError) {
        failure = updateError.message;
        break;
      }
    }
    setSavingTeachers(false);
    if (failure) {
      toast({ title: "Erro ao salvar professores", description: failure, variant: "destructive" });
      return;
    }
    setLinks(next);
    toast({ title: "Professores atualizados", description: "As matérias do semestre já têm responsáveis." });
  };

  const missingTeachers = links.filter((l) => !l.teacher_id).length;
  const scheduleReady = schedule.lessons > 0;
  const ready = links.length > 0 && missingTeachers === 0 && scheduleReady;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (error || !classInfo) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="space-y-3 text-center">
          <p className="text-destructive">{error ?? "Turma não encontrada."}</p>
          <Button variant="outline" onClick={() => navigate("/professor/turmas")}>
            Voltar para turmas
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto flex items-center gap-4 px-4 py-4">
          <Button variant="outline" onClick={() => navigate(`/professor/turmas/${classInfo.id}`)}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar para a turma
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Configurar {classInfo.semester}º semestre</h1>
            <p className="text-sm text-muted-foreground">{classInfo.name}</p>
          </div>
        </div>
      </header>

      <main className="container mx-auto space-y-6 px-4 py-8">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" /> 1. Professores das matérias
            </CardTitle>
            <CardDescription>
              Escolha quem leciona cada matéria do semestre. Matérias repetidas já vêm com o professor do
              semestre anterior; as novas começam sem responsável.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {links.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma matéria vinculada a este semestre. Ajuste a grade do curso ou os vínculos em Turmas.
              </p>
            ) : (
              <div className="space-y-2">
                {links.map((link) => {
                  const subject = subjects.get(link.subject_id);
                  return (
                    <div
                      key={link.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold">{subject?.code ?? "?"}</span>{" "}
                        <span className="text-sm text-muted-foreground">{subject?.name ?? "Matéria"}</span>
                      </div>
                      <Select
                        value={teacherChoice[link.id] ?? "none"}
                        onValueChange={(value) => setTeacherChoice((prev) => ({ ...prev, [link.id]: value }))}
                      >
                        <SelectTrigger className="w-[260px]">
                          <SelectValue placeholder="Professor" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Sem professor</SelectItem>
                          {teachers.map((teacher) => (
                            <SelectItem key={teacher.id} value={teacher.id}>
                              {teacher.full_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {missingTeachers === 0
                  ? "Todas as matérias têm professor."
                  : `${missingTeachers} matéria${missingTeachers === 1 ? "" : "s"} sem professor.`}
              </p>
              <Button onClick={saveTeachers} disabled={savingTeachers || links.length === 0}>
                {savingTeachers ? "Salvando..." : "Salvar professores"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Clock className="h-5 w-5 text-primary" /> 2. Horário do semestre
          </h2>
          <p className="text-sm text-muted-foreground">
            Monte os blocos de aula do {classInfo.semester}º semestre. O horário dos semestres anteriores fica
            preservado.
          </p>
        </div>

        <ClassScheduleEditor
          classId={classInfo.id}
          semester={classInfo.semester}
          subjects={Array.from(subjects.values())}
          onSaved={() => loadSchedule(classInfo.id, classInfo.semester)}
        />

        <Card className={ready ? "border-primary/50 bg-primary/5" : undefined}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {ready ? <CheckCircle2 className="h-5 w-5 text-primary" /> : <Clock className="h-5 w-5 text-muted-foreground" />}
              {ready ? "Semestre pronto para começar" : "Falta configurar"}
            </CardTitle>
            <CardDescription>
              {ready
                ? "Professores definidos e horário montado. A chamada já pode ser lançada."
                : "Defina os professores e monte o horário para liberar a chamada do semestre."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge variant={missingTeachers === 0 ? "default" : "secondary"}>
                {missingTeachers === 0 ? "Professores ok" : `${missingTeachers} sem professor`}
              </Badge>
              <Badge variant={scheduleReady ? "default" : "secondary"}>
                {scheduleReady ? `${schedule.lessons} aulas por semana` : "Horário vazio"}
              </Badge>
            </div>
            <Button variant={ready ? "default" : "outline"} onClick={() => navigate(`/professor/turmas/${classInfo.id}`)}>
              Ir para a turma
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};

export default ConfigurarSemestre;
