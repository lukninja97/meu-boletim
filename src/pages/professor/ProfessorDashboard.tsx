import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { User } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import WeeklySchedule, { type WeeklyScheduleBlock } from "@/components/WeeklySchedule";
import { BookOpen, Users, ClipboardList, LogOut, UserPlus, Clock } from "lucide-react";
import { toast } from "@/hooks/use-toast";

const ProfessorDashboard = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [weekBlocks, setWeekBlocks] = useState<WeeklyScheduleBlock[]>([]);
  const [weekLoading, setWeekLoading] = useState(true);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (!session) {
        navigate("/auth");
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (!session) {
        navigate("/auth");
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  useEffect(() => {
    if (!user) return;

    const loadWeek = async () => {
      setWeekLoading(true);

      // 1) turmas/matérias em que eu leciono
      const { data: myLinks, error: linksError } = await supabase
        .from("class_subjects")
        .select("class_id, subject_id")
        .eq("teacher_id", user.id);

      if (linksError) {
        toast({ title: "Erro ao carregar sua semana", description: linksError.message, variant: "destructive" });
        setWeekLoading(false);
        return;
      }

      const classIds = Array.from(new Set((myLinks ?? []).map((l) => l.class_id)));
      if (!classIds.length) {
        setWeekBlocks([]);
        setWeekLoading(false);
        return;
      }

      // 2) horário de todas as turmas em que leciono (inclusive aulas de colegas)
      const [{ data: schedules, error: scheduleError }, { data: classes, error: classesError }] = await Promise.all([
        supabase
          .from("class_schedules")
          .select("class_id, subject_id, semester_number, day_of_week, lessons_count, order_index")
          .in("class_id", classIds)
          .gt("lessons_count", 0)
          .order("day_of_week")
          .order("order_index"),
        supabase.from("classes").select("id, name, semester").in("id", classIds),
      ]);

      const firstError = scheduleError || classesError;
      if (firstError) {
        toast({ title: "Erro ao carregar sua semana", description: firstError.message, variant: "destructive" });
        setWeekLoading(false);
        return;
      }

      // 3) nomes das matérias e turmas
      const classById = new Map((classes ?? []).map((c) => [c.id, c]));
      // Só o horário do semestre ativo de cada turma entra na semana.
      const activeSchedules = (schedules ?? []).filter(
        (block) => block.semester_number == null || block.semester_number === classById.get(block.class_id)?.semester
      );
      const subjectIds = Array.from(new Set(activeSchedules.map((s) => s.subject_id)));
      const { data: subjects, error: subjectsError } = subjectIds.length
        ? await supabase.from("subjects").select("id, code, name").in("id", subjectIds)
        : { data: [], error: null };

      if (subjectsError) {
        toast({ title: "Erro ao carregar sua semana", description: subjectsError.message, variant: "destructive" });
        setWeekLoading(false);
        return;
      }

      const subjectById = new Map((subjects ?? []).map((s) => [s.id, s]));
      const mine = new Set((myLinks ?? []).map((l) => `${l.class_id}|${l.subject_id}`));

      setWeekBlocks(
        activeSchedules.map((block) => {
          const subject = subjectById.get(block.subject_id);
          return {
            dayOfWeek: block.day_of_week,
            orderIndex: block.order_index,
            lessonsCount: block.lessons_count,
            subjectCode: subject?.code ?? "?",
            subjectName: subject?.name ?? "Matéria",
            className: classById.get(block.class_id)?.name ?? "Turma",
            classId: block.class_id,
            highlight: mine.has(`${block.class_id}|${block.subject_id}`),
          };
        })
      );
      setWeekLoading(false);
    };

    loadWeek();
  }, [user]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    toast({
      title: "Logout realizado com sucesso",
      description: "Até logo!",
    });
    navigate("/auth");
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex justify-between items-center">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Área do Professor</h1>
            <p className="text-sm text-muted-foreground">{user?.email}</p>
          </div>
          <Button variant="outline" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Sair
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <section className="mb-8 space-y-3">
          <div>
            <h2 className="text-xl font-bold text-foreground">Minha semana</h2>
            <p className="text-sm text-muted-foreground">
              Aulas das turmas em que você leciona. As suas aparecem destacadas; clique em um bloco
              para abrir a turma.
            </p>
          </div>
          {weekLoading ? (
            <p className="text-sm text-muted-foreground">Carregando sua semana...</p>
          ) : (
            <WeeklySchedule
              blocks={weekBlocks}
              groupByClass
              highlightToday
              emptyMessage="Nenhuma aula encontrada nas turmas em que você leciona."
              onBlockClick={(block) => {
                if (block.classId) navigate(`/professor/turmas/${block.classId}`);
              }}
            />
          )}
        </section>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <Card className="hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate("/professor/alunos")}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-primary" />
                Alunos
              </CardTitle>
              <CardDescription>Gerenciar alunos</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Cadastre e gerencie alunos</p>
            </CardContent>
          </Card>


          <Card className="hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate("/professor/turmas")}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                Turmas
              </CardTitle>
              <CardDescription>Turmas, notas e frequência</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Abra a turma para ver detalhes, lançar notas e acompanhar a frequência
              </p>
            </CardContent>
          </Card>


          <Card className="hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate("/professor/presenca")}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-5 w-5 text-primary" />
                Presença
              </CardTitle>
              <CardDescription>Registrar frequência</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Controle a presença dos alunos</p>
            </CardContent>
          </Card>

          <Card className="hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate("/professor/horarios")}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-secondary" />
                Horário
              </CardTitle>
              <CardDescription>Aulas por dia</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Defina quantas aulas de cada matéria por dia</p>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
};

export default ProfessorDashboard;
