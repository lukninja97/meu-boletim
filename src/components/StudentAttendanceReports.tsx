import { useCallback, useEffect, useMemo, useState } from "react";
import { FileSignature } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import AttendanceReportDialog from "@/components/AttendanceReportDialog";
import {
  formatDateTime,
  formatPercent,
  reportStatusLabel,
  reportStatusTone,
  reportTypeLabel,
  signatureByRole,
  type AttendanceReport,
} from "@/lib/attendance-reports";

interface StudentAttendanceReportsProps {
  classId: string;
  semester: number;
  studentId: string;
}

const StudentAttendanceReports = ({
  classId,
  semester,
  studentId,
}: StudentAttendanceReportsProps) => {
  const [reports, setReports] = useState<AttendanceReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewReportId, setViewReportId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!classId || !studentId) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await supabase
        .from("attendance_reports")
        .select("*, report_signatures(*)")
        .eq("class_id", classId)
        .eq("semester_number", semester)
        .eq("student_id", studentId)
        .order("created_at", { ascending: false });
      if (queryError) throw queryError;
      const parsed = ((data ?? []) as unknown as AttendanceReport[]).map((report) => ({
        ...report,
        absence_pct: Number(report.absence_pct),
        report_signatures: report.report_signatures ?? [],
      }));
      setReports(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [classId, semester, studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const viewReport = useMemo(
    () => reports.find((report) => report.id === viewReportId) ?? null,
    [reports, viewReportId]
  );

  const signAsAluno = useMemo(() => {
    if (!viewReport) return null;
    if (viewReport.student_id !== studentId) return null;
    if (viewReport.status === "cancelado" || viewReport.status === "assinado") return null;
    if (signatureByRole(viewReport, "aluno")) return null;
    return "aluno" as const;
  }, [viewReport, studentId]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSignature className="h-5 w-5 text-primary" /> Relatórios
        </CardTitle>
        <CardDescription>
          Relatórios de frequência emitidos para você. Assine digitalmente com o seu login os que
          estiverem pendentes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <span>Erro ao carregar relatórios: {error}</span>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        ) : loading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Carregando...</p>
        ) : reports.length === 0 ? (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            Nenhum relatório emitido para você neste semestre.
          </p>
        ) : (
          <div className="space-y-2">
            {reports.map((report) => {
              const alunoSig = signatureByRole(report, "aluno");
              const docenteSig = signatureByRole(report, "docente");
              const pendingSignature =
                report.status !== "cancelado" &&
                report.status !== "assinado" &&
                !alunoSig;
              return (
                <div
                  key={report.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">
                        {reportTypeLabel(report.report_type)}
                      </span>
                      <Badge variant="outline" className={reportStatusTone(report.status)}>
                        {reportStatusLabel(report.status)}
                      </Badge>
                      {pendingSignature && (
                        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                          Aguardando sua assinatura
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {report.snapshot.subjects.map((subject) => subject.code).join(", ")} ·{" "}
                      {formatPercent(report.absence_pct)} de faltas ·{" "}
                      {formatDateTime(report.issued_at)}
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      Docente: {docenteSig ? "assinado" : "pendente"} · Aluno:{" "}
                      {alunoSig ? "assinado" : "pendente"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={pendingSignature ? "default" : "outline"}
                    onClick={() => setViewReportId(report.id)}
                  >
                    {pendingSignature ? "Ver e assinar" : "Ver relatório"}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      {viewReport && (
        <AttendanceReportDialog
          report={viewReport}
          open={Boolean(viewReportId)}
          onOpenChange={(open) => {
            if (!open) setViewReportId(null);
          }}
          signAs={signAsAluno}
          onChanged={load}
        />
      )}
    </Card>
  );
};

export default StudentAttendanceReports;
