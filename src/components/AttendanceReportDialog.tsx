import { useEffect, useMemo, useState } from "react";
import { PenLine, Printer, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import {
  formatDateTime,
  reportStatusLabel,
  reportStatusTone,
  reportTypeLabel,
  signatureByRole,
  type AttendanceReport,
  type ReportRole,
} from "@/lib/attendance-reports";
import { buildReportHtml, printReport, reportDocumentFromRow } from "@/lib/report-html";

interface AttendanceReportDialogProps {
  report: AttendanceReport | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Papel que o usuário atual pode assinar neste relatório (se houver). */
  signAs: ReportRole | null;
  canCancel?: boolean;
  onChanged: () => void | Promise<void>;
}

const AttendanceReportDialog = ({
  report,
  open,
  onOpenChange,
  signAs,
  canCancel = false,
  onChanged,
}: AttendanceReportDialogProps) => {
  const [signing, setSigning] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!open) {
      setSigning(false);
      setCancelling(false);
    }
  }, [open]);

  const html = useMemo(() => {
    if (!report) return "";
    return buildReportHtml(reportDocumentFromRow(report));
  }, [report]);

  if (!report) return null;

  const alunoSig = signatureByRole(report, "aluno");
  const docenteSig = signatureByRole(report, "docente");
  const coordenadorSig = signatureByRole(report, "coordenador");
  const canSign =
    Boolean(signAs) &&
    report.status !== "cancelado" &&
    (signAs === "coordenador" || report.status !== "assinado") &&
    !signatureByRole(report, signAs as ReportRole);
  const canCancelNow =
    canCancel && report.status !== "cancelado" && report.status !== "assinado";

  const handleSign = async () => {
    if (!signAs) return;
    setSigning(true);
    try {
      const { error } = await supabase.rpc("sign_attendance_report", {
        p_report_id: report.id,
        p_role: signAs,
      });
      if (error) throw error;
      toast({
        title: "Relatório assinado",
        description:
          signAs === "aluno"
            ? "Sua assinatura foi registrada."
            : signAs === "coordenador"
              ? "Assinatura da coordenação registrada."
              : "Assinatura do docente registrada.",
      });
      await onChanged();
    } catch (error) {
      toast({
        title: "Erro ao assinar",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSigning(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const { error } = await supabase.rpc("cancel_attendance_report", {
        p_report_id: report.id,
      });
      if (error) throw error;
      toast({ title: "Relatório cancelado" });
      await onChanged();
      onOpenChange(false);
    } catch (error) {
      toast({
        title: "Erro ao cancelar",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setCancelling(false);
    }
  };

  const handlePrint = () => {
    const opened = printReport(reportDocumentFromRow(report));
    if (!opened) {
      toast({
        title: "Não foi possível abrir a impressão",
        description: "Permita janelas pop-up para este site e tente novamente.",
        variant: "destructive",
      });
    }
  };

  const signatureLine = (label: string, signed: typeof alunoSig, optional = false) => (
    <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
      <span className="font-medium">{label}</span>
      {signed ? (
        <span className="text-right text-xs text-muted-foreground">
          <span className="block font-medium text-foreground">{signed.signer_name}</span>
          {formatDateTime(signed.signed_at)} · código {signed.verification_code}
        </span>
      ) : optional ? (
        <Badge variant="outline" className="text-muted-foreground">
          Opcional
        </Badge>
      ) : (
        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
          Pendente
        </Badge>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[95vw] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {reportTypeLabel(report.report_type)}
            <Badge variant="outline" className={reportStatusTone(report.status)}>
              {reportStatusLabel(report.status)}
            </Badge>
          </DialogTitle>
          <DialogDescription>
            {report.snapshot.studentName} · {report.snapshot.className} ·{" "}
            {report.snapshot.subjects.map((subject) => subject.code).join(", ")} ·{" "}
            {Number(report.absence_pct).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% de
            faltas
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0">
            <iframe
              title={`Pré-visualização — ${reportTypeLabel(report.report_type)}`}
              srcDoc={html}
              className="h-[60vh] min-h-[420px] w-full rounded-md border bg-muted"
            />
          </div>

          <div className="space-y-3">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Assinaturas
              </p>
              {signatureLine("Docente", docenteSig)}
              {signatureLine("Aluno", alunoSig)}
              {signatureLine("Coordenação", coordenadorSig, true)}
            </div>

            <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
              <p>
                <span className="font-medium text-foreground">Emissão:</span>{" "}
                {formatDateTime(report.issued_at)}
              </p>
              <p className="mt-1">
                <span className="font-medium text-foreground">Emitido por:</span>{" "}
                {report.snapshot.issuedByName ?? "—"}
              </p>
              <p className="mt-1 break-all">
                <span className="font-medium text-foreground">Hash:</span>{" "}
                {report.content_hash.slice(0, 16)}…
              </p>
              <p className="mt-2">
                O aluno assina entrando na própria conta e confirmando a assinatura no relatório.
              </p>
            </div>

            <Button className="w-full" variant="outline" onClick={handlePrint}>
              <Printer className="mr-2 h-4 w-4" /> Imprimir / Salvar PDF
            </Button>

            {canCancelNow && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button className="w-full" variant="outline" disabled={cancelling}>
                    <XCircle className="mr-2 h-4 w-4" /> Cancelar relatório
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Cancelar este relatório?</AlertDialogTitle>
                    <AlertDialogDescription>
                      O relatório ficará marcado como cancelado e não poderá mais ser assinado. Se
                      necessário, emita um novo relatório atualizado.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Voltar</AlertDialogCancel>
                    <AlertDialogAction onClick={handleCancel}>Cancelar relatório</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          {canSign && signAs && (
            <Button onClick={handleSign} disabled={signing}>
              <PenLine className="mr-2 h-4 w-4" />
              {signing
                ? "Assinando..."
                : signAs === "docente"
                  ? "Assinar como docente"
                  : signAs === "coordenador"
                    ? "Assinar como coordenação"
                    : "Assinar como aluno"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AttendanceReportDialog;
