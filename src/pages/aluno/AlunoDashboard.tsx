import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import StudentHeader from "@/components/StudentHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/hooks/use-toast";

interface StudentClass {
  id: string;
  name: string;
  course: string | null;
  year: number;
  semester: number;
  city: string | null;
  status: string;
  enrollmentDate: string | null;
}

const AlunoDashboard = () => {
  const navigate = useNavigate();
  const [studentName, setStudentName] = useState("");
  const [classes, setClasses] = useState<StudentClass[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate("/auth");
        return;
      }

      const [profileRes, enrollRes] = await Promise.all([
        supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
        supabase
          .from("enrollments")
          .select("class_id, status, enrollment_date")
          .eq("student_id", user.id),
      ]);

      setStudentName(
        profileRes.data?.full_name ?? user.user_metadata?.full_name ?? user.email ?? "Aluno"
      );

      if (enrollRes.error) {
        toast({
          title: "Erro ao carregar suas turmas",
          description: enrollRes.error.message,
          variant: "destructive",
        });
        setLoading(false);
        return;
      }

      const enrollmentByClass = new Map(
        (enrollRes.data ?? []).map((enrollment) => [enrollment.class_id, enrollment])
      );
      const classIds = Array.from(enrollmentByClass.keys());

      if (!classIds.length) {
        setClasses([]);
        setLoading(false);
        return;
      }

      const { data: classesData, error: classesError } = await supabase
        .from("classes")
        .select("id, name, course, year, semester, city")
        .in("id", classIds);

      if (classesError) {
        toast({
          title: "Erro ao carregar suas turmas",
          description: classesError.message,
          variant: "destructive",
        });
        setLoading(false);
        return;
      }

      const list = (classesData ?? []).map((cls) => {
        const enrollment = enrollmentByClass.get(cls.id);
        return {
          id: cls.id,
          name: cls.name,
          course: cls.course,
          year: cls.year,
          semester: cls.semester,
          city: cls.city,
          status: enrollment?.status ?? "active",
          enrollmentDate: enrollment?.enrollment_date ?? null,
        };
      });

      setClasses(
        list.sort(
          (a, b) =>
            Number(b.status === "active") - Number(a.status === "active") ||
            a.name.localeCompare(b.name, "pt-BR")
        )
      );
      setLoading(false);
    };

    load();
  }, [navigate]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <StudentHeader
        studentName={studentName}
        title="Área do Aluno"
        subtitle="Notas e frequência das turmas em que você está matriculado"
      />

      <main className="container mx-auto px-4 py-8">
        {classes.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>Nenhuma turma vinculada</CardTitle>
              <CardDescription>
                Você ainda não está matriculado em nenhuma turma. Fale com a secretaria.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {classes.map((cls) => (
              <Card
                key={cls.id}
                role="button"
                tabIndex={0}
                aria-label={`Ver notas e frequência da turma ${cls.name}`}
                className="group h-full cursor-pointer transition-shadow hover:shadow-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => navigate(`/aluno/turmas/${cls.id}`)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    navigate(`/aluno/turmas/${cls.id}`);
                  }
                }}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="text-lg">{cls.name}</CardTitle>
                      <CardDescription>
                        {cls.course ? `${cls.course} · ` : ""}
                        {cls.year} · {cls.semester}º semestre
                      </CardDescription>
                    </div>
                    <div className="shrink-0 rounded-lg bg-primary/10 p-2 text-primary transition-colors group-hover:bg-primary/20">
                      <BookOpen className="h-5 w-5" />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex items-center justify-between gap-2 pt-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={cls.status === "active" ? "default" : "secondary"}>
                      {cls.status === "active" ? "Ativa" : "Inativa"}
                    </Badge>
                    {cls.city && (
                      <span className="text-xs text-muted-foreground">{cls.city}</span>
                    )}
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                    Ver notas e frequência
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default AlunoDashboard;
