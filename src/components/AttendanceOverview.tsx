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
  class_subject_id: string;
  attendance_date: string;
  total_classes: number | null;
  missed_classes: number | null;
}

interface DayAggregate {
  total: number;
  missed: number;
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
          .select("id")
          .eq("class_id", classId)
          .or(`semester_number.is.null,semester_number.eq.${semester}`);
        if (linksError) throw linksError;

        const linkIds = (links ?? []).map((link) => link.id);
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
          const page = (data ?? []) as AttendanceRow[];
          all.push(...page);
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
    const scheduledDows = Array.from(
      new Set(schedule.filter((block) => block.lessonsCount > 0).map((block) => block.dayOfWeek))
    );

    const dateSet = new Set<string>();
    const activeWeeks = new Set<string>();
    const grouped = new Map<string, Map<string, DayAggregate>>();

    rows.forEach((row) => {
      const date = parseIso(row.attendance_date);
      dateSet.add(row.attendance_date);
      activeWeeks.add(toIso(mondayOf(date)));

      let studentDays = grouped.get(row.student_id);
      if (!studentDays) {
        studentDays = new Map();
        grouped.set(row.student_id, studentDays);
      }
      const current = studentDays.get(row.attendance_date) ?? { total: 0, missed: 0 };
      current.total += Number(row.total_classes) || 0;
      current.missed += Number(row.missed_classes) || 0;
      studentDays.set(row.attendance_date, current);
    });

    // Dias previstos no horário nas semanas com chamada (inclusive os que
    // ficaram sem chamada na semana, como feriados ou aulas não lançadas).
    activeWeeks.forEach((mondayIso) => {
      const monday = parseIso(mondayIso);
      scheduledDows.forEach((dow) => {
        const day = new Date(monday);
        day.setDate(monday.getDate() + (dow - 1));
        dateSet.add(toIso(day));
      });
    });

    const sortedDates = Array.from(dateSet).sort();

    const totals = new Map<string, number>();
    grouped.forEach((studentDays, studentId) => {
      let missed = 0;
      studentDays.forEach((value) => {
        missed += value.missed;
      });
      totals.set(studentId, missed);
    });

    return { dates: sortedDates, byStudent: grouped, totalMissedByStudent: totals };
  }, [rows, schedule]);

  const columnCount = dates.length + 2;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CalendarRange className="h-5 w-5 text-primary" />
            Visão geral do semestre
          </CardTitle>
          <CardDescription>
            {semester}º semestre · dias de aula conforme o horário configurado.{" "}
            <strong>X</strong> = presente, <strong>F#</strong> = faltas no dia e{" "}
            <strong>—</strong> = sem chamada.
          </CardDescription>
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
                      className="min-w-[52px] border-l px-1 text-center text-xs font-medium text-muted-foreground"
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
                        const day = studentDays?.get(iso);
                        return (
                          <TableCell
                            key={iso}
                            className="border-l px-1 py-1.5 text-center text-xs"
                            title={
                              day
                                ? `${day.missed} falta(s) de ${day.total} aula(s) em ${formatShortDate(iso)}`
                                : `Sem chamada em ${formatShortDate(iso)}`
                            }
                          >
                            {!day ? (
                              <span className="text-muted-foreground">—</span>
                            ) : day.missed === 0 ? (
                              <span className="inline-flex min-w-[28px] justify-center rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">
                                X
                              </span>
                            ) : (
                              <span className="inline-flex min-w-[28px] justify-center rounded bg-destructive/15 px-1.5 py-0.5 font-semibold text-destructive">
                                F{day.missed}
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
