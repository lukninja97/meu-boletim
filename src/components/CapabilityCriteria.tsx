import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

export type CriterionKind = "desejavel" | "critico";

export interface Criterion {
  id: string;
  capability_id: string;
  kind: CriterionKind;
  position: number;
  description: string;
}

export const CRITERION_LABEL: Record<CriterionKind, string> = {
  desejavel: "Desejável",
  critico: "Crítico",
};

const KIND_ORDER: CriterionKind[] = ["desejavel", "critico"];

const sortCriteria = (list: Criterion[]) =>
  [...list].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.position - b.position
  );

const nextPosition = (list: Criterion[], kind: CriterionKind) =>
  list.filter((c) => c.kind === kind).reduce((max, c) => Math.max(max, c.position), 0) + 1;

interface CapabilityCriteriaProps {
  capabilityId: string;
  /** Avisa a tela para atualizar os contadores de pendência. */
  onChanged?: () => void;
}

/**
 * Critérios de uma capacidade. Cada critério é Desejável ou Crítico; o Crítico
 * é obrigatório para a capacidade ser atingida.
 */
export function CapabilityCriteria({ capabilityId, onChanged }: CapabilityCriteriaProps) {
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<CriterionKind>("desejavel");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDescription, setEditDescription] = useState("");
  const [editKind, setEditKind] = useState<CriterionKind>("desejavel");

  const load = async () => {
    const { data, error } = await supabase
      .from("capability_criteria")
      .select("id, capability_id, kind, position, description")
      .eq("capability_id", capabilityId)
      .order("kind")
      .order("position");

    if (error) {
      toast({
        title: "Erro ao carregar critérios",
        description: error.message,
        variant: "destructive",
      });
      setCriteria([]);
    } else {
      setCriteria(sortCriteria((data as Criterion[] | null) || []));
    }
    setLoading(false);
  };

  useEffect(() => {
    setLoading(true);
    setEditingId(null);
    setDescription("");
    setKind("desejavel");
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capabilityId]);

  const notify = () => {
    load();
    onChanged?.();
  };

  const addCriterion = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = description.trim();
    if (!text) return;

    setSaving(true);
    const { error } = await supabase.from("capability_criteria").insert({
      capability_id: capabilityId,
      kind,
      position: nextPosition(criteria, kind),
      description: text,
    });
    setSaving(false);

    if (error) {
      toast({
        title: "Erro ao adicionar critério",
        description: error.message,
        variant: "destructive",
      });
      return;
    }

    setDescription("");
    notify();
  };

  const startEdit = (criterion: Criterion) => {
    setEditingId(criterion.id);
    setEditDescription(criterion.description);
    setEditKind(criterion.kind);
  };

  const saveEdit = async (criterion: Criterion) => {
    const text = editDescription.trim();
    if (!text) return;

    const changedKind = editKind !== criterion.kind;
    const position = changedKind ? nextPosition(criteria, editKind) : criterion.position;

    setSaving(true);
    const { error } = await supabase
      .from("capability_criteria")
      .update({ description: text, kind: editKind, position })
      .eq("id", criterion.id);
    setSaving(false);

    if (error) {
      toast({
        title: "Erro ao salvar critério",
        description: error.message,
        variant: "destructive",
      });
      return;
    }

    setEditingId(null);
    notify();
  };

  const removeCriterion = async (criterion: Criterion) => {
    if (criteria.length <= 1) {
      toast({
        title: "A capacidade ficaria sem critério",
        description:
          "Cada capacidade precisa de pelo menos um critério. Edite o critério atual ou cadastre outro antes de excluir.",
        variant: "destructive",
      });
      return;
    }
    if (!confirm("Excluir este critério?")) return;

    const { error } = await supabase.from("capability_criteria").delete().eq("id", criterion.id);
    if (error) {
      toast({
        title: "Erro ao excluir critério",
        description: error.message,
        variant: "destructive",
      });
      return;
    }
    notify();
  };

  return (
    <div className="mt-2 space-y-2 rounded-md border bg-muted/30 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Critérios
        </span>
        {loading ? (
          <span className="text-xs text-muted-foreground">Carregando...</span>
        ) : criteria.length === 0 ? (
          <Badge variant="destructive">Sem critério</Badge>
        ) : (
          <Badge variant="secondary">
            {criteria.length} {criteria.length === 1 ? "critério" : "critérios"}
          </Badge>
        )}
      </div>

      {!loading && criteria.length === 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Cadastre pelo menos um critério. Sem isso, o lançamento de notas desta matéria fica
          bloqueado.
        </p>
      )}

      {criteria.length > 0 && (
        <ul className="space-y-1">
          {criteria.map((criterion) => (
            <li key={criterion.id} className="flex items-start gap-2 text-sm">
              {editingId === criterion.id ? (
                <>
                  <select
                    className="h-8 shrink-0 rounded-md border border-input bg-background px-2 text-xs"
                    value={editKind}
                    onChange={(e) => setEditKind(e.target.value as CriterionKind)}
                  >
                    {KIND_ORDER.map((value) => (
                      <option key={value} value={value}>
                        {CRITERION_LABEL[value]}
                      </option>
                    ))}
                  </select>
                  <Input
                    className="h-8 flex-1 text-sm"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0"
                    aria-label="Salvar critério"
                    disabled={saving || !editDescription.trim()}
                    onClick={() => saveEdit(criterion)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0"
                    aria-label="Cancelar edição"
                    onClick={() => setEditingId(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </>
              ) : (
                <>
                  <Badge
                    variant={criterion.kind === "critico" ? "destructive" : "outline"}
                    className="mt-0.5 shrink-0"
                  >
                    {CRITERION_LABEL[criterion.kind]}
                  </Badge>
                  <span className="flex-1">{criterion.description}</span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 shrink-0"
                    aria-label="Editar critério"
                    onClick={() => startEdit(criterion)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 shrink-0"
                    aria-label="Excluir critério"
                    disabled={criteria.length <= 1}
                    title={
                      criteria.length <= 1
                        ? "A capacidade precisa de pelo menos um critério"
                        : "Excluir critério"
                    }
                    onClick={() => removeCriterion(criterion)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={addCriterion} className="flex flex-wrap items-center gap-2">
        <Input
          className="h-8 min-w-40 flex-1 text-sm"
          placeholder="Novo critério (ex.: aplica a norma X)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <select
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          value={kind}
          onChange={(e) => setKind(e.target.value as CriterionKind)}
        >
          {KIND_ORDER.map((value) => (
            <option key={value} value={value}>
              {CRITERION_LABEL[value]}
            </option>
          ))}
        </select>
        <Button
          type="submit"
          size="sm"
          className="h-8"
          disabled={saving || !description.trim()}
        >
          <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar
        </Button>
      </form>
    </div>
  );
}
