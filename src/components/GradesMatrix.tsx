import { useEffect, useMemo, useState } from "react";
import { MessageSquare, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { absencePercent, absenceTone } from "@/lib/absence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import type { StudentDetails, SubjectProgress } from "@/hooks/use-class-details";

interface GradesMatrixProps {
  subjects: SubjectProgress[];
  students: StudentDetails[];
  /** Vínculos que o usuário logado pode editar (as próprias matérias). */
  editableSubjectIds: Set<string>;
  onSaved: () => void | Promise<void>;
}

interface Draft {
  value: string;
  observations: string;
}

const emptyDraft: Draft = { value: "", observations: "" };
const cellKey = (studentId: string, classSubjectId: string) => `${studentId}|${classSubjectId}`;

const GradesMatrix = ({ subjects, students, editableSubjectIds, onSaved }: GradesMatrixProps) => {
  const [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const next = new Map<string, Draft>();
    students.forEach((student) => {
      subjects.forEach((subject) => {
        const grade = student.grades[subject.classSubjectId];
        next.set(cellKey(student.id, subject.classSubjectId), {
          value: grade ? String(grade.value) : "",
          observations: grade?.observations ?? "",
        });
      });
    });
    setDrafts(next);
  }, [students, subjects]);

  const changes = useMemo(() => {
    const list: {
      key: string;
      studentId: string;
      classSubjectId: string;
      draft: Draft;
      hasStoredGrade: boolean;
    }[] = [];

    students.forEach((student) => {
      subjects.forEach((subject) => {
        if (!editableSubjectIds.has(subject.classSubjectId)) return;
        const key = cellKey(student.id, subject.classSubjectId);
        const draft = drafts.get(key) ?? emptyDraft;
        const stored = student.grades[subject.classSubjectId];
        const storedValue = stored ? String(stored.value) : "";
        const storedObservations = stored?.observations ?? "";

        if (
          draft.value.trim() !== storedValue.trim() ||
          draft.observations.trim() !== storedObservations.trim()
        ) {
          list.push({
            key,
            studentId: student.id,
            classSubjectId: subject.classSubjectId,
            draft,
            hasStoredGrade: Boolean(stored),
          });
        }
      });
    });

    return list;
  }, [drafts, students, subjects, editableSubjectIds]);

  const setDraft = (key: string, field: keyof Draft, value: string) => {
    setDrafts((prev) => {
      const next = new Map(prev);
      next.set(key, { ...(prev.get(key) ?? emptyDraft), [field]: value });
      return next;
    });
  };

  const save = async () => {
    const upserts: {
      student_id: string;
      class_subject_id: string;
      grade_value: number;
      observations: string | null;
      updated_at: string;
    }[] = [];
    const deletes: { student_id: string; class_subject_id: string }[] = [];
    const invalid: string[] = [];

    changes.forEach(({ studentId, classSubjectId, draft, hasStoredGrade }) => {
      const raw = draft.value.trim();

      if (raw === "") {
        if (hasStoredGrade) deletes.push({ student_id: studentId, class_subject_id: classSubjectId });
        return;
      }

      const value = Number(raw.replace(",", "."));
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        const student = students.find((s) => s.id === studentId);
        const subject = subjects.find((s) => s.classSubjectId === classSubjectId);
        invalid.push(`${student?.fullName ?? "Aluno"} · ${subject?.code ?? "Matéria"}`);
        return;
      }

      upserts.push({
        student_id: studentId,
        class_subject_id: classSubjectId,
        grade_value: Math.round(value * 100) / 100,
        observations: draft.observations.trim() || null,
        updated_at: new Date().toISOString(),
      });
    });

    if (invalid.length) {
      toast({
        title: "Nota inválida",
        description: `Use valores de 0 a 100. Corrija: ${invalid.slice(0, 3).join(", ")}${
          invalid.length > 3 ? ` e mais ${invalid.length - 3}` : ""
        }.`,
        variant: "destructive",
      });
      return;
    }

    if (!upserts.length && !deletes.length) {
      toast({ title: "Nenhuma alteração para salvar" });
      return;
    }

    setSaving(true);

    if (upserts.length) {
      const { error } = await supabase
        .from("grades")
        .upsert(upserts, { onConflict: "student_id,class_subject_id", ignoreDuplicates: false });
      if (error) {
        toast({ title: "Erro ao salvar notas", description: error.message, variant: "destructive" });
        setSaving(false);
        return;
      }
    }

    if (deletes.length) {
      const results = await Promise.all(
        deletes.map((row) =>
          supabase
            .from("grades")
            .delete()
            .eq("student_id", row.student_id)
            .eq("class_subject_id", row.class_subject_id)
        )
      );
      const error = results.find((r) => r.error)?.error;
      if (error) {
        toast({ title: "Erro ao apagar notas", description: error.message, variant: "destructive" });
        setSaving(false);
        return;
      }
    }

    toast({
      title: "Notas salvas",
      description: `${upserts.length} nota(s) gravada(s)${deletes.length ? ` · ${deletes.length} removida(s)` : ""}.`,
    });

    await onSaved();
    setSaving(false);
  };

  if (!subjects.length) {
    return (
      <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
        Nenhuma matéria vinculada a esta turma neste semestre.
      </p>
    );
  }

  if (!students.length) {
    return (
      <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
        Nenhum aluno ativo matriculado nesta turma.
      </p>
    );
  }

  const anyEditable = subjects.some((s) => editableSubjectIds.has(s.classSubjectId));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {anyEditable
            ? "Edite a nota das suas matérias; as demais aparecem somente para leitura. A falta é calculada sobre as aulas dadas da matéria."
            : "Somente leitura: você não é o professor responsável por estas matérias."}
        </p>
        {anyEditable && (
          <Button onClick={save} disabled={saving || changes.length === 0}>
            <Save className="mr-2 h-4 w-4" />
            {saving ? "Salvando..." : `Salvar notas${changes.length ? ` (${changes.length})` : ""}`}
          </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table className="min-w-max">
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-20 w-12 bg-card text-center">Nº</TableHead>
              <TableHead className="sticky left-12 z-20 min-w-[200px] bg-card">Aluno</TableHead>
              {subjects.map((subject) => (
                <TableHead key={subject.classSubjectId} className="min-w-[130px] align-top">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={editableSubjectIds.has(subject.classSubjectId) ? "default" : "secondary"}>
                      {subject.code}
                    </Badge>
                    <span className="text-[11px] font-normal text-muted-foreground">
                      {subject.teacherName ?? "Sem professor"}
                    </span>
                  </div>
                  <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                    {subject.taughtLessons} aula{subject.taughtLessons === 1 ? "" : "s"} dada
                    {subject.taughtLessons === 1 ? "" : "s"}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {students.map((student) => (
              <TableRow key={student.id}>
                <TableCell className="sticky left-0 z-10 w-12 bg-background text-center text-sm text-muted-foreground">
                  {student.rollNumber ?? "—"}
                </TableCell>
                <TableCell className="sticky left-12 z-10 bg-background font-medium">
                  {student.fullName}
                </TableCell>
                {subjects.map((subject) => {
                  const key = cellKey(student.id, subject.classSubjectId);
                  const draft = drafts.get(key) ?? emptyDraft;
                  const canEdit = editableSubjectIds.has(subject.classSubjectId);
                  const absence = absencePercent(
                    student.missed[subject.classSubjectId] ?? 0,
                    subject.taughtLessons
                  );

                  return (
                    <TableCell key={subject.classSubjectId}>
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-1">
                          {canEdit ? (
                            <Input
                              inputMode="decimal"
                              value={draft.value}
                              onChange={(e) => setDraft(key, "value", e.target.value)}
                              className="h-8 w-16 text-center"
                              placeholder="—"
                              aria-label={`Nota de ${student.fullName} em ${subject.code}`}
                            />
                          ) : (
                            <span
                              className={`inline-flex h-8 min-w-16 items-center justify-center rounded-md border px-2 text-sm ${
                                draft.value ? "" : "text-muted-foreground"
                              }`}
                            >
                              {draft.value || "—"}
                            </span>
                          )}

                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                title={draft.observations ? "Ver/editar observação" : "Adicionar observação"}
                              >
                                <MessageSquare
                                  className={`h-3.5 w-3.5 ${
                                    draft.observations ? "text-primary" : "text-muted-foreground"
                                  }`}
                                />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-72 space-y-2">
                              <p className="text-xs font-medium">
                                {student.fullName} · {subject.code}
                              </p>
                              {canEdit ? (
                                <Textarea
                                  rows={3}
                                  value={draft.observations}
                                  onChange={(e) => setDraft(key, "observations", e.target.value)}
                                  placeholder="Observação opcional"
                                />
                              ) : (
                                <p className="text-sm text-muted-foreground">
                                  {draft.observations || "Sem observação."}
                                </p>
                              )}
                            </PopoverContent>
                          </Popover>
                        </div>

                        <span
                          className={`inline-flex w-fit rounded px-1.5 py-0.5 text-[10px] font-medium ${absenceTone(absence)}`}
                        >
                          {absence}% falta
                        </span>
                      </div>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

export default GradesMatrix;
