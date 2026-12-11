import { Fragment, useEffect, useMemo, useState } from "react";
import { Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

interface MatrixRow {
  capability_id: string;
  capability_kind: string;
  capability_position: number;
  capability_description: string;
  criterion_id: string;
  criterion_kind: "desejavel" | "critico";
  criterion_position: number;
  criterion_description: string;
  student_id: string;
  met: boolean;
  assessed: boolean;
}

interface Student {
  student_id: string;
  full_name: string;
  roll_number: number | null;
}

const CAP_KIND_LABEL: Record<string, string> = {
  basica: "Básica",
  tecnica: "Técnica",
  socioemocional: "Socioemocional",
};

const keyOf = (criterionId: string, studentId: string) => `${criterionId}:${studentId}`;

interface GradeByCriterionProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classSubjectId: string;
  subjectCode: string;
  subjectName: string;
  students: Student[];
  canEdit: boolean;
  onSaved: () => void | Promise<void>;
}

/**
 * Avaliação por critério: lista os critérios da matéria e, para cada um, os
 * alunos da turma. Permite marcar vários alunos no mesmo critério de uma vez.
 */
const GradeByCriterion = ({
  open,
  onOpenChange,
  classSubjectId,
  subjectCode,
  subjectName,
  students,
  canEdit,
  onSaved,
}: GradeByCriterionProps) => {
  const [rows, setRows] = useState<MatrixRow[]>([]);
  const [values, setValues] = useState<Map<string, boolean>>(new Map());
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    setRows([]);
    setValues(new Map());
    setTouched(new Set());

    (async () => {
      const { data, error } = await supabase.rpc("class_criteria_matrix", {
        p_class_subject_id: classSubjectId,
      });

      if (cancelled) return;

      if (error) {
        toast({
          title: "Erro ao carregar a avaliação por critério",
          description: error.message,
          variant: "destructive",
        });
        setLoading(false);
        return;
      }

      const list = (data as MatrixRow[] | null) || [];
      const next = new Map<string, boolean>();
      list.forEach((row) => {
        // Na primeira avaliação, os críticos já começam atingidos.
        const fallback = row.criterion_kind === "critico";
        next.set(keyOf(row.criterion_id, row.student_id), row.assessed ? row.met : fallback);
      });

      setRows(list);
      setValues(next);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, classSubjectId]);

  const criteria = useMemo(() => {
    const map = new Map<
      string,
      {
        criterion_id: string;
        criterion_kind: "desejavel" | "critico";
        criterion_description: string;
        capability_id: string;
        capability_kind: string;
        capability_description: string;
      }
    >();

    rows.forEach((row) => {
      if (map.has(row.criterion_id)) return;
      map.set(row.criterion_id, {
        criterion_id: row.criterion_id,
        criterion_kind: row.criterion_kind,
        criterion_description: row.criterion_description,
        capability_id: row.capability_id,
        capability_kind: row.capability_kind,
        capability_description: row.capability_description,
      });
    });

    return Array.from(map.values());
  }, [rows]);

  const capabilityGroups = useMemo(() => {
    const groups = new Map<string, typeof criteria>();
    criteria.forEach((criterion) => {
      const list = groups.get(criterion.capability_id) ?? [];
      list.push(criterion);
      groups.set(criterion.capability_id, list);
    });
    return Array.from(groups.entries());
  }, [criteria]);

  const assessedKeys = useMemo(() => {
    const keys = new Set<string>();
    rows.forEach((row) => {
      if (row.assessed) keys.add(keyOf(row.criterion_id, row.student_id));
    });
    return keys;
  }, [rows]);

  const toggle = (criterionId: string, studentId: string) => {
    if (!canEdit) return;
    const key = keyOf(criterionId, studentId);
    setValues((current) => {
      const next = new Map(current);
      next.set(key, !(next.get(key) ?? false));
      return next;
    });
    setTouched((current) => {
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };

  const setRow = (criterionId: string, met: boolean) => {
    if (!canEdit) return;
    setValues((current) => {
      const next = new Map(current);
      students.forEach((student) => next.set(keyOf(criterionId, student.student_id), met));
      return next;
    });
    setTouched((current) => {
      const next = new Set(current);
      students.forEach((student) => next.add(keyOf(criterionId, student.student_id)));
      return next;
    });
  };

  const save = async () => {
    if (!canEdit) return;

    const touchedStudents = new Set<string>();
    const payloadMap = new Map<
      string,
      { criterion_id: string; student_id: string; met: boolean }
    >();

    touched.forEach((key) => {
      const separator = key.indexOf(":");
      const criterionId = key.slice(0, separator);
      const studentId = key.slice(separator + 1);
      touchedStudents.add(studentId);
      payloadMap.set(key, {
        criterion_id: criterionId,
        student_id: studentId,
        met: values.get(key) ?? false,
      });
    });

    // O crítico começa marcado na tela. Se o professor avaliou o aluno e deixou
    // o crítico nesse padrão, grava o "atingido" junto para a nota considerar.
    rows.forEach((row) => {
      if (row.criterion_kind !== "critico" || row.assessed) return;
      if (!touchedStudents.has(row.student_id)) return;

      const key = keyOf(row.criterion_id, row.student_id);
      if (payloadMap.has(key)) return;
      if (values.get(key) === false) return;

      payloadMap.set(key, {
        criterion_id: row.criterion_id,
        student_id: row.student_id,
        met: true,
      });
    });

    const payload = Array.from(payloadMap.values());

    if (payload.length === 0) {
      toast({ title: "Nenhuma alteração para salvar" });
      return;
    }

    setSaving(true);
    const { data, error } = await supabase.rpc("save_class_criterion_assessments", {
      p_class_subject_id: classSubjectId,
      p_rows: payload,
    });
    setSaving(false);

    if (error) {
      toast({
        title: "Erro ao salvar a avaliação",
        description: error.message,
        variant: "destructive",
      });
      return;
    }

    const result = data as { students?: number; rows?: number } | null;
    toast({
      title: "Avaliação salva",
      description: `${result?.rows ?? payload.length} marcação(ões) em ${
        result?.students ?? 0
      } aluno(s).`,
    });

    setTouched(new Set());
    await onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[95vw] max-w-[95vw] overflow-y-auto">
        <DialogHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 text-left">
          <DialogTitle>
            Avaliar por critério — {subjectCode} — {subjectName}
          </DialogTitle>
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
            {canEdit && (
              <Button size="sm" onClick={save} disabled={saving || loading || touched.size === 0}>
                <Save className="mr-2 h-4 w-4" />
                {saving ? "Salvando..." : "Salvar avaliação"}
              </Button>
            )}
          </div>
        </DialogHeader>

        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Carregando...</p>
        ) : criteria.length === 0 ? (
          <p className="rounded-md border border-dashed py-8 text-center text-sm text-muted-foreground">
            Nenhum critério cadastrado nesta matéria.
          </p>
        ) : (
          <div className="min-w-0 space-y-2">
            <Table
              className="min-w-max border-separate border-spacing-0 [&_td]:border-b [&_th]:border-b"
              containerClassName="max-h-[62vh] min-w-0 rounded-md border"
            >
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 top-0 z-30 max-w-[40vw] min-w-[280px] border-r bg-background">
                      Critério
                    </TableHead>
                    {canEdit && (
                      <TableHead className="sticky top-0 z-20 min-w-[128px] border-r bg-background text-center">
                        Ações
                      </TableHead>
                    )}
                    {students.map((student) => (
                      <TableHead
                        key={student.student_id}
                        className="sticky top-0 z-20 min-w-[92px] bg-background px-2 text-center align-bottom"
                      >
                        <div className="text-[11px] font-normal text-muted-foreground">
                          {student.roll_number ?? "—"}
                        </div>
                        <div
                          className="mx-auto max-w-[92px] truncate text-xs"
                          title={student.full_name}
                        >
                          {student.full_name}
                        </div>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {capabilityGroups.map(([capabilityId, group]) => (
                    <Fragment key={capabilityId}>
                      <TableRow className="bg-muted">
                        <TableCell
                          colSpan={students.length + 1 + (canEdit ? 1 : 0)}
                          className="sticky left-0 z-10 max-w-[40vw] border-r bg-muted py-2 text-xs font-semibold"
                        >
                          <div className="flex max-w-[40vw] items-center gap-1 break-words">
                            <Badge variant="outline" className="shrink-0">
                              {CAP_KIND_LABEL[group[0].capability_kind] ??
                                group[0].capability_kind}
                            </Badge>
                            <span className="min-w-0">{group[0].capability_description}</span>
                          </div>
                        </TableCell>
                      </TableRow>
                      {group.map((criterion) => (
                        <TableRow key={criterion.criterion_id}>
                          <TableCell className="sticky left-0 z-10 max-w-[40vw] min-w-[280px] border-r bg-background align-top">
                            <div className="min-w-0 max-w-[40vw] space-y-1">
                              <Badge
                                variant={
                                  criterion.criterion_kind === "critico" ? "default" : "secondary"
                                }
                              >
                                {criterion.criterion_kind === "critico" ? "Crítico" : "Desejável"}
                              </Badge>
                              <p className="break-words text-sm">
                                {criterion.criterion_description}
                              </p>
                            </div>
                          </TableCell>
                          {canEdit && (
                            <TableCell className="border-r bg-background text-center">
                              <div className="flex justify-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => setRow(criterion.criterion_id, true)}
                                >
                                  Todos
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => setRow(criterion.criterion_id, false)}
                                >
                                  Nenhum
                                </Button>
                              </div>
                            </TableCell>
                          )}
                          {students.map((student) => {
                            const key = keyOf(criterion.criterion_id, student.student_id);
                            const assessed = assessedKeys.has(key);

                            return (
                              <TableCell key={student.student_id} className="px-2 text-center">
                                <Checkbox
                                  checked={values.get(key) ?? false}
                                  disabled={!canEdit}
                                  onCheckedChange={() =>
                                    toggle(criterion.criterion_id, student.student_id)
                                  }
                                  title={
                                    assessed
                                      ? `Avaliado: ${student.full_name}`
                                      : `Ainda não avaliado: ${student.full_name}`
                                  }
                                />
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            {touched.size > 0 && (
              <p className="text-xs text-muted-foreground">
                {touched.size} marcação(ões) alterada(s) ainda não salva(s).
              </p>
            )}
          </div>
        )}

      </DialogContent>
    </Dialog>
  );
};

export default GradeByCriterion;
