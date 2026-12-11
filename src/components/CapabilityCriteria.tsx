import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import ImportTeachingPlanDialog from "@/components/ImportTeachingPlanDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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

// Todo critério novo nasce como Crítico; o professor muda para Desejável se
// quiser (o Crítico é o obrigatório para a capacidade ser atingida).
const DEFAULT_CRITERION_KIND: CriterionKind = "critico";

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
  /**
   * Modo controlado (rascunho): recebe a lista em memória e devolve as edições
   * via `onChange`, sem gravar no banco. Usado no modal de critérios, que salva
   * tudo de uma vez ao fechar.
   */
  criteria?: Criterion[];
  onChange?: (next: Criterion[]) => void;
}

const CAPABILITY_KIND_LABEL: Record<string, string> = {
  basica: "Básicas",
  tecnica: "Técnicas",
  socioemocional: "Socioemocionais",
};

const CAPABILITY_KIND_ORDER = ["basica", "tecnica", "socioemocional"];

interface CapabilityRow {
  id: string;
  kind: string;
  position: number;
  description: string;
}

/**
 * Critérios de uma capacidade. Cada critério é Desejável ou Crítico; o Crítico
 * é obrigatório para a capacidade ser atingida.
 */
export function CapabilityCriteria({
  capabilityId,
  onChanged,
  criteria: controlledCriteria,
  onChange,
}: CapabilityCriteriaProps) {
  const isControlled = controlledCriteria !== undefined && onChange !== undefined;
  const [loadedCriteria, setLoadedCriteria] = useState<Criterion[]>([]);
  const [loading, setLoading] = useState(!isControlled);
  const [saving, setSaving] = useState(false);
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<CriterionKind>(DEFAULT_CRITERION_KIND);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDescription, setEditDescription] = useState("");
  const [editKind, setEditKind] = useState<CriterionKind>(DEFAULT_CRITERION_KIND);

  const criteria = controlledCriteria ?? loadedCriteria;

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
      setLoadedCriteria([]);
    } else {
      setLoadedCriteria(sortCriteria((data as Criterion[] | null) || []));
    }
    setLoading(false);
  };

  useEffect(() => {
    setEditingId(null);
    setDescription("");
    setKind(DEFAULT_CRITERION_KIND);
    if (!isControlled) {
      setLoading(true);
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capabilityId]);

  const notify = () => {
    if (isControlled) return;
    load();
    onChanged?.();
  };

  const addCriterion = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = description.trim();
    if (!text) return;

    if (isControlled) {
      onChange?.([
        ...criteria,
        {
          id: crypto.randomUUID(),
          capability_id: capabilityId,
          kind,
          position: nextPosition(criteria, kind),
          description: text,
        },
      ]);
      setDescription("");
      return;
    }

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

    if (isControlled) {
      onChange?.(
        criteria.map((item) =>
          item.id === criterion.id
            ? { ...item, description: text, kind: editKind, position }
            : item
        )
      );
      setEditingId(null);
      return;
    }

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

    if (isControlled) {
      onChange?.(criteria.filter((item) => item.id !== criterion.id));
      return;
    }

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
          {sortCriteria(criteria).map((criterion) => (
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

interface CapabilitySectionProps {
  capability: CapabilityRow;
  criteria: Criterion[];
  editing: boolean;
  saving: boolean;
  deleting: boolean;
  editDescription: string;
  editKind: string;
  onEditDescription: (value: string) => void;
  onEditKind: (value: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onDelete: () => void;
  onCriteriaChange: (next: Criterion[]) => void;
}

const CapabilitySection = ({
  capability,
  criteria,
  editing,
  saving,
  deleting,
  editDescription,
  editKind,
  onEditDescription,
  onEditKind,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onCriteriaChange,
}: CapabilitySectionProps) => {
  const [open, setOpen] = useState(criteria.length === 0);

  if (editing) {
    return (
      <div className="space-y-2 rounded-md border bg-muted/20 p-2">
        <select
          className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          value={editKind}
          onChange={(event) => onEditKind(event.target.value)}
          aria-label="Tipo da capacidade"
        >
          {CAPABILITY_KIND_ORDER.map((kind) => (
            <option key={kind} value={kind}>
              {CAPABILITY_KIND_LABEL[kind] ?? kind}
            </option>
          ))}
        </select>
        <Textarea
          rows={3}
          value={editDescription}
          onChange={(event) => onEditDescription(event.target.value)}
          placeholder="Descrição da capacidade"
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCancelEdit}>
            Cancelar
          </Button>
          <Button size="sm" onClick={onSaveEdit} disabled={saving || !editDescription.trim()}>
            {saving ? "Salvando..." : "Salvar capacidade"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-md border">
      <div className="flex items-start justify-between gap-2 p-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="min-w-0 flex-1 text-left"
        >
          <span className="text-sm">
            <span className="mr-2 text-xs text-muted-foreground">#{capability.position}</span>
            {capability.description}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <Badge
            variant={criteria.length === 0 ? "destructive" : "secondary"}
            className="whitespace-nowrap"
          >
            {criteria.length === 0
              ? "Sem critério"
              : `${criteria.length} ${criteria.length === 1 ? "critério" : "critérios"}`}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title="Editar capacidade"
            onClick={onStartEdit}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-destructive"
            title="Excluir capacidade"
            onClick={onDelete}
            disabled={deleting}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      {open && (
        <div className="px-2 pb-2">
          <CapabilityCriteria
            capabilityId={capability.id}
            criteria={criteria}
            onChange={onCriteriaChange}
          />
        </div>
      )}
    </div>
  );
};

interface SubjectCriteriaPanelProps {
  subjectId: string;
  /** Avisa a tela para recarregar pendências e a avaliação. */
  onChanged?: () => void;
}

export interface SubjectCriteriaPanelHandle {
  /** Grava o rascunho no banco; devolve false se houve erro. */
  save: () => Promise<boolean>;
}

type CriteriaByCapability = Record<string, Criterion[]>;

/**
 * Todos os critérios de uma matéria, agrupados por tipo de capacidade.
 * As edições ficam em memória; o modal grava tudo de uma vez ao fechar,
 * sem recarregar a tela no meio da edição.
 */
export const SubjectCriteriaPanel = forwardRef<SubjectCriteriaPanelHandle, SubjectCriteriaPanelProps>(
  function SubjectCriteriaPanel({ subjectId, onChanged }, ref) {
    const [capabilities, setCapabilities] = useState<CapabilityRow[]>([]);
    const [criteriaByCapability, setCriteriaByCapability] = useState<CriteriaByCapability>({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const [newKind, setNewKind] = useState("tecnica");
    const [newDescription, setNewDescription] = useState("");
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editDescription, setEditDescription] = useState("");
    const [editKind, setEditKind] = useState("tecnica");

    const loadedRef = useRef<{
      capabilities: Map<string, CapabilityRow>;
      criteria: Map<string, Criterion>;
    }>({ capabilities: new Map(), criteria: new Map() });

    const load = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("subject_capabilities")
        .select("id, kind, position, description")
        .eq("subject_id", subjectId)
        .order("kind")
        .order("position");

      if (error) {
        toast({
          title: "Erro ao carregar as capacidades",
          description: error.message,
          variant: "destructive",
        });
        setCapabilities([]);
        setCriteriaByCapability({});
        loadedRef.current = { capabilities: new Map(), criteria: new Map() };
        setLoading(false);
        return;
      }

      const list = (data as CapabilityRow[] | null) || [];
      let criteriaRows: Criterion[] = [];

      if (list.length) {
        const { data: criteriaData, error: criteriaError } = await supabase
          .from("capability_criteria")
          .select("id, capability_id, kind, position, description")
          .in(
            "capability_id",
            list.map((capability) => capability.id)
          )
          .order("kind")
          .order("position");

        if (criteriaError) {
          toast({
            title: "Erro ao carregar os critérios",
            description: criteriaError.message,
            variant: "destructive",
          });
        } else {
          criteriaRows = (criteriaData as Criterion[] | null) || [];
        }
      }

      const grouped: CriteriaByCapability = {};
      list.forEach((capability) => {
        grouped[capability.id] = [];
      });
      criteriaRows.forEach((criterion) => {
        if (!grouped[criterion.capability_id]) grouped[criterion.capability_id] = [];
        grouped[criterion.capability_id].push(criterion);
      });
      Object.keys(grouped).forEach((id) => {
        grouped[id] = sortCriteria(grouped[id]);
      });

      setCapabilities(list);
      setCriteriaByCapability(grouped);
      loadedRef.current = {
        capabilities: new Map(list.map((capability) => [capability.id, { ...capability }])),
        criteria: new Map(criteriaRows.map((criterion) => [criterion.id, { ...criterion }])),
      };
      setLoading(false);
    };

    useEffect(() => {
      setCapabilities([]);
      setCriteriaByCapability({});
      setEditingId(null);
      setNewDescription("");
      load();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [subjectId]);

  const nextCapabilityPosition = (kind: string) =>
    capabilities
      .filter((capability) => capability.kind === kind)
      .reduce((max, capability) => Math.max(max, capability.position), 0) + 1;

  const addCapability = (event: React.FormEvent) => {
    event.preventDefault();
    const text = newDescription.trim();
    if (!text) return;

    const capability: CapabilityRow = {
      id: crypto.randomUUID(),
      kind: newKind,
      position: nextCapabilityPosition(newKind),
      description: text,
    };

    setCapabilities((prev) => [...prev, capability]);
    setCriteriaByCapability((prev) => ({ ...prev, [capability.id]: [] }));
    setNewDescription("");
  };

  const startEditCapability = (capability: CapabilityRow) => {
    setEditingId(capability.id);
    setEditDescription(capability.description);
    setEditKind(capability.kind);
  };

  const saveCapability = (capability: CapabilityRow) => {
    const text = editDescription.trim();
    if (!text) return;

    const kindChanged = editKind !== capability.kind;
    const position = kindChanged ? nextCapabilityPosition(editKind) : capability.position;

    setCapabilities((prev) =>
      prev.map((item) =>
        item.id === capability.id
          ? { ...item, description: text, kind: editKind, position }
          : item
      )
    );
    setEditingId(null);
  };

  const removeCapability = (capability: CapabilityRow) => {
    const count = (criteriaByCapability[capability.id] ?? []).length;
    const detail =
      count > 0
        ? ` Os ${count} critério(s) e as avaliações já lançadas nela também serão removidos.`
        : "";

    if (!confirm(`Excluir a capacidade "${capability.description}"?${detail}`)) return;

    setCapabilities((prev) => prev.filter((item) => item.id !== capability.id));
    setCriteriaByCapability((prev) => {
      const next = { ...prev };
      delete next[capability.id];
      return next;
    });
    if (editingId === capability.id) setEditingId(null);
  };

  const updateCriteria = (capabilityId: string, next: Criterion[]) => {
    setCriteriaByCapability((prev) => ({ ...prev, [capabilityId]: sortCriteria(next) }));
  };

  const hasPendingChanges = () => {
    const snapshot = loadedRef.current;
    const currentCriteria = Object.values(criteriaByCapability).flat();

    if (snapshot.capabilities.size !== capabilities.length) return true;
    for (const capability of capabilities) {
      const before = snapshot.capabilities.get(capability.id);
      if (
        !before ||
        before.kind !== capability.kind ||
        before.position !== capability.position ||
        before.description !== capability.description
      ) {
        return true;
      }
    }

    if (snapshot.criteria.size !== currentCriteria.length) return true;
    for (const criterion of currentCriteria) {
      const before = snapshot.criteria.get(criterion.id);
      if (
        !before ||
        before.capability_id !== criterion.capability_id ||
        before.kind !== criterion.kind ||
        before.position !== criterion.position ||
        before.description !== criterion.description
      ) {
        return true;
      }
    }

    return false;
  };

  const saveDraft = async (): Promise<boolean> => {
    if (!hasPendingChanges()) return true;

    const snapshot = loadedRef.current;
    const currentCriteria = Object.values(criteriaByCapability).flat();
    const currentCapabilityIds = new Set(capabilities.map((capability) => capability.id));
    const currentCriterionIds = new Set(currentCriteria.map((criterion) => criterion.id));

    const capabilitiesToSave = capabilities.filter((capability) => {
      const before = snapshot.capabilities.get(capability.id);
      return (
        !before ||
        before.kind !== capability.kind ||
        before.position !== capability.position ||
        before.description !== capability.description
      );
    });

    const criteriaToSave = currentCriteria.filter((criterion) => {
      const before = snapshot.criteria.get(criterion.id);
      return (
        !before ||
        before.capability_id !== criterion.capability_id ||
        before.kind !== criterion.kind ||
        before.position !== criterion.position ||
        before.description !== criterion.description
      );
    });

    const removedCapabilities = [...snapshot.capabilities.keys()].filter(
      (id) => !currentCapabilityIds.has(id)
    );
    const removedCapabilitiesSet = new Set(removedCapabilities);
    const removedCriteria = [...snapshot.criteria.values()]
      .filter(
        (criterion) =>
          !currentCriterionIds.has(criterion.id) &&
          !removedCapabilitiesSet.has(criterion.capability_id)
      )
      .map((criterion) => criterion.id);

    setSaving(true);
    const { error } = await supabase.rpc("save_subject_criteria", {
      p_subject_id: subjectId,
      p_capabilities: capabilitiesToSave.map((capability) => ({
        id: capability.id,
        kind: capability.kind,
        position: capability.position,
        description: capability.description,
      })),
      p_criteria: criteriaToSave.map((criterion) => ({
        id: criterion.id,
        capability_id: criterion.capability_id,
        kind: criterion.kind,
        position: criterion.position,
        description: criterion.description,
      })),
      p_removed_capabilities: removedCapabilities,
      p_removed_criteria: removedCriteria,
    });
    setSaving(false);

    if (error) {
      toast({
        title: "Erro ao salvar os critérios",
        description: error.message,
        variant: "destructive",
      });
      return false;
    }

    loadedRef.current = {
      capabilities: new Map(capabilities.map((capability) => [capability.id, { ...capability }])),
      criteria: new Map(currentCriteria.map((criterion) => [criterion.id, { ...criterion }])),
    };
    onChanged?.();
    return true;
  };

  useImperativeHandle(ref, () => ({ save: saveDraft }));

  const openImport = async () => {
    if (hasPendingChanges() && !(await saveDraft())) return;
    setImportOpen(true);
  };

  const handleImported = async () => {
    await load();
    onChanged?.();
  };

  if (loading) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Carregando...</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="max-w-2xl space-y-1">
          <p className="text-sm text-muted-foreground">
            Cada capacidade precisa de pelo menos um critério. O <strong>Crítico</strong> é
            obrigatório; os <strong>Desejáveis</strong> contam para o mínimo configurado na
            matéria.
          </p>
          <p className="text-xs text-muted-foreground">
            As alterações são aplicadas quando você fecha este quadro.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void openImport()}
          disabled={saving}
        >
          <Upload className="mr-2 h-4 w-4" /> Importar do plano de ensino
        </Button>
      </div>

      <form onSubmit={addCapability} className="space-y-2 rounded-md border border-dashed p-3">
        <p className="text-sm font-medium">Adicionar capacidade</p>
        <div className="flex flex-wrap items-start gap-2">
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={newKind}
            onChange={(event) => setNewKind(event.target.value)}
            aria-label="Tipo da nova capacidade"
          >
            {CAPABILITY_KIND_ORDER.map((kind) => (
              <option key={kind} value={kind}>
                {CAPABILITY_KIND_LABEL[kind] ?? kind}
              </option>
            ))}
          </select>
          <Textarea
            rows={2}
            className="min-w-[240px] flex-1"
            placeholder="Descreva a capacidade..."
            value={newDescription}
            onChange={(event) => setNewDescription(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={!newDescription.trim()}>
            <Plus className="mr-1 h-4 w-4" /> Adicionar
          </Button>
        </div>
      </form>

      {!capabilities.length && (
        <p className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
          Nenhuma capacidade cadastrada nesta matéria. Cadastre a primeira acima.
        </p>
      )}

      {CAPABILITY_KIND_ORDER.map((kind) => {
        const list = capabilities
          .filter((capability) => capability.kind === kind)
          .sort((a, b) => a.position - b.position);
        if (!list.length) return null;

        return (
          <section key={kind} className="space-y-2">
            <h4 className="text-sm font-semibold">
              {CAPABILITY_KIND_LABEL[kind] ?? kind} ({list.length})
            </h4>
            <div className="space-y-2">
              {list.map((capability) => (
                <CapabilitySection
                  key={capability.id}
                  capability={capability}
                  criteria={criteriaByCapability[capability.id] ?? []}
                  editing={editingId === capability.id}
                  saving={saving}
                  deleting={false}
                  editDescription={editDescription}
                  editKind={editKind}
                  onEditDescription={setEditDescription}
                  onEditKind={setEditKind}
                  onStartEdit={() => startEditCapability(capability)}
                  onCancelEdit={() => setEditingId(null)}
                  onSaveEdit={() => saveCapability(capability)}
                  onDelete={() => removeCapability(capability)}
                  onCriteriaChange={(next) => updateCriteria(capability.id, next)}
                />
              ))}
            </div>
          </section>
        );
      })}

      <ImportTeachingPlanDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        subjectId={subjectId}
        capabilities={capabilities}
        onImported={handleImported}
      />
    </div>
  );
  }
);

