import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ClipboardCheck, ListChecks, RefreshCw, Save, SlidersHorizontal, Sparkles, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SubjectCriteriaPanel, type SubjectCriteriaPanelHandle } from "@/components/CapabilityCriteria";
import GradeRules from "@/components/GradeRules";
import GradeByCriterion from "@/components/GradeByCriterion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import type { SubjectProgress } from "@/hooks/use-class-details";

interface SummaryRow {
  student_id: string;
  full_name: string;
  roll_number: number | null;
  capabilities_total: number;
  capabilities_attained: number;
  criteria_total: number;
  criteria_met: number;
  critical_total: number;
  critical_met: number;
  desirable_total: number;
  desirable_met: number;
  assessed: boolean;
  performance_level: number | null;
  grade: number | null;
}

interface DetailRow {
  capability_id: string;
  capability_kind: string;
  capability_position: number;
  capability_description: string;
  criterion_id: string;
  criterion_kind: "desejavel" | "critico";
  criterion_position: number;
  criterion_description: string;
  met: boolean;
  assessed: boolean;
  capability_attained: boolean;
  min_desirable_percent: number;
}

type RuleMode = "all" | "any" | "range";

interface GradeRuleRow {
  level: number;
  grade: number;
  description: string;
  critical_mode: RuleMode;
  critical_min: number;
  critical_max: number | null;
  desirable_mode: RuleMode;
  desirable_min: number;
  desirable_max: number | null;
}

interface CriteriaMeta {
  capabilities: number;
  criteria: number;
  pending: number;
}

const CAP_KIND_LABEL: Record<string, string> = {
  basica: "Básica",
  tecnica: "Técnica",
  socioemocional: "Socioemocional",
};

const gradeClass = (grade: number) =>
  grade >= 50 ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800";

const PASSING_GRADE = 50;

interface CriteriaAssessmentProps {
  subjects: SubjectProgress[];
  editableSubjectIds: Set<string>;
  onGradesChanged: () => void | Promise<void>;
}

const CriteriaAssessment = ({
  subjects,
  editableSubjectIds,
  onGradesChanged,
}: CriteriaAssessmentProps) => {
  const [selectedId, setSelectedId] = useState("");
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [meta, setMeta] = useState<CriteriaMeta>({ capabilities: 0, criteria: 0, pending: 0 });
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [dialogStudent, setDialogStudent] = useState<SummaryRow | null>(null);
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const criteriaPanelRef = useRef<SubjectCriteriaPanelHandle>(null);
  const [criteriaSaving, setCriteriaSaving] = useState(false);

  useEffect(() => {
    if (!subjects.length) {
      setSelectedId("");
      return;
    }
    if (!selectedId || !subjects.some((s) => s.classSubjectId === selectedId)) {
      const preferred =
        subjects.find((s) => editableSubjectIds.has(s.classSubjectId)) ?? subjects[0];
      setSelectedId(preferred.classSubjectId);
    }
  }, [subjects, editableSubjectIds, selectedId]);

  useEffect(() => {
    const subject = subjects.find((s) => s.classSubjectId === selectedId);
    if (!subject) {
      setSummary([]);
      setMeta({ capabilities: 0, criteria: 0, pending: 0 });
      return;
    }

    let cancelled = false;
    setLoading(true);

    (async () => {
      const [statusRes, summaryRes] = await Promise.all([
        supabase
          .from("subject_criteria_status")
          .select("capabilities, criteria, pending")
          .eq("subject_id", subject.subjectId)
          .maybeSingle(),
        supabase.rpc("class_criteria_summary", { p_class_subject_id: subject.classSubjectId }),
      ]);

      if (cancelled) return;

      if (statusRes.error) {
        toast({
          title: "Erro ao carregar os critérios",
          description: statusRes.error.message,
          variant: "destructive",
        });
      } else {
        setMeta(
          (statusRes.data as CriteriaMeta | null) ?? {
            capabilities: 0,
            criteria: 0,
            pending: 0,
          }
        );
      }

      if (summaryRes.error) {
        toast({
          title: "Erro ao carregar a avaliação",
          description: summaryRes.error.message,
          variant: "destructive",
        });
        setSummary([]);
      } else {
        setSummary((summaryRes.data as SummaryRow[] | null) || []);
      }

      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedId, subjects, refreshKey]);

  const selected = subjects.find((s) => s.classSubjectId === selectedId) ?? null;
  const canEdit = selected ? editableSubjectIds.has(selected.classSubjectId) : false;
  const hasCapabilities = meta.capabilities > 0;
  const ready = hasCapabilities && meta.pending === 0;

  const generate = async () => {
    if (!selected || !ready) return;
    setGenerating(true);
    const { data, error } = await supabase.rpc("generate_grades_from_criteria", {
      p_class_subject_id: selected.classSubjectId,
    });
    setGenerating(false);

    if (error) {
      toast({
        title: "Erro ao gerar as notas",
        description: error.message,
        variant: "destructive",
      });
      return;
    }

    const result = data as { students?: number; average?: number } | null;
    toast({
      title: "Notas geradas",
      description: `${result?.students ?? 0} aluno(s) avaliado(s) · média ${
        result?.average ?? 0
      }.`,
    });
    await onGradesChanged();
  };

  const closeCriteria = async () => {
    if (criteriaSaving) return;
    setCriteriaSaving(true);
    const saved = await criteriaPanelRef.current?.save();
    setCriteriaSaving(false);
    if (saved === false) return;
    setCriteriaOpen(false);
  };

  if (!subjects.length) {
    return (
      <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
        Nenhuma matéria vinculada a esta turma neste semestre.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-md space-y-1">
          <Label htmlFor="criteria-subject">Matéria</Label>
          <select
            id="criteria-subject"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {subjects.map((subject) => (
              <option key={subject.classSubjectId} value={subject.classSubjectId}>
                {subject.code} — {subject.name}
                {editableSubjectIds.has(subject.classSubjectId) ? "" : " (somente leitura)"}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={loading}
          >
            <RefreshCw className="mr-2 h-4 w-4" /> Atualizar
          </Button>
          {canEdit && (
            <Button variant="outline" size="sm" onClick={() => setCriteriaOpen(true)}>
              <ListChecks className="mr-2 h-4 w-4" />
              {hasCapabilities ? "Editar critérios" : "Cadastrar capacidades"}
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="sm" onClick={() => setRulesOpen(true)}>
              <SlidersHorizontal className="mr-2 h-4 w-4" /> Regras de nota
            </Button>
          )}
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMatrixOpen(true)}
              disabled={!ready || loading}
            >
              <Table2 className="mr-2 h-4 w-4" /> Avaliar por critério
            </Button>
          )}
          {canEdit && (
            <Button size="sm" onClick={generate} disabled={!ready || generating || loading}>
              <Sparkles className="mr-2 h-4 w-4" />
              {generating ? "Gerando..." : "Gerar notas"}
            </Button>
          )}
        </div>
      </div>

      {!hasCapabilities ? (
        <div className="flex flex-wrap items-center justify-center gap-3 rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
          <span>
            Esta matéria ainda não tem capacidades/critérios.
            {canEdit
              ? " Cadastre as capacidades e os critérios para liberar a avaliação."
              : " O professor da matéria ou a coordenação precisa cadastrá-los."}
          </span>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => setCriteriaOpen(true)}>
              <ListChecks className="mr-2 h-4 w-4" /> Cadastrar capacidades
            </Button>
          )}
        </div>
      ) : meta.pending > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <span>
            <strong>{meta.pending}</strong>{" "}
            {meta.pending === 1 ? "capacidade está sem critério" : "capacidades estão sem critério"}.
            {canEdit
              ? " Cadastre os critérios para liberar a avaliação e a geração de notas."
              : " O professor da matéria ou a coordenação precisa completar os critérios."}
          </span>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => setCriteriaOpen(true)}>
              <ListChecks className="mr-2 h-4 w-4" /> Cadastrar critérios
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>
            {meta.capabilities} capacidade{meta.capabilities === 1 ? "" : "s"} ·{" "}
            {meta.criteria} critério{meta.criteria === 1 ? "" : "s"}
          </span>
          {!canEdit && <Badge variant="outline">Somente leitura</Badge>}
        </div>
      )}

      {ready && (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center">Nº</TableHead>
                <TableHead>Aluno</TableHead>
                <TableHead className="text-center">Capacidades</TableHead>
                <TableHead className="text-center">Críticos</TableHead>
                <TableHead className="text-center">Desejáveis</TableHead>
                <TableHead className="text-center">Nível</TableHead>
                <TableHead className="text-center">Nota</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.map((student) => {
                const evaluated = student.assessed;
                const grade = evaluated ? student.grade : null;
                return (
                  <TableRow key={student.student_id}>
                    <TableCell className="text-center text-sm text-muted-foreground">
                      {student.roll_number ?? "—"}
                    </TableCell>
                    <TableCell className="font-medium">{student.full_name}</TableCell>
                    <TableCell className="text-center">
                      {student.capabilities_attained}/{student.capabilities_total}
                    </TableCell>
                    <TableCell className="text-center">
                      {student.critical_met}/{student.critical_total}
                    </TableCell>
                    <TableCell className="text-center">
                      {student.desirable_met}/{student.desirable_total}
                    </TableCell>
                    <TableCell className="text-center">
                      {student.performance_level === null ? (
                        <span className="text-sm text-muted-foreground">—</span>
                      ) : (
                        <Badge variant="outline">{student.performance_level}</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      {grade === null ? (
                        <span className="text-sm text-muted-foreground">—</span>
                      ) : (
                        <span
                          className={`inline-flex min-w-12 justify-center rounded-lg px-2 py-1 text-sm font-bold ${gradeClass(
                            grade
                          )}`}
                        >
                          {grade}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {evaluated && grade !== null ? (
                        <Badge variant="secondary" className={gradeClass(grade)}>
                          {grade >= PASSING_GRADE ? "Aprovado" : "Desaprovado"}
                        </Badge>
                      ) : evaluated ? (
                        <Badge variant="outline">Sem nota</Badge>
                      ) : (
                        <Badge variant="outline">Sem avaliação</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDialogStudent(student)}
                        title={canEdit ? "Avaliar critérios" : "Ver critérios"}
                      >
                        {canEdit ? (
                          <>
                            <ClipboardCheck className="mr-2 h-4 w-4" /> Avaliar
                          </>
                        ) : (
                          "Ver"
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {summary.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="text-center text-sm text-muted-foreground">
                    Nenhum aluno ativo nesta turma.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {selected && (
        <Dialog
          open={criteriaOpen}
          onOpenChange={(open) => {
            if (open) {
              setCriteriaOpen(true);
            } else {
              void closeCriteria();
            }
          }}
        >
          <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Critérios da matéria</DialogTitle>
              <DialogDescription>
                {selected.code} — {selected.name}. Os critérios valem para todas as turmas desta
                matéria.
              </DialogDescription>
            </DialogHeader>
            <SubjectCriteriaPanel
              ref={criteriaPanelRef}
              subjectId={selected.subjectId}
              onChanged={() => setRefreshKey((value) => value + 1)}
            />
            <DialogFooter>
              <Button
                variant="ghost"
                onClick={() => void closeCriteria()}
                disabled={criteriaSaving}
              >
                {criteriaSaving ? "Salvando..." : "Salvar e fechar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {selected && (
        <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
          <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Regras de nota</DialogTitle>
              <DialogDescription>
                {selected.code} — {selected.name}
              </DialogDescription>
            </DialogHeader>
            <GradeRules
              subjectId={selected.subjectId}
              canEdit={canEdit}
              onChanged={() => setRefreshKey((value) => value + 1)}
            />
            <DialogFooter>
              <Button variant="ghost" onClick={() => setRulesOpen(false)}>
                Fechar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {selected && (
        <GradeByCriterion
          open={matrixOpen}
          onOpenChange={setMatrixOpen}
          classSubjectId={selected.classSubjectId}
          subjectCode={selected.code}
          subjectName={selected.name}
          students={summary}
          canEdit={canEdit}
          onSaved={async () => {
            await onGradesChanged();
            setRefreshKey((value) => value + 1);
          }}
        />
      )}

      {selected && (
        <CriteriaDialog
          open={!!dialogStudent}
          onOpenChange={(open) => {
            if (!open) setDialogStudent(null);
          }}
          classSubjectId={selected.classSubjectId}
          subjectId={selected.subjectId}
          subjectCode={selected.code}
          student={dialogStudent}
          canEdit={canEdit}
          onSaved={async () => {
            setDialogStudent(null);
            await onGradesChanged();
            setRefreshKey((value) => value + 1);
          }}
        />
      )}
    </div>
  );
};

interface CriteriaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classSubjectId: string;
  subjectId: string;
  subjectCode: string;
  student: SummaryRow | null;
  canEdit: boolean;
  onSaved: () => void | Promise<void>;
}

const CriteriaDialog = ({
  open,
  onOpenChange,
  classSubjectId,
  subjectId,
  subjectCode,
  student,
  canEdit,
  onSaved,
}: CriteriaDialogProps) => {
  const [rows, setRows] = useState<DetailRow[]>([]);
  const [rules, setRules] = useState<GradeRuleRow[]>([]);
  const [met, setMet] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !student) return;

    let cancelled = false;
    setLoading(true);
    setRows([]);
    setRules([]);
    setMet(new Set());

    (async () => {
      const [detailRes, rulesRes] = await Promise.all([
        supabase.rpc("student_criteria_detail", {
          p_class_subject_id: classSubjectId,
          p_student_id: student.student_id,
        }),
        supabase
          .from("subject_grade_levels")
          .select(
            "level, grade, description, critical_mode, critical_min, critical_max, desirable_mode, desirable_min, desirable_max"
          )
          .eq("subject_id", subjectId)
          .order("level", { ascending: false }),
      ]);

      if (cancelled) return;

      if (detailRes.error) {
        toast({
          title: "Erro ao carregar os critérios do aluno",
          description: detailRes.error.message,
          variant: "destructive",
        });
        setLoading(false);
        return;
      }

      if (rulesRes.error) {
        toast({
          title: "Erro ao carregar as regras de nota",
          description: rulesRes.error.message,
          variant: "destructive",
        });
      }

      const list = (detailRes.data as DetailRow[] | null) || [];
      const anyAssessed = list.some((row) => row.assessed);
      const initialMet = anyAssessed
        ? list.filter((row) => row.met)
        : list.filter((row) => row.criterion_kind === "critico");

      setRows(list);
      setRules((rulesRes.data as GradeRuleRow[] | null) || []);
      setMet(new Set(initialMet.map((row) => row.criterion_id)));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, classSubjectId, subjectId, student]);

  const threshold = rows[0]?.min_desirable_percent ?? 60;

  const groups = useMemo(() => {
    const map = new Map<string, { capability: DetailRow; criteria: DetailRow[] }>();
    rows.forEach((row) => {
      const group = map.get(row.capability_id) ?? { capability: row, criteria: [] };
      group.criteria.push(row);
      map.set(row.capability_id, group);
    });
    return Array.from(map.values());
  }, [rows]);

  const attained = (criteria: DetailRow[]) => {
    const critical = criteria.filter((c) => c.criterion_kind === "critico");
    const desirable = criteria.filter((c) => c.criterion_kind === "desejavel");
    const criticalMet = critical.filter((c) => met.has(c.criterion_id)).length;
    const desirableMet = desirable.filter((c) => met.has(c.criterion_id)).length;
    return (
      criticalMet === critical.length &&
      (desirable.length === 0 || desirableMet * 100 >= desirable.length * threshold)
    );
  };

  const attainedGroups = groups.filter((group) => attained(group.criteria)).length;

  const matchesMode = (
    mode: RuleMode,
    value: number,
    total: number,
    min: number,
    max: number | null
  ) => {
    if (mode === "any") return true;
    if (mode === "all") return value === total;
    return value >= min && (max === null || value <= max);
  };

  const criticalRows = rows.filter((row) => row.criterion_kind === "critico");
  const desirableRows = rows.filter((row) => row.criterion_kind === "desejavel");
  const criticalMet = criticalRows.filter((row) => met.has(row.criterion_id)).length;
  const desirableMet = desirableRows.filter((row) => met.has(row.criterion_id)).length;

  const matchedRule =
    rules.find(
      (rule) =>
        matchesMode(
          rule.critical_mode,
          criticalMet,
          criticalRows.length,
          rule.critical_min,
          rule.critical_max
        ) &&
        matchesMode(
          rule.desirable_mode,
          desirableMet,
          desirableRows.length,
          rule.desirable_min,
          rule.desirable_max
        )
    ) ?? null;

  const fallbackGrade = groups.length ? Math.round((100 * attainedGroups) / groups.length) : 0;
  const gradePreview = matchedRule ? matchedRule.grade : fallbackGrade;
  const levelPreview = matchedRule ? matchedRule.level : null;

  const toggle = (criterionId: string) => {
    if (!canEdit) return;
    setMet((prev) => {
      const next = new Set(prev);
      if (next.has(criterionId)) {
        next.delete(criterionId);
      } else {
        next.add(criterionId);
      }
      return next;
    });
  };

  const save = async () => {
    if (!student) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("save_criterion_assessments", {
      p_class_subject_id: classSubjectId,
      p_student_id: student.student_id,
      p_met_criterion_ids: Array.from(met),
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

    const result = data as {
      grade?: number;
      level?: number | null;
      capabilities_attained?: number;
      capabilities_total?: number;
    } | null;

    toast({
      title: "Avaliação salva",
      description: `Nota ${result?.grade ?? 0}${
        result?.level != null ? ` · Nível ${result.level}` : ""
      } · ${result?.capabilities_attained ?? 0}/${
        result?.capabilities_total ?? 0
      } capacidades atingidas.`,
    });
    await onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Avaliar critérios</DialogTitle>
          <DialogDescription>
            {student?.full_name ?? "Aluno"} · {subjectCode}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Carregando...</p>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Nenhum critério encontrado para esta matéria.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 p-3 text-sm">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Nota prevista: <strong>{gradePreview}</strong>
                {levelPreview !== null && (
                  <>
                    {" "}· Nível <strong>{levelPreview}</strong>
                  </>
                )}{" "}
                · {attainedGroups}/{groups.length} capacidades
              </span>
              {canEdit && (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setMet(new Set(rows.map((row) => row.criterion_id)))}
                  >
                    Marcar todos
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setMet(new Set())}>
                    Limpar
                  </Button>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Para atingir a capacidade: todos os critérios críticos e pelo menos{" "}
              <strong>{threshold}%</strong> dos desejáveis.
              {matchedRule && (
                <>
                  {" "}A nota segue a tabela de níveis:{" "}
                  <strong>
                    Nível {matchedRule.level} (nota {matchedRule.grade})
                  </strong>
                  {matchedRule.description ? ` — ${matchedRule.description}` : ""}.
                </>
              )}
            </p>
            {!rows.some((row) => row.assessed) && (
              <p className="text-xs text-muted-foreground">
                Os critérios <strong>Críticos</strong> já começam marcados. Desmarque os que o
                aluno não atingiu.
              </p>
            )}

            <div className="space-y-3">
              {groups.map((group) => {
                const ok = attained(group.criteria);
                return (
                  <div key={group.capability.capability_id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline">
                            {CAP_KIND_LABEL[group.capability.capability_kind] ??
                              group.capability.capability_kind}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            #{group.capability.capability_position}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-medium">
                          {group.capability.capability_description}
                        </p>
                      </div>
                      <Badge
                        variant={ok ? "secondary" : "outline"}
                        className={ok ? "bg-green-100 text-green-800" : undefined}
                      >
                        {ok ? "Atingida" : "Não atingida"}
                      </Badge>
                    </div>

                    <ul className="mt-2 space-y-1">
                      {group.criteria.map((criterion) => (
                        <li key={criterion.criterion_id}>
                          <label
                            htmlFor={`crit-${criterion.criterion_id}`}
                            className={`flex items-start gap-2 text-sm ${
                              canEdit ? "cursor-pointer" : "cursor-default"
                            }`}
                          >
                            <Checkbox
                              id={`crit-${criterion.criterion_id}`}
                              className="mt-0.5"
                              checked={met.has(criterion.criterion_id)}
                              onCheckedChange={() => toggle(criterion.criterion_id)}
                              disabled={!canEdit}
                            />
                            <Badge
                              variant={
                                criterion.criterion_kind === "critico" ? "destructive" : "outline"
                              }
                              className="mt-0.5 shrink-0"
                            >
                              {criterion.criterion_kind === "critico" ? "Crítico" : "Desejável"}
                            </Badge>
                            <span className="flex-1">{criterion.criterion_description}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          {canEdit && (
            <Button onClick={save} disabled={saving || loading || rows.length === 0}>
              <Save className="mr-2 h-4 w-4" />
              {saving ? "Salvando..." : "Salvar avaliação"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default CriteriaAssessment;
