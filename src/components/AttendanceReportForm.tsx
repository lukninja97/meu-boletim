import { useEffect, useMemo, useState } from "react";
import { FileCheck2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import {
  reportTypeLabel,
  type ReportContent,
  type ReportMeasure,
  type ReportMissedDay,
  type ReportSnapshot,
  type ReportSubjectSnapshot,
  type ReportType,
} from "@/lib/attendance-reports";
import { buildReportHtml } from "@/lib/report-html";

export interface ReportSubjectSeed {
  classSubjectId: string;
  code: string;
  name: string;
  referenceLessons: number;
  missedLessons: number;
  absencePct: number;
  teacherName: string | null;
}

interface AttendanceReportFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportType: ReportType;
  classId: string;
  className: string;
  course: string | null;
  city: string | null;
  year: number;
  semester: number;
  studentId: string;
  studentName: string;
  subjects: ReportSubjectSeed[];
  onIssued: (reportId: string) => void | Promise<void>;
}

const SCHOOL_NAME = 'Escola SENAI "Duque de Caxias"';
const UNIT = "Guararapes";

const formatDay = (isoDate: string): string => {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
};

const AttendanceReportForm = ({
  open,
  onOpenChange,
  reportType,
  classId,
  className,
  course,
  city,
  year,
  semester,
  studentId,
  studentName,
  subjects,
  onIssued,
}: AttendanceReportFormProps) => {
  const [daysBySubject, setDaysBySubject] = useState<Record<string, ReportMissedDay[]>>({});
  const [loadingDays, setLoadingDays] = useState(false);
  const [relato, setRelato] = useState("");
  const [acaoPedagogica, setAcaoPedagogica] = useState("");
  const [medida, setMedida] = useState<ReportMeasure | "">("");
  const [diasSuspensao, setDiasSuspensao] = useState("");
  const [saving, setSaving] = useState(false);
  const [generatedAt, setGeneratedAt] = useState(() => new Date().toISOString());

  useEffect(() => {
    if (!open) return;
    setGeneratedAt(new Date().toISOString());
    setRelato("");
    setAcaoPedagogica("");
    setMedida("");
    setDiasSuspensao("");
    setDaysBySubject({});

    let active = true;
    setLoadingDays(true);
    (async () => {
      const { data, error } = await supabase.rpc("student_attendance_days", {
        p_class_id: classId,
        p_student_id: studentId,
        p_semester_number: semester,
      });
      if (!active) return;
      if (error) {
        toast({
          title: "Não foi possível carregar os dias de falta",
          description: error.message,
          variant: "destructive",
        });
        setLoadingDays(false);
        return;
      }
      const grouped: Record<string, ReportMissedDay[]> = {};
      (data ?? []).forEach((row) => {
        const list = grouped[row.class_subject_id] ?? [];
        list.push({
          date: formatDay(row.attendance_date),
          dateIso: row.attendance_date,
          missed: row.missed_classes,
        });
        grouped[row.class_subject_id] = list;
      });
      setDaysBySubject(grouped);
      setLoadingDays(false);
    })();

    return () => {
      active = false;
    };
  }, [open, classId, studentId, semester]);

  const content: ReportContent = useMemo(
    () => ({
      relato: relato.trim(),
      acaoPedagogica: acaoPedagogica.trim(),
      medida: medida || null,
      diasSuspensao:
        medida === "suspensao" && diasSuspensao.trim()
          ? Number(diasSuspensao)
          : null,
    }),
    [relato, acaoPedagogica, medida, diasSuspensao]
  );

  const snapshot: ReportSnapshot = useMemo(() => {
    const formCode =
      reportType === "controle_frequencia" ? "FR-901-045-V9" : "FR-901-045-V8";
    const title =
      reportType === "controle_frequencia"
        ? "Controle de Frequência do Aluno - Guararapes"
        : "Acompanhamento Pedagógico - Guararapes";
    const enriched: ReportSubjectSnapshot[] = subjects.map((subject) => ({
      ...subject,
      missedDays: daysBySubject[subject.classSubjectId] ?? [],
    }));
    return {
      schoolName: SCHOOL_NAME,
      unit: UNIT,
      formCode,
      title,
      className,
      course,
      city,
      year,
      semesterNumber: semester,
      studentName,
      studentId,
      issuedByName: null,
      generatedAt,
      subjects: enriched,
    };
  }, [
    reportType,
    subjects,
    daysBySubject,
    className,
    course,
    city,
    year,
    semester,
    studentName,
    studentId,
    generatedAt,
  ]);

  const previewHtml = useMemo(
    () =>
      buildReportHtml({
        report_type: reportType,
        snapshot,
        content,
        signatures: [],
        status: "emitido",
      }),
    [reportType, snapshot, content]
  );

  const handleEmit = async () => {
    setSaving(true);
    try {
      const { data, error } = await supabase.rpc("create_attendance_report", {
        p_class_id: classId,
        p_student_id: studentId,
        p_semester_number: semester,
        p_report_type: reportType,
        p_class_subject_ids: subjects.map((subject) => subject.classSubjectId),
        p_content: content as unknown as Record<string, never>,
      });
      if (error) throw error;
      const reportId =
        data && typeof data === "object" && "id" in data
          ? String((data as { id: unknown }).id)
          : "";
      toast({
        title: "Relatório emitido",
        description: `${reportTypeLabel(reportType)} de ${studentName}.`,
      });
      onOpenChange(false);
      await onIssued(reportId);
    } catch (error) {
      toast({
        title: "Erro ao emitir relatório",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const isControle = reportType === "controle_frequencia";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[95vw] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{reportTypeLabel(reportType)}</DialogTitle>
          <DialogDescription>
            {studentName} · {subjects.map((subject) => subject.code).join(", ")} ·{" "}
            {semester}º semestre
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="space-y-4">
            {!isControle && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="report-relato">Relato do problema identificado ou ocorrido</Label>
                  <Textarea
                    id="report-relato"
                    value={relato}
                    onChange={(event) => setRelato(event.target.value)}
                    rows={4}
                    placeholder="Descreva o que foi identificado ou ocorrido..."
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="report-acao">Ação pedagógica</Label>
                  <Textarea
                    id="report-acao"
                    value={acaoPedagogica}
                    onChange={(event) => setAcaoPedagogica(event.target.value)}
                    rows={4}
                    placeholder="Ações combinadas com o aluno..."
                  />
                </div>
                <div className="space-y-2">
                  <Label>Medida</Label>
                  <Select
                    value={medida || "nenhuma"}
                    onValueChange={(value) =>
                      setMedida(value === "nenhuma" ? "" : (value as ReportMeasure))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nenhuma">Nenhuma</SelectItem>
                      <SelectItem value="orientacao">Orientação</SelectItem>
                      <SelectItem value="advertencia">Advertência</SelectItem>
                      <SelectItem value="suspensao">Suspensão</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {medida === "suspensao" && (
                  <div className="space-y-2">
                    <Label htmlFor="report-dias">Dias de suspensão</Label>
                    <Input
                      id="report-dias"
                      type="number"
                      min={1}
                      max={30}
                      value={diasSuspensao}
                      onChange={(event) => setDiasSuspensao(event.target.value)}
                      placeholder="Ex.: 2"
                    />
                  </div>
                )}
              </>
            )}

            {isControle && (
              <div className="space-y-2">
                <Label htmlFor="report-acao">Ação pedagógica / observações</Label>
                <Textarea
                  id="report-acao"
                  value={acaoPedagogica}
                  onChange={(event) => setAcaoPedagogica(event.target.value)}
                  rows={5}
                  placeholder="Opcional. Aparece no relatório."
                />
              </div>
            )}

            <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
              O relatório será emitido com o retrato atual das faltas. Depois de emitido, o conteúdo
              fica congelado e só pode ser assinado pelo docente e pelo aluno.
              {loadingDays && (
                <span className="mt-2 block font-medium text-foreground">Carregando dias de falta…</span>
              )}
            </div>
          </div>

          <div className="min-w-0">
            <iframe
              title="Pré-visualização do relatório"
              srcDoc={previewHtml}
              className="h-[60vh] min-h-[420px] w-full rounded-md border bg-muted"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleEmit} disabled={saving || loadingDays || subjects.length === 0}>
            <FileCheck2 className="mr-2 h-4 w-4" />
            {saving ? "Emitindo..." : "Emitir relatório"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AttendanceReportForm;
