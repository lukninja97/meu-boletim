import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BookOpen, GraduationCap, RotateCcw, Settings2, TrendingUp, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import WeeklySchedule, { type WeeklyScheduleBlock } from "@/components/WeeklySchedule";
import GradesMatrix from "@/components/GradesMatrix";
import CriteriaAssessment from "@/components/CriteriaAssessment";
import AttendanceCall from "@/components/AttendanceCall";
import AttendanceOverview from "@/components/AttendanceOverview";
import AttendanceReports from "@/components/AttendanceReports";
import { reopenSemester } from "@/lib/semester";
import { toast } from "@/hooks/use-toast";
import { useClassDetails, type SubjectProgress } from "@/hooks/use-class-details";
import { useRoles } from "@/hooks/use-roles";

const progressPercent = (taught: number, required: number | null) =>
  required && required > 0 ? Math.round((taught / required) * 100) : null;

const statusBadge = (subject: SubjectProgress) => {
  const pct = progressPercent(subject.taughtLessons, subject.requiredLessons);
  if (subject.taughtLessons === 0) return <Badge variant="outline">Sem chamada</Badge>;
  if (pct !== null && pct >= 100) {
    return <Badge variant="secondary" className="bg-green-100 text-green-800">Concluída</Badge>;
  }
  return <Badge variant="secondary">Em andamento</Badge>;
};

const semesterBadge = (status: string | undefined, allDone: boolean) => {
  if (allDone) {
    return <Badge variant="secondary" className="bg-green-100 text-green-800">Turma concluída</Badge>;
  }
  if (status === "concluido") {
    return <Badge variant="secondary" className="bg-green-100 text-green-800">Semestre concluído</Badge>;
  }
  if (status === "ativo") {
    return <Badge variant="secondary" className="bg-blue-100 text-blue-800">Em andamento</Badge>;
  }
  return <Badge variant="outline">Pendente</Badge>;
};

const TurmaDetalhes = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [viewSemester, setViewSemester] = useState<number | null>(null);
  const [reopening, setReopening] = useState(false);
  const { data, loading, error, reload } = useClassDetails(id, viewSemester ?? undefined);
  const { isProfessor, isCoordenador } = useRoles();

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background">
        <div className="container mx-auto max-w-3xl px-4 py-10">
          <Button variant="ghost" onClick={() => navigate("/professor/turmas")} className="mb-4">
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar para turmas
          </Button>
          <Card>
            <CardHeader>
              <CardTitle>Não foi possível abrir a turma</CardTitle>
              <CardDescription>{error ?? "Turma não encontrada."}</CardDescription>
            </CardHeader>
          </Card>
        </div>
      </div>
    );
  }

  const { classInfo, course, semesters, subjects, schedule, students, meId, totals } = data;
  const activeSemester = classInfo.semester;
  const shownSemester = viewSemester ?? activeSemester;
  const isActiveSemester = shownSemester === activeSemester;
  const shownSemesterStatus = semesters.find((s) => s.semesterNumber === shownSemester)?.status;
  const allDone = semesters.length > 0 && semesters.every((s) => s.status === "concluido");
  const totalSemesters = course?.totalSemesters ?? semesters.length;
  const courseLabel = course ? `${course.code} — ${course.name}` : classInfo.course ?? "Sem curso";
  const progressPct = totals.progressPct;
  // Nesta fase a restrição é de UI: o professor edita apenas as próprias
  // matérias e o coordenador apenas consulta. Semestre concluído é somente leitura.
  const editableSubjectIds = new Set(
    isProfessor && isActiveSemester
      ? subjects.filter((s) => s.teacherId === meId).map((s) => s.classSubjectId)
      : []
  );
  const missingTeachers = subjects.filter((s) => !s.teacherId).length;
  const needsSetup = isActiveSemester && (missingTeachers > 0 || schedule.length === 0);
  const scheduleBlocks: WeeklyScheduleBlock[] = schedule.map((block) => ({
    dayOfWeek: block.dayOfWeek,
    orderIndex: block.orderIndex,
    lessonsCount: block.lessonsCount,
    subjectCode: block.subjectCode,
    subjectName: block.subjectName,
    teacherName: block.teacherName,
  }));

  const summaryCards = [
    {
      title: "Progresso geral",
      value: `${progressPct}%`,
      subtitle: `${totals.taught} de ${totals.required} aulas`,
      icon: TrendingUp,
      progress: progressPct,
    },
    {
      title: "Aulas dadas",
      value: String(totals.taught),
      subtitle: "registradas na chamada",
      icon: BookOpen,
      progress: null,
    },
    {
      title: "Alunos ativos",
      value: String(students.length),
      subtitle: "matriculados na turma",
      icon: Users,
      progress: null,
    },
    {
      title: "Matérias",
      value: String(subjects.length),
      subtitle: "neste semestre",
      icon: GraduationCap,
      progress: null,
    },
  ];

  const confirmReopen = async () => {
    setReopening(true);
    try {
      const result = await reopenSemester(classInfo.id, shownSemester);
      toast({
        title: `${result.semester}º semestre reaberto`,
        description: "A turma voltou para este semestre. Ajuste o horário e as matérias se necessário.",
      });
      setViewSemester(null);
    } catch (e) {
      toast({
        title: "Erro ao reabrir semestre",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      });
    }
    setReopening(false);
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <Button variant="ghost" onClick={() => navigate("/professor/turmas")} className="mb-2">
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar para turmas
          </Button>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-foreground">{classInfo.name}</h1>
              <p className="text-sm text-muted-foreground">
                {courseLabel}
                {classInfo.city ? ` · ${classInfo.city}` : ""} · {classInfo.year} ·{" "}
                {classInfo.semester}º de {totalSemesters || "?"} semestre{totalSemesters === 1 ? "" : "s"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={String(shownSemester)} onValueChange={(value) => setViewSemester(Number(value))}>
                <SelectTrigger className="w-[220px]">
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
              {semesterBadge(shownSemesterStatus, allDone)}
            </div>
          </div>
        </div>
      </header>

      <main className="container mx-auto space-y-6 px-4 py-8">
        {!isActiveSemester && (
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>Semestre {shownSemester} concluído</CardTitle>
                <CardDescription>
                  Notas, aulas dadas e frequência deste semestre estão arquivadas e aparecem somente para leitura.
                </CardDescription>
              </div>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline">
                    <RotateCcw className="mr-2 h-4 w-4" />Reabrir semestre
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Reabrir o {shownSemester}º semestre?</AlertDialogTitle>
                    <AlertDialogDescription>
                      A turma volta para o {shownSemester}º semestre, que fica ativo de novo. Os vínculos
                      vazios do semestre seguinte serão removidos. Só é possível reabrir se o semestre
                      seguinte não tiver notas nem chamadas lançadas.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction onClick={confirmReopen} disabled={reopening}>
                      {reopening ? "Reabrindo..." : "Reabrir"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </CardHeader>
          </Card>
        )}

        {needsSetup && (
          <Card className="border-primary/40 bg-primary/5">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>Complete a configuração do {activeSemester}º semestre</CardTitle>
                <CardDescription>
                  {missingTeachers > 0 && `${missingTeachers} matéria${missingTeachers === 1 ? "" : "s"} sem professor. `}
                  {schedule.length === 0 && "O horário deste semestre ainda não foi montado. "}
                  Defina os professores e o horário para liberar a chamada.
                </CardDescription>
              </div>
              <Button onClick={() => navigate(`/professor/turmas/${classInfo.id}/semestre`)}>
                <Settings2 className="mr-2 h-4 w-4" /> Definir professores e horário
              </Button>
            </CardHeader>
          </Card>
        )}

        <Tabs defaultValue="resumo" className="space-y-6">
          <TabsList>
            <TabsTrigger value="resumo">Resumo</TabsTrigger>
            <TabsTrigger value="notas">Alunos e notas ({students.length})</TabsTrigger>
            <TabsTrigger value="criterios">Critérios</TabsTrigger>
            <TabsTrigger value="presenca">Presença</TabsTrigger>
            <TabsTrigger value="relatorios">Relatórios</TabsTrigger>
          </TabsList>

          <TabsContent value="resumo" className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {summaryCards.map(({ title, value, subtitle, icon: Icon, progress }) => (
            <Card key={title}>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-2">
                  <Icon className="h-4 w-4 text-primary" /> {title}
                </CardDescription>
                <CardTitle className="text-2xl">{value}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {progress !== null && <Progress value={Math.min(100, progress)} className="h-2" />}
                <p className="text-xs text-muted-foreground">{subtitle}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Matérias, professores e progresso</CardTitle>
            <CardDescription>
              As aulas dadas vêm das chamadas salvas em Presença. Sem chamada, o progresso fica em 0%.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {subjects.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-10 text-center">
                <BookOpen className="h-6 w-6 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  Nenhuma matéria vinculada a esta turma neste semestre.
                </p>
                <Button variant="outline" size="sm" onClick={() => navigate("/professor/turmas")}>
                  Vincular matérias
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Matéria</TableHead>
                      <TableHead>Professor</TableHead>
                      <TableHead className="text-right">Dadas</TableHead>
                      <TableHead className="text-right">Carga</TableHead>
                      <TableHead className="w-[220px]">Progresso</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subjects.map((subject) => {
                      const pct = progressPercent(subject.taughtLessons, subject.requiredLessons);
                      return (
                        <TableRow key={subject.classSubjectId}>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Badge variant="secondary">{subject.code}</Badge>
                              <span className="font-medium">{subject.name}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <span className={subject.teacherName ? "" : "text-muted-foreground"}>
                                {subject.teacherName ?? "Sem professor"}
                              </span>
                              {subject.teacherId && subject.teacherId === meId && (
                                <Badge variant="outline">Você</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-medium">{subject.taughtLessons}</TableCell>
                          <TableCell className="text-right text-muted-foreground">
                            {subject.requiredLessons ?? "—"}
                          </TableCell>
                          <TableCell>
                            {pct === null ? (
                              <span className="text-sm text-muted-foreground">—</span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <Progress value={Math.min(100, pct)} className="h-2 w-24" />
                                <span className="w-10 text-sm font-medium">{pct}%</span>
                              </div>
                            )}
                          </TableCell>
                          <TableCell>{statusBadge(subject)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Horário da turma</CardTitle>
              <CardDescription>
                Blocos de aula por dia. O modelo guarda a ordem dentro do dia, não o horário de relógio.
              </CardDescription>
            </div>
            {isActiveSemester && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/professor/turmas/${classInfo.id}/semestre`)}
              >
                <Settings2 className="mr-2 h-4 w-4" /> Configurar semestre
              </Button>
            )}
          </CardHeader>
          <CardContent>
            <WeeklySchedule
              blocks={scheduleBlocks}
              showTeacher
              emptyMessage="Nenhum horário cadastrado para esta turma."
            />
          </CardContent>
        </Card>
          </TabsContent>

          <TabsContent value="notas">
            <Card>
              <CardHeader>
                <CardTitle>Alunos e notas</CardTitle>
                <CardDescription>
                  Uma nota por matéria, sem tipo de avaliação. A falta é por aluno e matéria.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <GradesMatrix
                  subjects={subjects}
                  students={students}
                  editableSubjectIds={editableSubjectIds}
                  onSaved={reload}
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="criterios">
            <Card>
              <CardHeader>
                <CardTitle>Critérios</CardTitle>
                <CardDescription>
                  Avalie cada critério por aluno. A capacidade é atingida quando todos os
                  critérios críticos e o mínimo de desejáveis forem cumpridos; a nota da matéria
                  é a porcentagem de capacidades atingidas.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <CriteriaAssessment
                  subjects={subjects}
                  editableSubjectIds={editableSubjectIds}
                  onGradesChanged={reload}
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="presenca">
            <Tabs defaultValue="geral" className="space-y-4">
              <TabsList>
                <TabsTrigger value="geral">Geral</TabsTrigger>
                <TabsTrigger value="diario">Diário</TabsTrigger>
              </TabsList>
              <TabsContent value="geral">
                <AttendanceOverview
                  classId={classInfo.id}
                  semester={shownSemester}
                  schedule={schedule}
                  students={students}
                />
              </TabsContent>
              <TabsContent value="diario" className="space-y-6">
                {isActiveSemester ? (
                  <AttendanceCall classId={classInfo.id} onSaved={reload} />
                ) : (
                  <Card>
                    <CardHeader>
                      <CardTitle>Presença do {shownSemester}º semestre</CardTitle>
                      <CardDescription>
                        A chamada deste semestre está arquivada. Reabra o semestre para lançar ou corrigir presenças.
                      </CardDescription>
                    </CardHeader>
                  </Card>
                )}
              </TabsContent>
            </Tabs>
          </TabsContent>

          <TabsContent value="relatorios">
            <AttendanceReports
              classId={classInfo.id}
              className={classInfo.name}
              course={course?.name ?? classInfo.course}
              city={classInfo.city}
              year={classInfo.year}
              semester={shownSemester}
              subjects={subjects}
              meId={meId}
              isProfessor={isProfessor}
              isCoordenador={isCoordenador}
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
};

export default TurmaDetalhes;
