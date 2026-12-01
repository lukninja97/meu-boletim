import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";

export const SCHEDULE_DAYS = [
  { n: 1, label: "Segunda" },
  { n: 2, label: "Terça" },
  { n: 3, label: "Quarta" },
  { n: 4, label: "Quinta" },
  { n: 5, label: "Sexta" },
  { n: 6, label: "Sábado" },
];

export interface ScheduleSubject {
  id: string;
  name: string;
  code: string;
}

type Block = { subject_id: string; lessons_count: number };

interface ClassScheduleEditorProps {
  classId: string;
  /** Semestre dono do horário; o de outro semestre nunca é exibido nem apagado. */
  semester: number;
  /** Matérias permitidas no semestre (as do vínculo ativo). */
  subjects: ScheduleSubject[];
  readOnly?: boolean;
  onSaved?: () => void;
}

/**
 * Editor de horário de um semestre: blocos por dia, ordem, quantidade de aulas
 * e salvamento. Usado na página Horários e na configuração pós-fechamento.
 */
const ClassScheduleEditor = ({ classId, semester, subjects, readOnly = false, onSaved }: ClassScheduleEditorProps) => {
  const [days, setDays] = useState<Record<number, Block[]>>({});
  const [day, setDay] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const subjectKey = subjects.map((s) => s.id).join(",");

  useEffect(() => {
    if (!classId || !semester) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("class_schedules")
        .select("subject_id, day_of_week, lessons_count, order_index")
        .eq("class_id", classId)
        .eq("semester_number", semester)
        .gt("lessons_count", 0)
        .order("order_index");
      if (cancelled) return;
      if (error) {
        toast({ title: "Erro ao carregar o horário", description: error.message, variant: "destructive" });
      }
      const allowed = new Set(subjects.map((s) => s.id));
      const next: Record<number, Block[]> = {};
      (data ?? [])
        .filter((row) => allowed.has(row.subject_id))
        .forEach((row) => {
          (next[row.day_of_week] ||= []).push({ subject_id: row.subject_id, lessons_count: row.lessons_count });
        });
      setDays(next);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
    // `subjectKey` recarrega quando o conjunto de matérias do semestre muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, semester, subjectKey]);

  const blocks = days[day] || [];
  const update = (fn: (b: Block[]) => Block[]) => setDays((d) => ({ ...d, [day]: fn([...(d[day] || [])]) }));

  const move = (i: number, dir: -1 | 1) =>
    update((b) => {
      const j = i + dir;
      if (j < 0 || j >= b.length) return b;
      [b[i], b[j]] = [b[j], b[i]];
      return b;
    });

  const save = async () => {
    setSaving(true);
    const { error: delErr } = await supabase
      .from("class_schedules")
      .delete()
      .eq("class_id", classId)
      .eq("semester_number", semester);
    let error = delErr;
    if (!error) {
      const rows = SCHEDULE_DAYS.flatMap((d) =>
        (days[d.n] || [])
          .filter((b) => b.subject_id && b.lessons_count > 0)
          .map((b, i) => ({
            class_id: classId,
            subject_id: b.subject_id,
            semester_number: semester,
            day_of_week: d.n,
            lessons_count: b.lessons_count,
            order_index: i + 1,
          }))
      );
      if (rows.length) ({ error } = await supabase.from("class_schedules").insert(rows));
    }
    setSaving(false);
    toast(
      error
        ? { title: "Erro ao salvar", description: error.message, variant: "destructive" }
        : { title: "Horário salvo!", description: `Horário do ${semester}º semestre atualizado.` }
    );
    if (!error) onSaved?.();
  };

  const total = (n: number) => (days[n] || []).reduce((a, b) => a + (b.lessons_count || 0), 0);
  const grandTotal = SCHEDULE_DAYS.reduce((sum, d) => sum + total(d.n), 0);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Ordem das aulas do dia</CardTitle>
        {!readOnly && (
          <Button onClick={save} disabled={saving || loading || !subjects.length}>
            <Save className="mr-2 h-4 w-4" /> {saving ? "Salvando..." : "Salvar Horário"}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {!subjects.length ? (
          <p className="text-muted-foreground">Esta turma não tem matérias vinculadas. Vincule pela página de Turmas.</p>
        ) : loading ? (
          <p className="text-muted-foreground">Carregando horário...</p>
        ) : (
          <>
            <Tabs value={String(day)} onValueChange={(v) => setDay(Number(v))}>
              <TabsList className="flex-wrap h-auto">
                {SCHEDULE_DAYS.map((d) => (
                  <TabsTrigger key={d.n} value={String(d.n)}>
                    {d.label} <span className="ml-1 text-muted-foreground">({total(d.n)})</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>

            {blocks.length === 0 && <p className="text-muted-foreground">Nenhuma aula neste dia.</p>}

            <div className="space-y-2">
              {blocks.map((b, i) => {
                const sub = subjects.find((s) => s.id === b.subject_id);
                return (
                  <div key={i} className="flex flex-wrap items-center gap-3 rounded-md border p-3">
                    <span className="w-8 text-center font-bold text-primary">{i + 1}º</span>
                    {readOnly ? (
                      <>
                        <span className="text-sm">{sub ? `${sub.code} — ${sub.name}` : "Matéria"}</span>
                        <span className="text-sm text-muted-foreground">{b.lessons_count} aulas</span>
                      </>
                    ) : (
                      <>
                        <Select
                          value={b.subject_id}
                          onValueChange={(v) =>
                            update((x) => {
                              x[i] = { ...x[i], subject_id: v };
                              return x;
                            })
                          }
                        >
                          <SelectTrigger className="w-64">
                            <SelectValue placeholder="Matéria" />
                          </SelectTrigger>
                          <SelectContent>
                            {subjects.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.code} — {s.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Input
                          type="number"
                          min={1}
                          max={20}
                          className="w-20 text-center"
                          value={b.lessons_count}
                          onChange={(e) =>
                            update((x) => {
                              x[i] = {
                                ...x[i],
                                lessons_count: Math.max(0, Math.min(20, parseInt(e.target.value) || 0)),
                              };
                              return x;
                            })
                          }
                        />
                        <span className="text-sm text-muted-foreground">aulas</span>
                        <div className="ml-auto flex gap-1">
                          <Button size="icon" variant="ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir">
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => move(i, 1)}
                            disabled={i === blocks.length - 1}
                            aria-label="Descer"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => update((x) => x.filter((_, k) => k !== i))}
                            aria-label="Remover"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className={readOnly ? "flex items-center justify-end" : "flex items-center justify-between"}>
              {!readOnly && (
                <Button
                  variant="outline"
                  onClick={() => update((x) => [...x, { subject_id: "", lessons_count: 1 }])}
                >
                  <Plus className="mr-2 h-4 w-4" /> Adicionar bloco
                </Button>
              )}
              <span className="font-semibold">
                Total do dia: {total(day)} aulas · Semana: {grandTotal} aulas
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default ClassScheduleEditor;
