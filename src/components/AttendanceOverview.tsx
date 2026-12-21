import { useEffect, useMemo, useState } from "react";
import { CalendarRange } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ScheduleBlock, StudentDetails } from "@/hooks/use-class-details";

interface AttendanceOverviewProps {
  classId: string;
  semester: number;
  schedule: ScheduleBlock[];
  students: StudentDetails[];
}

interface AttendanceRow {
  student_id: string;
  subject_id: string;
  attendance_date: string;
  total_classes: number | null;
  missed_classes: number | null;
}

interface DayAttendance {
  missedBySubject: Map<string, number>;
  attendanceTotal: number;
}

type CellTone = "present" | "absent" | "partial" | "mixed";

interface DayCell {
  code: string;
  tone: CellTone;
  missed: number;
  title: string;
}

const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const PAGE_SIZE = 1000;

const pad2 = (value: number) => String(value).padStart(2, "0");
const toIso = (date: Date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
const parseIso = (iso: string) => new Date(`${iso}T12:00:00`);

/** Segunda-feira (ISO) da semana da data informada. */
function mondayOf(date: Date) {
  const copy = new Date(date);
  const offset = (copy.getDay() + 6) % 7; // segunda = 0 ... domingo = 6
  copy.setDate(copy.getDate() - offset);
  return copy;
}

const formatShortDate = (iso: string) => {
  const date = parseIso(iso);
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`;
};

const toneClass: Record<CellTone, string> = {
  present: "bg-emerald-100 text-emerald-800",
  absent: "bg-destructive/15 text-destructive",
  partial: "bg-amber-100 text-amber-800",
  mixed: "bg-accent text-accent-foreground",
};

const plural = (count: number, singular: string, pluralForm: string) =>
  count === 1 ? singular : pluralForm;

/**
 * Classifica a frequência do aluno em um dia letivo:
 * C = presença, F = faltou o dia todo; faltas nas primeiras aulas aparecem
 * como "<qtd>F" e nas últimas aulas como "F<qtd>". Demais faltas parciais
 * aparecem como "F<qtd>".
 */
function classifyDay(day: DayAttendance, blocks: ScheduleBlock[]): DayCell {
  let missedTotal = 0;
  day.missedBySubject.forEach((missed) => {
    missedTotal += missed;
  });

  const blockTotal = blocks.reduce((sum, block) => sum + block.lessonsCount, 0);
  const totalLessons = blockTotal || day.attendanceTotal;
  const lessonsLabel = totalLessons > 0 ? ` de ${totalLessons} aula${totalLessons === 1 ? "" : "s"}` : "";

  if (missedTotal === 0) {
    return {
      code: "C",
      tone: "present",
      missed: 0,
      title: totalLessons > 0 ? `Presente em todas as ${totalLessons} aulas do dia` : "Presente",
    };
  }

  if (totalLessons > 0 && missedTotal >= totalLessons) {
    return {
      code: "F",
      tone: "absent",
      missed: missedTotal,
      title: `Faltou o dia todo (${missedTotal}${lessonsLabel})`,
    };
  }

  let code = `F${missedTotal}`;
  let tone: CellTone = "mixed";
  let title = `${missedTotal} ${plural(missedTotal, "falta", "faltas")}${lessonsLabel}`;

  // Só é possível localizar as faltas nas metades do dia quando o horário
  // tem blocos configurados e todas as faltas foram alocadas neles.
  if (blocks.length > 0 && totalLessons > 5) {
    const remaining = new Map(day.missedBySubject);
    const missedByBlock = blocks.map((block) => {
      const left = remaining.get(block.subjectId) ?? 0;
      const used = Math.min(left, block.lessonsCount);
      remaining.set(block.subjectId, left - used);
      return used;
    });
    const unallocated = Array.from(remaining.values()).reduce((sum, left) => sum + left, 0);

    if (unallocated === 0) {
      const lastHalfStart = Math.max(1, totalLessons - 4);
      const firstHalfCapacity: number[] = [];
      const lastHalfCapacity: number[] = [];
      let start = 1;

      blocks.forEach((block) => {
        const end = start + block.lessonsCount - 1;
        firstHalfCapacity.push(Math.max(0, Math.min(end, 5) - start + 1));
        lastHalfCapacity.push(
          Math.max(0, Math.min(end, totalLessons) - Math.max(start, lastHalfStart) + 1)
        );
        start = end + 1;
      });

      const fits = (capacity: number[]) =>
        missedByBlock.every((missed, index) => missed <= capacity[index]);
      const fitsFirst = fits(firstHalfCapacity);
      const fitsLast = fits(lastHalfCapacity);

      if (fitsFirst && !fitsLast) {
        code = `${missedTotal}F`;
        tone = "partial";
        title = `Falta nas 5 primeiras aulas (${missedTotal}${lessonsLabel})`;
      } else if (fitsLast && !fitsFirst) {
        code = `F${missedTotal}`;
        tone = "partial";
        title = `Falta nas 5 últimas aulas (${missedTotal}${lessonsLabel})`;
      }
    }
  }

  return { code, tone, missed: missedTotal, title };
}

/**
 * Visão geral da frequência do semestre: uma linha por aluno e uma coluna
 * para cada dia de aula previsto no horário configurado nas semanas em que
 * houve chamada, incluindo eventuais aulas extras fora do horário.
 */
const AttendanceOverview = ({ classId, semester, schedule, students }: AttendanceOverviewProps) => {
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!classId) {
        setRows([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const { data: links, error: linksError } = await supabase
          .from("class_subjects")
          .select("id, subject_id")
          .eq("class_id", classId)
          .or(`semester_number.is.null,semester_number.eq.${semester}`);
        if (linksError) throw linksError;

        const subjectByLink = new Map((links ?? []).map((link) => [link.id, link.subject_id]));
        const linkIds = Array.from(subjectByLink.keys());
        if (!linkIds.length) {
          if (!cancelled) setRows([]);
          return;
        }

        const all: AttendanceRow[] = [];
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data, error: pageError } = await supabase
            .from("attendance")
            .select("student_id, class_subject_id, attendance_date, total_classes, missed_classes")
            .in("class_subject_id", linkIds)
            .order("attendance_date", { ascending: true })
            .order("student_id", { ascending: true })
            .order("class_subject_id", { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
          if (pageError) throw pageError;
          const page = data ?? [];
          page.forEach((row) => {
            const subjectId = subjectByLink.get(row.class_subject_id);
            if (!subjectId) return;
            all.push({
              student_id: row.student_id,
              subject_id: subjectId,
              attendance_date: row.attendance_date,
              total_classes: row.total_classes,
              missed_classes: row.missed_classes,
            });
          });
          if (page.length < PAGE_SIZE) break;
        }

        if (!cancelled) setRows(all);
      } catch (err) {
        if (!cancelled) {
          setRows([]);
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [classId, semester, students, schedule]);

  const { dates, byStudent, totalMissedByStudent } = useMemo(() => {
    const blocksByDay = new Map<number, ScheduleBlock[]>();
    schedule
      .filter((block) => block.lessonsCount > 0)
      .forEach((block) => {
        const list = blocksByDay.get(block.dayOfWeek) ?? [];
        list.push(block);
        blocksByDay.set(block.dayOfWeek, list);
      });
    blocksByDay.forEach((list) => list.sort((a, b) => a.orderIndex - b.orderIndex));

    const dateSet = new Set<string>();
    const activeWeeks = new Set<string>();
    const grouped = new Map<string, Map<string, DayAttendance>>();

    rows.forEach((row) => {
      dateSet.add(row.attendance_date);
      activeWeeks.add(toIso(mondayOf(parseIso(row.attendance_date))));

      let studentDays = grouped.get(row.student_id);
      if (!studentDays) {
        studentDays = new Map();
        grouped.set(row.student_id, studentDays);
      }
      let day = studentDays.get(row.attendance_date);
      if (!day) {
        day = { missedBySubject: new Map(), attendanceTotal: 0 };
        studentDays.set(row.attendance_date, day);
      }
      day.missedBySubject.set(
        row.subject_id,
        (day.missedBySubject.get(row.subject_id) ?? 0) + (Number(row.missed_classes) || 0)
      );
      day.attendanceTotal += Number(row.total_classes) || 0;
    });

    // Dias previstos no horário nas semanas com chamada (inclusive os que
    // ficaram sem chamada na semana, como feriados ou aulas não lançadas).
    activeWeeks.forEach((mondayIso) => {
      const monday = parseIso(mondayIso);
      Array.from(blocksByDay.keys()).forEach((dow) => {
        const day = new Date(monday);
        day.setDate(monday.getDate() + (dow - 1));
        dateSet.add(toIso(day));
      });
    });

    const sortedDates = Array.from(dateSet).sort();
    const cellsByStudent = new Map<string, Map<string, DayCell>>();
    const totals = new Map<string, number>();

    grouped.forEach((studentDays, studentId) => {
      const cells = new Map<string, DayCell>();
      let missedTotal = 0;
      studentDays.forEach((day, iso) => {
        const blocks = blocksByDay.get(parseIso(iso).getDay()) ?? [];
        const cell = classifyDay(day, blocks);
        cells.set(iso, cell);
        missedTotal += cell.missed;
      });
      cellsByStudent.set(studentId, cells);
      totals.set(studentId, missedTotal);
    });

    return { dates: sortedDates, byStudent: cellsByStudent, totalMissedByStudent: totals };
  }, [rows, schedule]);

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CalendarRange className="h-5 w-5 text-primary" />
            Visão geral do semestre
          </CardTitle>
          <CardDescription>
            {semester}º semestre · dias de aula conforme o horário configurado.
          </CardDescription>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <span className={`inline-flex min-w-[28px] justify-center rounded px-1.5 py-0.5 font-semibold ${toneClass.present}`}>
                C
              </span>
              presença
            </span>
            <span className="inline-flex items-center gap-1">
              <span className={`inline-flex min-w-[28px] justify-center rounded px-1.5 py-0.5 font-semibold ${toneClass.absent}`}>
                F
              </span>
              falta o dia todo
            </span>
            <span className="inline-flex items-center gap-1">
              <span className={`inline-flex min-w-[28px] justify-center rounded px-1.5 py-0.5 font-semibold ${toneClass.partial}`}>
                nF
              </span>
              n faltas nas 5 primeiras aulas
            </span>
            <span className="inline-flex items-center gap-1">
              <span className={`inline-flex min-w-[28px] justify-center rounded px-1.5 py-0.5 font-semibold ${toneClass.partial}`}>
                Fn
              </span>
              n faltas nas 5 últimas aulas
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-flex min-w-[28px] justify-center rounded px-1.5 py-0.5 font-semibold text-muted-foreground">
                —
              </span>
              sem chamada
            </span>
          </div>
        </div>
        {!loading && dates.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {dates.length} dia{dates.length === 1 ? "" : "s"} de aula
          </span>
        )}
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Carregando frequência...</p>
        ) : error ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            Erro ao carregar frequência: {error}
          </p>
        ) : students.length === 0 ? (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            Nenhum aluno ativo nesta turma.
          </p>
        ) : dates.length === 0 ? (
          <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
            Nenhuma chamada registrada neste semestre ainda.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead
                    rowSpan={2}
                    className="sticky left-0 z-20 min-w-[200px] bg-background align-bottom"
                  >
                    Aluno
                  </TableHead>
                  {dates.map((iso) => (
                    <TableHead
                      key={iso}
                      className="min-w-[60px] border-l px-1 text-center text-xs font-medium text-muted-foreground"
                    >
                      {WEEKDAY_SHORT[parseIso(iso).getDay()]}
                    </TableHead>
                  ))}
                  <TableHead rowSpan={2} className="border-l text-center align-bottom">
                    Faltas
                  </TableHead>
                </TableRow>
                <TableRow>
                  {dates.map((iso) => (
                    <TableHead
                      key={iso}
                      className="border-l px-1 text-center text-xs font-semibold"
                    >
                      {formatShortDate(iso)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.map((student) => {
                  const studentDays = byStudent.get(student.id);
                  const totalMissed = totalMissedByStudent.get(student.id) ?? 0;
                  return (
                    <TableRow key={student.id}>
                      <TableCell className="sticky left-0 z-10 bg-background font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          {student.rollNumber != null && (
                            <span className="inline-flex w-7 shrink-0 justify-center rounded bg-muted px-1 py-0.5 text-xs font-semibold text-muted-foreground">
                              {student.rollNumber}
                            </span>
                          )}
                          {student.fullName}
                        </span>
                      </TableCell>
                      {dates.map((iso) => {
                        const cell = studentDays?.get(iso);
                        return (
                          <TableCell
                            key={iso}
                            className="border-l px-1 py-1.5 text-center text-xs"
                            title={
                              cell
                                ? cell.title
                                : `Sem chamada em ${formatShortDate(iso)}`
                            }
                          >
                            {!cell ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <span
                                className={`inline-flex min-w-[34px] justify-center rounded px-1.5 py-0.5 font-semibold ${toneClass[cell.tone]}`}
                              >
                                {cell.code}
                              </span>
                            )}
                          </TableCell>
                        );
                      })}
                      <TableCell className="border-l text-center text-xs font-semibold">
                        {totalMissed > 0 ? (
                          <span className="inline-flex min-w-[32px] justify-center rounded bg-destructive/10 px-1.5 py-0.5 text-destructive">
                            {totalMissed}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">0</span>
                        )}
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
  );
};

export default AttendanceOverview;
