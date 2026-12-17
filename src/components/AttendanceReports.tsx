import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ClipboardList, FileWarning, History, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import type { SubjectProgress } from "@/hooks/use-class-details";
import AttendanceReportDialog from "@/components/AttendanceReportDialog";
import AttendanceReportForm, {
  type ReportSubjectSeed,
} from "@/components/AttendanceReportForm";
import {
  BAND_INFO,
  bandFromMissed,
  formatDateTime,
  formatPercent,
  reportStatusLabel,
  reportStatusTone,
  reportTypeLabel,
  signatureByRole,
  worseBand,
  type AttendanceBand,
  type AttendanceReport,
  type AttendanceReportData,
  type ReportRole,
  type ReportType,
} from "@/lib/attendance-reports";

interface AttendanceReportsProps {
  classId: string;
  className: string;
  course: string | null;
  city: string | null;
  year: number;
  semester: number;
  subjects: SubjectProgress[];
  meId: string | null;
  isCoordenador: boolean;
}

interface StudentSubjectCell {
  classSubjectId: string;
  code: string;
  name: string;
  referenceLessons: number;
  missedLessons: number;
  absencePct: number;
  band: AttendanceBand;
  teacherId: string | null;
  teacherName: string | null;
}

interface StudentAttendanceSummary {
  id: string;
  name: string;
  rollNumber: number | null;
  cells: StudentSubjectCell[];
  worstBand: AttendanceBand;
}

interface ReportFormState {
  reportType: ReportType;
  studentId: string;
  studentName: string;
  subjects: ReportSubjectSeed[];
}

const AttendanceReports = ({
  classId,
  className,
  course,
  city,
  year,
  semester,
  subjects,
  meId,
  isCoordenador,
}: AttendanceReportsProps) => {
  const [rows, setRows] = useState<AttendanceReportData[]>([]);
  const [reports, setReports] = useState<AttendanceReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState("todos");
  const [subjectFilter, setSubjectFilter] = useState("todas");
  const [search, setSearch] = useState("");

  const [studentDialogId, setStudentDialogId] = useState<string | null>(null);
  const [formState, setFormState] = useState<ReportFormState | null>(null);
  const [viewReportId, setViewReportId] = useState<string | null>(null);
  const [batchEmitting, setBatchEmitting] = useState(false);

  const load = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    setError(null);
    try {
      const [aggRes, reportsRes] = await Promise.all([
        supabase.rpc("class_attendance_report", {
          p_class_id: classId,
          p_semester_number: semester,
        }),
        supabase
          .from("attendance_reports")
          .select("*, report_signatures(*)")
          .eq("class_id", classId)
          .eq("semester_number", semester)
          .order("created_at", { ascending: false }),
      ]);
      if (aggRes.error) throw aggRes.error;
      if (reportsRes.error) throw reportsRes.error;

      setRows((aggRes.data ?? []) as AttendanceReportData[]);
      const parsedReports = ((reportsRes.data ?? []) as unknown as AttendanceReport[]).map(
        (report) => ({
          ...report,
          absence_pct: Number(report.absence_pct),
          report_signatures: report.report_signatures ?? [],
        })
      );
      setReports(parsedReports);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [classId, semester]);

  useEffect(() => {
    void load();
  }, [load]);

  const subjectMeta = useMemo(
    () => new Map(subjects.map((subject) => [subject.classSubjectId, subject])),
    [subjects]
  );

  const summaries = useMemo<StudentAttendanceSummary[]>(() => {
    const byStudent = new Map<string, StudentAttendanceSummary>();
    rows.forEach((row) => {
      const meta = subjectMeta.get(row.class_subject_id);
      const reference = Number(row.reference_lessons) || 0;
      const missed = Number(row.missed_lessons) || 0;
      const band = bandFromMissed(missed, reference);
      const absencePct = Number(row.absence_pct) || 0;
      const cell: StudentSubjectCell = {
        classSubjectId: row.class_subject_id,
        code: meta?.code ?? row.subject_code,
        name: meta?.name ?? row.subject_name,
        referenceLessons: reference,
        missedLessons: missed,
        absencePct,
        band,
        teacherId: meta?.teacherId ?? null,
        teacherName: meta?.teacherName ?? null,
      };
      const current =
        byStudent.get(row.student_id) ??
        ({
          id: row.student_id,
          name: row.student_name,
          rollNumber: row.roll_number,
          cells: [],
          worstBand: "regular",
        } satisfies StudentAttendanceSummary);
      current.cells.push(cell);
      current.worstBand = worseBand(current.worstBand, band);
      byStudent.set(row.student_id, current);
    });

    return Array.from(byStudent.values())
      .map((student) => ({
        ...student,
        cells: student.cells.sort((a, b) => a.code.localeCompare(b.code, "pt-BR")),
      }))
      .sort((a, b) => {
        const ra = a.rollNumber ?? Number.MAX_SAFE_INTEGER;
        const rb = b.rollNumber ?? Number.MAX_SAFE_INTEGER;
        return ra - rb || a.name.localeCompare(b.name, "pt-BR");
      });
  }, [rows, subjectMeta]);

  const filteredSummaries = useMemo(() => {
    const term = search.trim().toLowerCase();
    return summaries.filter((student) => {
      if (term && !student.name.toLowerCase().includes(term)) return false;
      if (statusFilter === "regular" && student.worstBand !== "regular") return false;
      if (statusFilter === "atencao" && student.worstBand !== "atencao") return false;
      if (statusFilter === "alerta" && BAND_INFO[student.worstBand].rank < BAND_INFO.alerta_10.rank) {
        return false;
      }
      if (subjectFilter !== "todas") {
        const cell = student.cells.find((item) => item.classSubjectId === subjectFilter);
        if (!cell || cell.band === "regular") return false;
      }
      return true;
    });
  }, [summaries, search, statusFilter, subjectFilter]);

  const summaryCounts = useMemo(() => {
    return summaries.reduce(
      (acc, student) => {
        if (student.worstBand === "atencao") acc.atencao += 1;
        if (BAND_INFO[student.worstBand].rank >= BAND_INFO.alerta_10.rank) acc.alerta += 1;
        if (student.worstBand === "alerta_25") acc.limite += 1;
        return acc;
      },
      { atencao: 0, alerta: 0, limite: 0 }
    );
  }, [summaries]);

  const selectedStudent = useMemo(
    () => summaries.find((student) => student.id === studentDialogId) ?? null,
    [summaries, studentDialogId]
  );

  const reportsByStudent = useMemo(() => {
    const map = new Map<string, AttendanceReport[]>();
    reports.forEach((report) => {
      const list = map.get(report.student_id) ?? [];
      list.push(report);
      map.set(report.student_id, list);
    });
    return map;
  }, [reports]);

  /** Último Controle de Frequência ativo (não cancelado) por UC. */
  const activeControleBySubject = useMemo(() => {
    const map = new Map<string, AttendanceReport>();
    reports.forEach((report) => {
      if (report.report_type !== "controle_frequencia") return;
      if (report.status === "cancelado") return;
      const subjectId = report.class_subject_ids[0];
      if (!subjectId) return;
      const current = map.get(subjectId);
      if (!current || new Date(report.created_at) >= new Date(current.created_at)) {
        map.set(subjectId, report);
      }
    });
    return map;
  }, [reports]);

  const canManageCell = useCallback(
    (cell: StudentSubjectCell) => isCoordenador || (meId !== null && cell.teacherId === meId),
    [isCoordenador, meId]
  );

  const toSeed = (cell: StudentSubjectCell): ReportSubjectSeed => ({
    classSubjectId: cell.classSubjectId,
    code: cell.code,
    name: cell.name,
    referenceLessons: cell.referenceLessons,
    missedLessons: cell.missedLessons,
    absencePct: cell.absencePct,
    teacherName: cell.teacherName,
  });

  const openReportForm = (reportType: ReportType, student: StudentAttendanceSummary, cells: StudentSubjectCell[]) => {
    if (!cells.length) {
      toast({
        title: "Nenhuma UC em alerta",
        description: "O relatório só pode ser emitido a partir de 10% de faltas.",
        variant: "destructive",
      });
      return;
    }
    setFormState({
      reportType,
      studentId: student.id,
      studentName: student.name,
      subjects: cells.map(toSeed),
    });
  };

  const viewReport = useMemo(
    () => reports.find((report) => report.id === viewReportId) ?? null,
    [reports, viewReportId]
  );

  const signAsDocente = useMemo<ReportRole | null>(() => {
    if (!viewReport) return null;
    if (viewReport.status === "cancelado" || viewReport.status === "assinado") return null;
    if (signatureByRole(viewReport, "docente")) return null;
    const allowed =
      isCoordenador ||
      viewReport.class_subject_ids.some((id) => subjectMeta.get(id)?.teacherId === meId);
    return allowed ? "docente" : null;
  }, [viewReport, isCoordenador, subjectMeta, meId]);

  const canCancelReport =
    Boolean(viewReport) &&
    (isCoordenador || (Boolean(meId) && viewReport?.issued_by === meId));

  const handleIssued = async (reportId: string) => {
    await load();
    if (reportId) setViewReportId(reportId);
  };

  const handleBatchControle = async () => {
    if (!selectedStudent) return;
    const pending = selectedStudent.cells.filter(
      (cell) =>
        BAND_INFO[cell.band].requiresReport &&
        canManageCell(cell) &&
        !activeControleBySubject.has(cell.classSubjectId)
    );
    if (!pending.length) return;

    setBatchEmitting(true);
    let issued = 0;
    const failures: string[] = [];
    for (const cell of pending) {
      const { error } = await supabase.rpc("create_attendance_report", {
        p_class_id: classId,
        p_student_id: selectedStudent.id,
        p_semester_number: semester,
        p_report_type: "controle_frequencia",
        p_class_subject_ids: [cell.classSubjectId],
        p_content: {},
      });
      if (error) failures.push(`${cell.code}: ${error.message}`);
      else issued += 1;
    }
    await load();
    setBatchEmitting(false);
    toast({
      title:
        issued > 0
          ? `${issued} Controle${issued === 1 ? "" : "s"} de Frequência emitido${issued === 1 ? "" : "s"}`
          : "Nenhum relatório emitido",
      description: failures.length
        ? `Falhas: ${failures.join(" · ")}`
        : `Um relatório por UC em alerta para ${selectedStudent.name}.`,
      variant: failures.length ? "destructive" : "default",
    });
  };

  const cardTone = "h-4 w-4 text-primary";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <Users className={cardTone} /> Alunos
            </CardDescription>
            <CardTitle className="text-2xl">{summaries.length}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            matrículas ativas nesta turma
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-yellow-600" /> Atenção (5% a 10%)
            </CardDescription>
            <CardTitle className="text-2xl">{summaryCounts.atencao}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            alunos com pelo menos uma UC nessa faixa
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <FileWarning className="h-4 w-4 text-orange-600" /> Alerta (10% ou mais)
            </CardDescription>
            <CardTitle className="text-2xl">{summaryCounts.alerta}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            alunos que exigem relatório
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-2">
              <FileWarning className="h-4 w-4 text-red-600" /> Limite excedido (25%)
            </CardDescription>
            <CardTitle className="text-2xl">{summaryCounts.limite}</CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            alunos com 25% ou mais de faltas
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Frequência por aluno e UC</CardTitle>
          <CardDescription>
            Percentual calculado sobre a carga total da UC no semestre. A partir de 10% de faltas o
            aluno entra em alerta e pode ser emitido o Controle de Frequência ou o Acompanhamento
            Pedagógico. O limite de faltas é 25%.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="w-full sm:w-64">
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar aluno..."
                aria-label="Buscar aluno"
              />
            </div>
            <div className="w-full sm:w-52">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger aria-label="Filtrar por situação">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todas as situações</SelectItem>
                  <SelectItem value="regular">Regulares</SelectItem>
                  <SelectItem value="atencao">Atenção</SelectItem>
                  <SelectItem value="alerta">Alerta de relatório</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-full sm:w-64">
              <Select value={subjectFilter} onValueChange={setSubjectFilter}>
                <SelectTrigger aria-label="Filtrar por UC">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as UCs</SelectItem>
                  {subjects.map((subject) => (
                    <SelectItem key={subject.classSubjectId} value={subject.classSubjectId}>
                      {subject.code} — {subject.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {error && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <span>Erro ao carregar relatórios: {error}</span>
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Tentar novamente
              </Button>
            </div>
          )}

          {loading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Carregando...</p>
          ) : subjects.length === 0 ? (
            <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              Nenhuma matéria vinculada a esta turma neste semestre.
            </p>
          ) : summaries.length === 0 ? (
            <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              Nenhum aluno ativo encontrado nesta turma.
            </p>
          ) : filteredSummaries.length === 0 ? (
            <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              Nenhum aluno encontrado com os filtros escolhidos.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table className="min-w-[900px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 z-10 bg-background">Aluno</TableHead>
                    {subjects.map((subject) => (
                      <TableHead key={subject.classSubjectId} className="text-center">
                        <span className="block font-semibold">{subject.code}</span>
                        <span className="block max-w-[140px] truncate text-[10px] font-normal text-muted-foreground">
                          {subject.name}
                        </span>
                      </TableHead>
                    ))}
                    <TableHead>Situação</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSummaries.map((student) => {
                    const studentReports = reportsByStudent.get(student.id) ?? [];
                    const worst = BAND_INFO[student.worstBand];
                    return (
                      <TableRow key={student.id}>
                        <TableCell className="sticky left-0 z-10 bg-background">
                          <div className="font-medium">{student.name}</div>
                          {student.rollNumber != null && (
                            <div className="text-xs text-muted-foreground">
                              Nº {student.rollNumber}
                            </div>
                          )}
                        </TableCell>
                        {subjects.map((subject) => {
                          const cell = student.cells.find(
                            (item) => item.classSubjectId === subject.classSubjectId
                          );
                          if (!cell) {
                            return (
                              <TableCell key={subject.classSubjectId} className="text-center text-muted-foreground">
                                —
                              </TableCell>
                            );
                          }
                          const info = BAND_INFO[cell.band];
                          return (
                            <TableCell key={subject.classSubjectId} className="text-center">
                              <span
                                title={`${cell.missedLessons} falta(s) em ${cell.referenceLessons} aulas`}
                                className={`inline-flex min-w-[64px] justify-center rounded-md border px-2 py-0.5 text-xs font-semibold ${info.tone}`}
                              >
                                {formatPercent(cell.absencePct)}
                              </span>
                              <div className="mt-1 text-[10px] text-muted-foreground">
                                {cell.missedLessons}/{cell.referenceLessons} aulas
                              </div>
                            </TableCell>
                          );
                        })}
                        <TableCell>
                          <Badge variant="outline" className={worst.tone}>
                            {worst.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setStudentDialogId(student.id)}
                          >
                            <ClipboardList className="mr-1.5 h-4 w-4" />
                            Relatórios{studentReports.length ? ` (${studentReports.length})` : ""}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(selectedStudent)}
        onOpenChange={(open) => {
          if (!open) setStudentDialogId(null);
        }}
      >
        <DialogContent className="max-h-[90vh] w-[95vw] max-w-4xl overflow-y-auto">
          {selectedStudent && (() => {
            const alertCells = selectedStudent.cells.filter(
              (cell) => BAND_INFO[cell.band].requiresReport
            );
            const reportableAlerts = alertCells.filter(canManageCell);
            const pendingControleCells = reportableAlerts.filter(
              (cell) => !activeControleBySubject.has(cell.classSubjectId)
            );
            const studentReports = reportsByStudent.get(selectedStudent.id) ?? [];
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex flex-wrap items-center gap-2">
                    {selectedStudent.name}
                    <Badge variant="outline" className={BAND_INFO[selectedStudent.worstBand].tone}>
                      {BAND_INFO[selectedStudent.worstBand].label}
                    </Badge>
                  </DialogTitle>
                  <DialogDescription>
                    {className}
                    {selectedStudent.rollNumber != null ? ` · Nº ${selectedStudent.rollNumber}` : ""}
                    {" · "}percentuais sobre a carga total de cada UC.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                  <div className="rounded-md border bg-muted/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm">
                        <p className="font-medium">Controle de Frequência por UC</p>
                        <p className="text-xs text-muted-foreground">
                          Uma folha por aluno + UC. {reportableAlerts.length} UC(s) com 10% ou mais
                          de faltas.
                        </p>
                      </div>
                      <Button
                        size="sm"
                        disabled={!pendingControleCells.length || batchEmitting}
                        onClick={() => void handleBatchControle()}
                      >
                        {batchEmitting
                          ? "Emitindo..."
                          : pendingControleCells.length > 1
                            ? `Emitir para ${pendingControleCells.length} UCs`
                            : pendingControleCells.length === 1
                              ? "Emitir Controle"
                              : "Controles emitidos"}
                      </Button>
                    </div>
                    {reportableAlerts.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Nenhuma UC sob sua responsabilidade atingiu 10% de faltas.
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {reportableAlerts.map((cell) => {
                          const existing = activeControleBySubject.get(cell.classSubjectId);
                          return (
                            <div
                              key={cell.classSubjectId}
                              className="flex items-center gap-1.5 rounded-md border bg-background px-2 py-1"
                            >
                              <span className="text-xs font-semibold">{cell.code}</span>
                              <span className="text-[11px] text-muted-foreground">
                                {formatPercent(cell.absencePct)}
                              </span>
                              {existing ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-2 text-xs"
                                  onClick={() => setViewReportId(existing.id)}
                                >
                                  {reportStatusLabel(existing.status)}
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-2 text-xs"
                                  onClick={() =>
                                    openReportForm("controle_frequencia", selectedStudent, [cell])
                                  }
                                >
                                  Emitir
                                </Button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>UC</TableHead>
                          <TableHead className="text-center">Faltas</TableHead>
                          <TableHead className="text-center">Carga</TableHead>
                          <TableHead className="text-center">%</TableHead>
                          <TableHead>Situação</TableHead>
                          <TableHead className="text-right">Relatório</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selectedStudent.cells.map((cell) => {
                          const info = BAND_INFO[cell.band];
                          const allowed = canManageCell(cell);
                          const existingControle = activeControleBySubject.get(cell.classSubjectId);
                          return (
                            <TableRow key={cell.classSubjectId}>
                              <TableCell>
                                <div className="font-medium">{cell.code}</div>
                                <div className="text-xs text-muted-foreground">{cell.name}</div>
                              </TableCell>
                              <TableCell className="text-center">{cell.missedLessons}</TableCell>
                              <TableCell className="text-center">{cell.referenceLessons}</TableCell>
                              <TableCell className="text-center">
                                <Badge variant="outline" className={info.tone}>
                                  {formatPercent(cell.absencePct)}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                <span className="text-xs">{info.label}</span>
                              </TableCell>
                              <TableCell className="text-right">
                                {info.requiresReport ? (
                                  existingControle ? (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setViewReportId(existingControle.id)}
                                    >
                                      {reportStatusLabel(existingControle.status)}
                                    </Button>
                                  ) : allowed ? (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() =>
                                        openReportForm("controle_frequencia", selectedStudent, [cell])
                                      }
                                    >
                                      Emitir Controle
                                    </Button>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">
                                      Outra matéria
                                    </span>
                                  )
                                ) : (
                                  <span className="text-xs text-muted-foreground">Sem alerta</span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 p-3">
                    <div className="text-sm">
                      <p className="font-medium">Acompanhamento Pedagógico</p>
                      <p className="text-xs text-muted-foreground">
                        Reúne as UCs em alerta que você pode acompanhar ({reportableAlerts.length}).
                      </p>
                    </div>
                    <Button
                      size="sm"
                      disabled={reportableAlerts.length === 0}
                      onClick={() =>
                        openReportForm(
                          "acompanhamento_pedagogico",
                          selectedStudent,
                          reportableAlerts
                        )
                      }
                    >
                      Emitir Acompanhamento
                    </Button>
                  </div>

                  <div>
                    <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                      <History className="h-4 w-4" /> Relatórios do aluno
                    </h3>
                    {studentReports.length === 0 ? (
                      <p className="rounded-md border border-dashed py-4 text-center text-sm text-muted-foreground">
                        Nenhum relatório emitido para este aluno neste semestre.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {studentReports.map((report) => {
                          const alunoSig = signatureByRole(report, "aluno");
                          const docenteSig = signatureByRole(report, "docente");
                          return (
                            <div
                              key={report.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium">
                                    {reportTypeLabel(report.report_type)}
                                  </span>
                                  <Badge variant="outline" className={reportStatusTone(report.status)}>
                                    {reportStatusLabel(report.status)}
                                  </Badge>
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">
                                  {report.snapshot.subjects.map((subject) => subject.code).join(", ")} ·{" "}
                                  {formatPercent(report.absence_pct)} · {formatDateTime(report.issued_at)}
                                </div>
                                <div className="mt-1 text-[11px] text-muted-foreground">
                                  Docente: {docenteSig ? "assinado" : "pendente"} · Aluno:{" "}
                                  {alunoSig ? "assinado" : "pendente"}
                                </div>
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setViewReportId(report.id)}
                              >
                                Abrir
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {formState && (
        <AttendanceReportForm
          open={Boolean(formState)}
          onOpenChange={(open) => {
            if (!open) setFormState(null);
          }}
          reportType={formState.reportType}
          classId={classId}
          className={className}
          course={course}
          city={city}
          year={year}
          semester={semester}
          studentId={formState.studentId}
          studentName={formState.studentName}
          subjects={formState.subjects}
          onIssued={handleIssued}
        />
      )}

      {viewReport && (
        <AttendanceReportDialog
          report={viewReport}
          open={Boolean(viewReportId)}
          onOpenChange={(open) => {
            if (!open) setViewReportId(null);
          }}
          signAs={signAsDocente}
          canCancel={canCancelReport}
          onChanged={load}
        />
      )}
    </div>
  );
};

export default AttendanceReports;
