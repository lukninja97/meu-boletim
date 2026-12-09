import { useEffect, useState } from "react";
import { Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

type Mode = "all" | "any" | "range";

interface GradeLevel {
  id: string;
  subject_id: string;
  level: number;
  grade: number;
  description: string;
  critical_mode: Mode;
  critical_min: number;
  critical_max: number | null;
  desirable_mode: Mode;
  desirable_min: number;
  desirable_max: number | null;
}

interface Draft {
  level: string;
  grade: string;
  description: string;
  critical_mode: Mode;
  critical_min: string;
  critical_max: string;
  desirable_mode: Mode;
  desirable_min: string;
  desirable_max: string;
}

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "any", label: "Não exige" },
  { value: "range", label: "Faixa" },
];

const conditionText = (mode: Mode, min: number, max: number | null) => {
  if (mode === "all") return "Todos";
  if (mode === "any") return "—";
  if (max === null) return `${min} ou mais`;
  if (min === max) return String(min);
  return `${min} a ${max}`;
};

const emptyDraft = (level: number): Draft => ({
  level: String(level),
  grade: "",
  description: "",
  critical_mode: "all",
  critical_min: "0",
  critical_max: "",
  desirable_mode: "range",
  desirable_min: "0",
  desirable_max: "",
});

const draftFrom = (row: GradeLevel): Draft => ({
  level: String(row.level),
  grade: String(row.grade),
  description: row.description,
  critical_mode: row.critical_mode,
  critical_min: String(row.critical_min),
  critical_max: row.critical_max === null ? "" : String(row.critical_max),
  desirable_mode: row.desirable_mode,
  desirable_min: String(row.desirable_min),
  desirable_max: row.desirable_max === null ? "" : String(row.desirable_max),
});

const EXAMPLE_LEVELS: Omit<GradeLevel, "id" | "subject_id">[] = [
  {
    level: 10,
    grade: 100,
    description: "Atingiu todos os critérios críticos e todos os desejáveis",
    critical_mode: "all",
    critical_min: 0,
    critical_max: null,
    desirable_mode: "all",
    desirable_min: 0,
    desirable_max: null,
  },
  {
    level: 9,
    grade: 90,
    description: "Atingiu todos os critérios críticos e de 8 a 9 desejáveis",
    critical_mode: "all",
    critical_min: 0,
    critical_max: null,
    desirable_mode: "range",
    desirable_min: 8,
    desirable_max: 9,
  },
  {
    level: 8,
    grade: 80,
    description: "Atingiu todos os critérios críticos e de 5 a 7 desejáveis",
    critical_mode: "all",
    critical_min: 0,
    critical_max: null,
    desirable_mode: "range",
    desirable_min: 5,
    desirable_max: 7,
  },
  {
    level: 7,
    grade: 70,
    description: "Atingiu todos os critérios críticos e de 3 a 4 desejáveis",
    critical_mode: "all",
    critical_min: 0,
    critical_max: null,
    desirable_mode: "range",
    desirable_min: 3,
    desirable_max: 4,
  },
  {
    level: 6,
    grade: 60,
    description: "Atingiu todos os critérios críticos e de 1 a 2 desejáveis",
    critical_mode: "all",
    critical_min: 0,
    critical_max: null,
    desirable_mode: "range",
    desirable_min: 1,
    desirable_max: 2,
  },
  {
    level: 5,
    grade: 50,
    description: "Atingiu todos os critérios críticos e 0 desejáveis",
    critical_mode: "all",
    critical_min: 0,
    critical_max: null,
    desirable_mode: "range",
    desirable_min: 0,
    desirable_max: 0,
  },
  {
    level: 4,
    grade: 40,
    description: "Atingiu de 9 a 11 critérios críticos",
    critical_mode: "range",
    critical_min: 9,
    critical_max: 11,
    desirable_mode: "any",
    desirable_min: 0,
    desirable_max: null,
  },
  {
    level: 3,
    grade: 30,
    description: "Atingiu de 5 a 8 critérios críticos",
    critical_mode: "range",
    critical_min: 5,
    critical_max: 8,
    desirable_mode: "any",
    desirable_min: 0,
    desirable_max: null,
  },
  {
    level: 2,
    grade: 20,
    description: "Atingiu de 1 a 4 critérios críticos",
    critical_mode: "range",
    critical_min: 1,
    critical_max: 4,
    desirable_mode: "any",
    desirable_min: 0,
    desirable_max: null,
  },
  {
    level: 1,
    grade: 10,
    description: "Atingiu 0 critérios críticos",
    critical_mode: "range",
    critical_min: 0,
    critical_max: 0,
    desirable_mode: "any",
    desirable_min: 0,
    desirable_max: null,
  },
];

interface GradeRulesProps {
  subjectId: string;
  canEdit: boolean;
  onChanged?: () => void;
}

/**
 * Tabela de Níveis de Desempenho da matéria: cada nível define uma faixa de
 * critérios críticos/desejáveis e a nota correspondente. Sem níveis, a nota
 * continua sendo a porcentagem de capacidades atingidas.
 */
const GradeRules = ({ subjectId, canEdit, onChanged }: GradeRulesProps) => {
  const [rows, setRows] = useState<GradeLevel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Draft>(emptyDraft(1));

  const load = async () => {
    const { data, error } = await supabase
      .from("subject_grade_levels")
      .select(
        "id, subject_id, level, grade, description, critical_mode, critical_min, critical_max, desirable_mode, desirable_min, desirable_max"
      )
      .eq("subject_id", subjectId)
      .order("level", { ascending: false });

    if (error) {
      toast({
        title: "Erro ao carregar as regras de nota",
        description: error.message,
        variant: "destructive",
      });
      setRows([]);
    } else {
      setRows((data as GradeLevel[] | null) || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    setRows([]);
    setLoading(true);
    setFormOpen(false);
    setEditingId(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectId]);

  const openAdd = () => {
    const nextLevel = rows.reduce((max, row) => Math.max(max, row.level), 0) + 1;
    setEditingId(null);
    setForm(emptyDraft(nextLevel));
    setFormOpen(true);
  };

  const openEdit = (row: GradeLevel) => {
    setEditingId(row.id);
    setForm(draftFrom(row));
    setFormOpen(true);
  };

  const parseIntOr = (value: string, fallback: number) => {
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? fallback : parsed;
  };

  const save = async () => {
    const level = parseIntOr(form.level, 0);
    const grade = parseIntOr(form.grade, -1);

    if (level <= 0) {
      toast({ title: "Informe um nível maior que zero", variant: "destructive" });
      return;
    }
    if (grade < 0 || grade > 100) {
      toast({ title: "Informe uma nota entre 0 e 100", variant: "destructive" });
      return;
    }

    const criticalMin = form.critical_mode === "range" ? parseIntOr(form.critical_min, 0) : 0;
    const criticalMax =
      form.critical_mode === "range" && form.critical_max.trim() !== ""
        ? parseIntOr(form.critical_max, 0)
        : null;
    const desirableMin = form.desirable_mode === "range" ? parseIntOr(form.desirable_min, 0) : 0;
    const desirableMax =
      form.desirable_mode === "range" && form.desirable_max.trim() !== ""
        ? parseIntOr(form.desirable_max, 0)
        : null;

    if (criticalMin < 0 || desirableMin < 0) {
      toast({ title: "Os mínimos não podem ser negativos", variant: "destructive" });
      return;
    }
    if (criticalMax !== null && criticalMax < criticalMin) {
      toast({ title: "O máximo de críticos deve ser maior ou igual ao mínimo", variant: "destructive" });
      return;
    }
    if (desirableMax !== null && desirableMax < desirableMin) {
      toast({
        title: "O máximo de desejáveis deve ser maior ou igual ao mínimo",
        variant: "destructive",
      });
      return;
    }

    const payload = {
      subject_id: subjectId,
      level,
      grade,
      description: form.description.trim(),
      critical_mode: form.critical_mode,
      critical_min: criticalMin,
      critical_max: criticalMax,
      desirable_mode: form.desirable_mode,
      desirable_min: desirableMin,
      desirable_max: desirableMax,
    };

    setSaving(true);
    const { error } = editingId
      ? await supabase.from("subject_grade_levels").update(payload).eq("id", editingId)
      : await supabase.from("subject_grade_levels").insert(payload);
    setSaving(false);

    if (error) {
      toast({
        title: "Erro ao salvar a regra",
        description:
          error.code === "23505"
            ? "Já existe um nível com esse número nesta matéria."
            : error.message,
        variant: "destructive",
      });
      return;
    }

    setFormOpen(false);
    setEditingId(null);
    await load();
    onChanged?.();
  };

  const remove = async (row: GradeLevel) => {
    if (!confirm(`Excluir o nível ${row.level} (nota ${row.grade})?`)) return;

    const { error } = await supabase.from("subject_grade_levels").delete().eq("id", row.id);
    if (error) {
      toast({
        title: "Erro ao excluir a regra",
        description: error.message,
        variant: "destructive",
      });
      return;
    }
    await load();
    onChanged?.();
  };

  const useExample = async () => {
    if (rows.length > 0 && !confirm("Substituir as regras atuais pela tabela de exemplo?")) {
      return;
    }

    setSaving(true);
    if (rows.length > 0) {
      const { error } = await supabase
        .from("subject_grade_levels")
        .delete()
        .eq("subject_id", subjectId);
      if (error) {
        setSaving(false);
        toast({
          title: "Erro ao limpar as regras",
          description: error.message,
          variant: "destructive",
        });
        return;
      }
    }

    const { error } = await supabase
      .from("subject_grade_levels")
      .insert(EXAMPLE_LEVELS.map((row) => ({ ...row, subject_id: subjectId })));
    setSaving(false);

    if (error) {
      toast({
        title: "Erro ao criar a tabela de exemplo",
        description: error.message,
        variant: "destructive",
      });
      return;
    }

    toast({ title: "Tabela de exemplo criada", description: "Ajuste os níveis conforme a matéria." });
    await load();
    onChanged?.();
  };

  if (loading) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Carregando...</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          A nota é definida pelo nível de maior número que casar com os critérios atingidos pelo
          aluno. Sem níveis cadastrados, vale a porcentagem de capacidades atingidas.
        </p>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {rows.length === 0 && (
              <Button variant="outline" size="sm" onClick={useExample} disabled={saving}>
                <Sparkles className="mr-2 h-4 w-4" /> Usar tabela de exemplo
              </Button>
            )}
            <Button size="sm" onClick={openAdd} disabled={saving}>
              <Plus className="mr-2 h-4 w-4" /> Adicionar nível
            </Button>
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed py-8 text-center text-sm text-muted-foreground">
          Nenhuma regra cadastrada. A nota da matéria usa a fórmula por capacidades atingidas.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16 text-center">Nível</TableHead>
                <TableHead className="w-16 text-center">Nota</TableHead>
                <TableHead>Críticos</TableHead>
                <TableHead>Desejáveis</TableHead>
                <TableHead>Descrição</TableHead>
                {canEdit && <TableHead className="text-right">Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="text-center">
                    <Badge variant="outline">{row.level}</Badge>
                  </TableCell>
                  <TableCell className="text-center font-semibold">{row.grade}</TableCell>
                  <TableCell className="text-sm">
                    {conditionText(row.critical_mode, row.critical_min, row.critical_max)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {conditionText(row.desirable_mode, row.desirable_min, row.desirable_max)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {row.description || "—"}
                  </TableCell>
                  {canEdit && (
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Editar nível"
                        onClick={() => openEdit(row)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Excluir nível"
                        onClick={() => remove(row)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar nível" : "Adicionar nível"}</DialogTitle>
            <DialogDescription>
              Defina quando o nível é alcançado e a nota correspondente.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="rule-level">Nível</Label>
                <Input
                  id="rule-level"
                  type="number"
                  min={1}
                  value={form.level}
                  onChange={(e) => setForm({ ...form, level: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rule-grade">Nota</Label>
                <Input
                  id="rule-grade"
                  type="number"
                  min={0}
                  max={100}
                  value={form.grade}
                  onChange={(e) => setForm({ ...form, grade: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="rule-description">Descrição</Label>
              <Input
                id="rule-description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Ex.: Atingiu todos os críticos e de 5 a 7 desejáveis"
              />
            </div>

            <div className="space-y-2 rounded-md border p-3">
              <Label>Critérios críticos</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={form.critical_mode}
                onChange={(e) => setForm({ ...form, critical_mode: e.target.value as Mode })}
              >
                {MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {form.critical_mode === "range" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="rule-critical-min" className="text-xs">
                      Mínimo
                    </Label>
                    <Input
                      id="rule-critical-min"
                      type="number"
                      min={0}
                      value={form.critical_min}
                      onChange={(e) => setForm({ ...form, critical_min: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rule-critical-max" className="text-xs">
                      Máximo (vazio = sem teto)
                    </Label>
                    <Input
                      id="rule-critical-max"
                      type="number"
                      min={0}
                      value={form.critical_max}
                      onChange={(e) => setForm({ ...form, critical_max: e.target.value })}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-md border p-3">
              <Label>Critérios desejáveis</Label>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={form.desirable_mode}
                onChange={(e) => setForm({ ...form, desirable_mode: e.target.value as Mode })}
              >
                {MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {form.desirable_mode === "range" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="rule-desirable-min" className="text-xs">
                      Mínimo
                    </Label>
                    <Input
                      id="rule-desirable-min"
                      type="number"
                      min={0}
                      value={form.desirable_min}
                      onChange={(e) => setForm({ ...form, desirable_min: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rule-desirable-max" className="text-xs">
                      Máximo (vazio = sem teto)
                    </Label>
                    <Input
                      id="rule-desirable-max"
                      type="number"
                      min={0}
                      value={form.desirable_max}
                      onChange={(e) => setForm({ ...form, desirable_max: e.target.value })}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Salvando..." : "Salvar nível"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default GradeRules;
