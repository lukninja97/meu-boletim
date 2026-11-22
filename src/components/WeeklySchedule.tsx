import { Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const DAYS = [
  { n: 1, label: "Segunda" },
  { n: 2, label: "Terça" },
  { n: 3, label: "Quarta" },
  { n: 4, label: "Quinta" },
  { n: 5, label: "Sexta" },
  { n: 6, label: "Sábado" },
];

export interface WeeklyScheduleBlock {
  dayOfWeek: number;
  orderIndex: number;
  lessonsCount: number;
  subjectCode: string;
  subjectName: string;
  teacherName?: string | null;
  className?: string;
  classId?: string;
  highlight?: boolean;
}

interface WeeklyScheduleProps {
  blocks: WeeklyScheduleBlock[];
  /** Mostra o professor de cada bloco. */
  showTeacher?: boolean;
  /** Agrupa os blocos por turma dentro do dia (usado na home do professor). */
  groupByClass?: boolean;
  /** Destaca a coluna do dia atual. */
  highlightToday?: boolean;
  emptyMessage?: string;
  onBlockClick?: (block: WeeklyScheduleBlock) => void;
}

const sortBlocks = (a: WeeklyScheduleBlock, b: WeeklyScheduleBlock) =>
  a.orderIndex - b.orderIndex || a.subjectCode.localeCompare(b.subjectCode, "pt-BR");

const WeeklySchedule = ({
  blocks,
  showTeacher = false,
  groupByClass = false,
  highlightToday = false,
  emptyMessage = "Nenhum horário cadastrado.",
  onBlockClick,
}: WeeklyScheduleProps) => {
  const today = new Date().getDay();
  const hasSaturday = blocks.some((b) => b.dayOfWeek === 6);
  const days = DAYS.filter((d) => d.n <= 5 || (d.n === 6 && hasSaturday));

  if (!blocks.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-10 text-center">
        <Clock className="h-6 w-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}
    >
      {days.map((day) => {
        const dayBlocks = blocks.filter((b) => b.dayOfWeek === day.n).sort(sortBlocks);
        const total = dayBlocks.reduce((sum, b) => sum + b.lessonsCount, 0);
        const isToday = highlightToday && today === day.n;

        const grouped = new Map<string, WeeklyScheduleBlock[]>();
        dayBlocks.forEach((block) => {
          const key = groupByClass ? block.className ?? "Turma" : "";
          const list = grouped.get(key) ?? [];
          list.push(block);
          grouped.set(key, list);
        });

        return (
          <div
            key={day.n}
            className={cn("rounded-lg border", isToday ? "border-primary/60 bg-primary/5" : "bg-card")}
          >
            <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
              <span className="text-sm font-semibold">{day.label}</span>
              <span className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">
                  {total > 0 ? `${total} aula${total === 1 ? "" : "s"}` : "—"}
                </span>
                {isToday && <Badge variant="secondary">Hoje</Badge>}
              </span>
            </div>

            <div className="space-y-2 p-2">
              {dayBlocks.length === 0 && (
                <p className="px-1 py-3 text-xs text-muted-foreground">Sem aula</p>
              )}

              {Array.from(grouped.entries())
                .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
                .map(([className, classBlocks]) => (
                  <div key={className || "sem-turma"} className="space-y-2">
                    {groupByClass && className && (
                      <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {className}
                      </p>
                    )}
                    {classBlocks.map((block, index) => (
                      <button
                        key={`${className}-${block.orderIndex}-${block.subjectCode}-${index}`}
                        type="button"
                        title={block.subjectName}
                        onClick={onBlockClick ? () => onBlockClick(block) : undefined}
                        tabIndex={onBlockClick ? 0 : -1}
                        className={cn(
                          "w-full rounded-md border p-2 text-left transition-colors",
                          block.highlight ? "border-primary/60 bg-primary/10" : "bg-muted/30",
                          onBlockClick ? "cursor-pointer hover:bg-muted/60" : "cursor-default"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 rounded bg-background px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                              {block.orderIndex}º
                            </span>
                            <span className="truncate text-base font-bold tracking-wide">
                              {block.subjectCode}
                            </span>
                          </span>
                          <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 text-sm font-bold text-primary">
                            {block.lessonsCount} aula{block.lessonsCount === 1 ? "" : "s"}
                          </span>
                        </div>
                        {showTeacher && (
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {block.teacherName ?? "Sem professor"}
                          </p>
                        )}
                        {block.highlight && (
                          <span className="mt-1 inline-flex rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                            Sua aula
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default WeeklySchedule;
