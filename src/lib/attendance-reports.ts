export type AttendanceBand =
  | "regular"
  | "atencao"
  | "alerta_10"
  | "alerta_15"
  | "alerta_20"
  | "alerta_25";

export type ReportType = "controle_frequencia" | "acompanhamento_pedagogico";
export type ReportRole = "aluno" | "docente" | "coordenador";
export type ReportStatus = "emitido" | "assinado_parcial" | "assinado" | "cancelado";
export type ReportMeasure = "orientacao" | "advertencia" | "suspensao";

export interface BandInfo {
  label: string;
  tone: string;
  rank: number;
  requiresReport: boolean;
}

export const BAND_INFO: Record<AttendanceBand, BandInfo> = {
  regular: {
    label: "Regular",
    tone: "bg-green-100 text-green-800 border-green-200",
    rank: 0,
    requiresReport: false,
  },
  atencao: {
    label: "Atenção",
    tone: "bg-yellow-100 text-yellow-800 border-yellow-200",
    rank: 1,
    requiresReport: false,
  },
  alerta_10: {
    label: "Alerta 10%",
    tone: "bg-amber-100 text-amber-900 border-amber-300",
    rank: 2,
    requiresReport: true,
  },
  alerta_15: {
    label: "Alerta 15%",
    tone: "bg-orange-100 text-orange-900 border-orange-300",
    rank: 3,
    requiresReport: true,
  },
  alerta_20: {
    label: "Alerta 20%",
    tone: "bg-red-100 text-red-800 border-red-300",
    rank: 4,
    requiresReport: true,
  },
  alerta_25: {
    label: "Alerta 25% / limite excedido",
    tone: "bg-red-600 text-white border-red-700",
    rank: 5,
    requiresReport: true,
  },
};

/** Faixa a partir do percentual exato de faltas (faltas / carga total da UC). */
export function bandFromRatio(missed: number, reference: number): AttendanceBand {
  const pct = reference > 0 ? (missed / reference) * 100 : 0;
  if (pct >= 25) return "alerta_25";
  if (pct >= 20) return "alerta_20";
  if (pct >= 15) return "alerta_15";
  if (pct >= 10) return "alerta_10";
  if (pct >= 5) return "atencao";
  return "regular";
}

export function bandFromMissed(missed: number, reference: number): AttendanceBand {
  return bandFromRatio(missed, reference);
}

export function bandFromPercent(pct: number): AttendanceBand {
  if (pct >= 25) return "alerta_25";
  if (pct >= 20) return "alerta_20";
  if (pct >= 15) return "alerta_15";
  if (pct >= 10) return "alerta_10";
  if (pct >= 5) return "atencao";
  return "regular";
}

export function worseBand(a: AttendanceBand, b: AttendanceBand): AttendanceBand {
  return BAND_INFO[a].rank >= BAND_INFO[b].rank ? a : b;
}

export function formatPercent(value: number | string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0%";
  const rounded = Math.round(n * 10) / 10;
  return `${rounded.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("pt-BR");
}

export interface ReportMissedDay {
  date: string;
  dateIso?: string;
  missed: number;
}

export interface ReportSubjectSnapshot {
  classSubjectId: string;
  code: string;
  name: string;
  referenceLessons: number;
  missedLessons: number;
  absencePct: number;
  teacherName: string | null;
  missedDays: ReportMissedDay[];
}

export interface ReportSnapshot {
  schoolName: string;
  unit: string;
  formCode: string;
  title: string;
  className: string;
  course: string | null;
  city: string | null;
  year: number;
  semesterNumber: number;
  studentName: string;
  studentId: string;
  issuedByName: string | null;
  generatedAt: string;
  subjects: ReportSubjectSnapshot[];
}

export interface ReportContent {
  relato?: string;
  acaoPedagogica?: string;
  medida?: ReportMeasure | null;
  diasSuspensao?: number | null;
}

export interface ReportSignature {
  id: string;
  report_id: string;
  role: ReportRole;
  signer_name: string;
  signer_user_id: string | null;
  method: string;
  signature: string | null;
  content_hash: string;
  verification_code: string;
  signed_at: string;
}

export interface AttendanceReport {
  id: string;
  class_id: string;
  semester_number: number;
  student_id: string;
  report_type: ReportType;
  class_subject_id: string | null;
  class_subject_ids: string[];
  band: AttendanceBand;
  absence_pct: number | string;
  missed_lessons: number;
  reference_lessons: number;
  status: ReportStatus;
  snapshot: ReportSnapshot;
  content: ReportContent;
  content_hash: string;
  issued_by: string | null;
  issued_at: string;
  supersedes_report_id: string | null;
  created_at: string;
  updated_at?: string;
  report_signatures?: ReportSignature[];
}

export interface AttendanceReportData {
  student_id: string;
  student_name: string;
  roll_number: number | null;
  class_subject_id: string;
  subject_code: string;
  subject_name: string;
  reference_lessons: number;
  missed_lessons: number;
  absence_pct: number | string;
}

export interface MissedDayRow {
  class_subject_id: string;
  attendance_date: string;
  missed_classes: number;
}

export function reportTypeLabel(type: ReportType): string {
  return type === "controle_frequencia"
    ? "Controle de Frequência"
    : "Acompanhamento Pedagógico";
}

export function reportStatusLabel(status: ReportStatus): string {
  switch (status) {
    case "emitido":
      return "Aguardando assinaturas";
    case "assinado_parcial":
      return "Assinado parcialmente";
    case "assinado":
      return "Assinado";
    case "cancelado":
      return "Cancelado";
  }
}

export function reportStatusTone(status: ReportStatus): string {
  switch (status) {
    case "emitido":
      return "bg-amber-100 text-amber-900 border-amber-300";
    case "assinado_parcial":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "assinado":
      return "bg-green-100 text-green-800 border-green-200";
    case "cancelado":
      return "bg-muted text-muted-foreground border-border";
  }
}

export function signatureByRole(
  report: Pick<AttendanceReport, "report_signatures">,
  role: ReportRole
): ReportSignature | undefined {
  return (report.report_signatures ?? []).find((signature) => signature.role === role);
}

export function measureLabel(measure: ReportMeasure | null | undefined): string {
  switch (measure) {
    case "orientacao":
      return "Orientação";
    case "advertencia":
      return "Advertência";
    case "suspensao":
      return "Suspensão";
    default:
      return "Nenhuma medida registrada";
  }
}
