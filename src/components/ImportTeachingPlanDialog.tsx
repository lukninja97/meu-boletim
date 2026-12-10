import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Loader2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { CapabilityOption, PlanCapability } from "@/lib/teaching-plan";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

type CriterionKind = "desejavel" | "critico";

const KIND_LABEL: Record<CriterionKind, string> = {
  desejavel: "Desejável",
  critico: "Crítico",
};

const KIND_ORDER: CriterionKind[] = ["desejavel", "critico"];

const CAPABILITY_KIND_LABEL: Record<string, string> = {
  basica: "Básica",
  tecnica: "Técnica",
  socioemocional: "Socioemocional",
};

interface ImportTeachingPlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjectId: string;
  capabilities: CapabilityOption[];
  onImported: () => void;
}

const CREATE_NEW = "__new__";
const CAPABILITY_KIND_ORDER = ["basica", "tecnica", "socioemocional"];

/** Palpite inicial para o tipo quando a capacidade ainda não existe. */
const guessCapabilityKind = (description: string) =>
  /^(demonstrar|trabalhar\s+em\s+equipe)/i.test(description.trim())
    ? "socioemocional"
    : "tecnica";

/**
 * Importa capacidades e critérios de um PDF de plano de ensino/instrumento de
 * registro. O professor revisa o vínculo de cada capacidade e o tipo dos
 * critérios antes de gravar; capacidades que ainda não existem podem ser
 * criadas na matéria durante a importação.
 */
const ImportTeachingPlanDialog = ({
  open,
  onOpenChange,
  subjectId,
  capabilities,
  onImported,
}: ImportTeachingPlanDialogProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<PlanCapability[] | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [capabilityKinds, setCapabilityKinds] = useState<string[]>([]);
  const [kinds, setKinds] = useState<CriterionKind[][]>([]);
  const [included, setIncluded] = useState<boolean[][]>([]);
  const [criteriaCounts, setCriteriaCounts] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setFileName("");
    setParsing(false);
    setParsed(null);
    setMapping([]);
    setCapabilityKinds([]);
    setKinds([]);
    setIncluded([]);
    setSaving(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  useEffect(() => {
    if (!open) reset();
  }, [open]);

  useEffect(() => {
    if (!open || capabilities.length === 0) {
      setCriteriaCounts({});
      return;
    }

    let cancelled = false;

    const loadCounts = async () => {
      const { data, error } = await supabase
        .from("capability_criteria")
        .select("capability_id")
        .in(
          "capability_id",
          capabilities.map((capability) => capability.id)
        );

      if (cancelled) return;
      if (error) {
        setCriteriaCounts({});
        return;
      }

      const next: Record<string, number> = {};
      (data ?? []).forEach((row) => {
        next[row.capability_id] = (next[row.capability_id] ?? 0) + 1;
      });
      setCriteriaCounts(next);
    };

    loadCounts();

    return () => {
      cancelled = true;
    };
  }, [open, capabilities]);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setParsing(true);
    setParsed(null);

    try {
      const { parseTeachingPlanPdf, suggestCapabilityId } = await import("@/lib/teaching-plan");
      const capabilityList = await parseTeachingPlanPdf(file);

      if (!capabilityList.some((capability) => capability.criteria.length > 0)) {
        throw new Error("O PDF não tem critérios reconhecíveis.");
      }

      const nextMapping = capabilityList.map((capability, index) => {
        const suggested = suggestCapabilityId(capability.description, capabilities);
        if (suggested) return suggested;
        if (!capabilities.length) return CREATE_NEW;
        return capabilities.length === capabilityList.length ? capabilities[index]?.id ?? "" : "";
      });

      setParsed(capabilityList);
      setMapping(nextMapping);
      setCapabilityKinds(
        capabilityList.map((capability) => guessCapabilityKind(capability.description))
      );
      setKinds(
        capabilityList.map((capability) =>
          capability.criteria.map(() => "desejavel" as CriterionKind)
        )
      );
      setIncluded(capabilityList.map((capability) => capability.criteria.map(() => true)));
    } catch (error) {
      toast({
        title: "Não foi possível ler o PDF",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
      reset();
    } finally {
      setParsing(false);
    }
  };

  const totalSelected = useMemo(() => {
    if (!parsed) return 0;
    return parsed.reduce((total, capability, index) => {
      if (!mapping[index]) return total;
      return total + capability.criteria.filter((_, criterionIndex) => included[index]?.[criterionIndex]).length;
    }, 0);
  }, [parsed, mapping, included]);

  const changeKind = (capabilityIndex: number, criterionIndex: number, value: CriterionKind) => {
    setKinds((current) =>
      current.map((list, index) =>
        index === capabilityIndex ? list.map((kind, position) => (position === criterionIndex ? value : kind)) : list
      )
    );
  };

  const toggleIncluded = (capabilityIndex: number, criterionIndex: number) => {
    setIncluded((current) =>
      current.map((list, index) =>
        index === capabilityIndex
          ? list.map((value, position) => (position === criterionIndex ? !value : value))
          : list
      )
    );
  };

  const setAllIncluded = (value: boolean) => {
    setIncluded((current) => current.map((list) => list.map(() => value)));
  };

  const importCriteria = async () => {
    if (!parsed || totalSelected === 0) return;

    const existingTargetIds = Array.from(
      new Set(mapping.filter((id) => id && id !== CREATE_NEW))
    );
    const willCreate = parsed.some(
      (capability, index) =>
        mapping[index] === CREATE_NEW &&
        capability.criteria.some((_, criterionIndex) => included[index]?.[criterionIndex])
    );

    if (!existingTargetIds.length && !willCreate) {
      toast({
        title: "Escolha a capacidade de destino",
        description:
          "Vincule cada bloco do PDF a uma capacidade da matéria ou escolha Criar nova capacidade.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);

    const { data: subjectCapabilities, error: capsError } = await supabase
      .from("subject_capabilities")
      .select("kind, position")
      .eq("subject_id", subjectId);

    if (capsError) {
      setSaving(false);
      toast({
        title: "Erro ao consultar as capacidades",
        description: capsError.message,
        variant: "destructive",
      });
      return;
    }

    const nextPositionByKind: Record<string, number> = {};
    (subjectCapabilities ?? []).forEach((row) => {
      const kind = row.kind as string;
      nextPositionByKind[kind] = Math.max(nextPositionByKind[kind] ?? 0, row.position);
    });

    let existing: { capability_id: string; kind: string; position: number }[] = [];

    if (existingTargetIds.length) {
      const { data, error } = await supabase
        .from("capability_criteria")
        .select("capability_id, kind, position")
        .in("capability_id", existingTargetIds);

      if (error) {
        setSaving(false);
        toast({
          title: "Erro ao consultar os critérios atuais",
          description: error.message,
          variant: "destructive",
        });
        return;
      }

      existing = data ?? [];
    }

    const maxPosition: Record<string, Record<CriterionKind, number>> = {};
    existingTargetIds.forEach((id) => {
      maxPosition[id] = { desejavel: 0, critico: 0 };
    });
    existing.forEach((row) => {
      const kind = row.kind as CriterionKind;
      if (!maxPosition[row.capability_id]) return;
      maxPosition[row.capability_id][kind] = Math.max(
        maxPosition[row.capability_id][kind],
        row.position
      );
    });

    const resolvedMapping: (string | null)[] = [];
    let createdCount = 0;

    for (let index = 0; index < parsed.length; index += 1) {
      const capability = parsed[index];
      const target = mapping[index];

      if (!target) {
        resolvedMapping[index] = null;
        continue;
      }

      if (target !== CREATE_NEW) {
        resolvedMapping[index] = target;
        continue;
      }

      const selectedCriteria = capability.criteria.filter(
        (_, criterionIndex) => included[index]?.[criterionIndex]
      );

      if (!selectedCriteria.length) {
        resolvedMapping[index] = null;
        continue;
      }

      const kind = capabilityKinds[index] ?? "tecnica";
      const position = (nextPositionByKind[kind] ?? 0) + 1;
      const { data, error } = await supabase
        .from("subject_capabilities")
        .insert({
          subject_id: subjectId,
          kind,
          position,
          description: capability.description,
        })
        .select("id")
        .single();

      if (error || !data) {
        setSaving(false);
        toast({
          title: "Erro ao criar a capacidade",
          description: `${error?.message ?? "Capacidade não retornada."} (${
            createdCount === 0 ? "nenhuma capacidade" : `${createdCount} capacidade(s)`
          } criada(s) até aqui)`,
          variant: "destructive",
        });
        onImported();
        return;
      }

      nextPositionByKind[kind] = position;
      createdCount += 1;
      resolvedMapping[index] = data.id;
      maxPosition[data.id] = { desejavel: 0, critico: 0 };
    }

    const rows: {
      capability_id: string;
      kind: CriterionKind;
      position: number;
      description: string;
    }[] = [];

    parsed.forEach((capability, capabilityIndex) => {
      const targetId = resolvedMapping[capabilityIndex];
      if (!targetId) return;

      capability.criteria.forEach((criterion, criterionIndex) => {
        if (!included[capabilityIndex]?.[criterionIndex]) return;
        const kind = kinds[capabilityIndex]?.[criterionIndex] ?? "desejavel";
        maxPosition[targetId][kind] += 1;
        rows.push({
          capability_id: targetId,
          kind,
          position: maxPosition[targetId][kind],
          description: criterion.description,
        });
      });
    });

    if (!rows.length) {
      setSaving(false);
      toast({ title: "Nenhum critério selecionado", variant: "destructive" });
      return;
    }

    for (let index = 0; index < rows.length; index += 200) {
      const { error } = await supabase
        .from("capability_criteria")
        .insert(rows.slice(index, index + 200));

      if (error) {
        setSaving(false);
        toast({
          title: "Erro ao importar os critérios",
          description: `${error.message} (${
            index === 0 ? "nenhum critério" : `${index} critério(s)`
          } gravado(s) até aqui)`,
          variant: "destructive",
        });
        onImported();
        return;
      }
    }

    const targetCount = new Set(
      resolvedMapping.filter((id): id is string => Boolean(id))
    ).size;

    setSaving(false);
    toast({
      title: "Critérios importados",
      description: `${rows.length} critério(s) em ${targetCount} capacidade(s)${
        createdCount > 0 ? `; ${createdCount} capacidade(s) criada(s)` : ""
      }.`,
    });
    onImported();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[95vw] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar do plano de ensino</DialogTitle>
          <DialogDescription>
            Envie o PDF do plano de ensino (Instrumento de Registro) com as capacidades e os
            critérios de avaliação.
          </DialogDescription>
        </DialogHeader>

        {!parsed ? (
          <div className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-md border border-dashed p-8 text-center hover:bg-muted/40">
              {parsing ? (
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              ) : (
                <Upload className="h-8 w-8 text-muted-foreground" />
              )}
              <span className="text-sm font-medium">
                {parsing ? "Lendo o PDF..." : "Selecionar PDF"}
              </span>
              <span className="text-xs text-muted-foreground">
                O arquivo é lido no navegador; nada é enviado para fora.
              </span>
              <Input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                disabled={parsing}
                onChange={handleFile}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              O PDF deve ter a coluna de <strong>Capacidades</strong> e a coluna de{" "}
              <strong>Critérios de Avaliação</strong>, como no Instrumento de Registro, com texto
              selecionável (não uma imagem escaneada). Os critérios podem ser numerados ou apenas
              frases; entram como <strong>Desejável</strong> e podem ser ajustados na revisão.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <FileText className="h-4 w-4" /> {fileName} · {parsed.length} capacidade(s) ·{" "}
                {parsed.reduce((total, capability) => total + capability.criteria.length, 0)}{" "}
                critério(s)
              </span>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" size="sm" onClick={() => setAllIncluded(true)}>
                  Marcar todos
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setAllIncluded(false)}>
                  Desmarcar todos
                </Button>
                <Button variant="outline" size="sm" onClick={reset}>
                  Trocar PDF
                </Button>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Confira a capacidade de destino de cada item. Use <strong>Criar nova capacidade</strong>{" "}
              para as que ainda não existem na matéria. O PDF não indica quais critérios são
              Críticos: todos entram como Desejável e podem ser alterados abaixo.
            </p>

            <div className="max-h-[52vh] space-y-3 overflow-y-auto pr-1">
              {parsed.map((capability, capabilityIndex) => {
                const targetId = mapping[capabilityIndex] ?? "";
                const isNew = targetId === CREATE_NEW;
                const existingCount =
                  targetId && !isNew ? criteriaCounts[targetId] ?? 0 : 0;

                return (
                  <div key={`${capability.number}-${capabilityIndex}`} className="rounded-md border">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b bg-muted/40 p-2">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium">
                          #{capability.number} {capability.description}
                        </p>
                        {isNew && (
                          <p className="text-xs text-muted-foreground">
                            Será criada uma nova capacidade nesta matéria.
                          </p>
                        )}
                        {existingCount > 0 && (
                          <p className="text-xs text-muted-foreground">
                            A capacidade escolhida já tem {existingCount} critério(s); os novos serão
                            adicionados.
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          className="h-8 max-w-full shrink-0 rounded-md border border-input bg-background px-2 text-xs"
                          value={targetId}
                          onChange={(event) =>
                            setMapping((current) =>
                              current.map((value, index) =>
                                index === capabilityIndex ? event.target.value : value
                              )
                            )
                          }
                        >
                          <option value="">Não importar</option>
                          <option value={CREATE_NEW}>+ Criar nova capacidade</option>
                          {capabilities.map((option) => (
                            <option key={option.id} value={option.id}>
                              #{option.position} — {option.description} (
                              {CAPABILITY_KIND_LABEL[option.kind] ?? option.kind})
                            </option>
                          ))}
                        </select>
                        {isNew && (
                          <select
                            className="h-8 shrink-0 rounded-md border border-input bg-background px-2 text-xs"
                            value={capabilityKinds[capabilityIndex] ?? "tecnica"}
                            onChange={(event) =>
                              setCapabilityKinds((current) =>
                                current.map((value, index) =>
                                  index === capabilityIndex ? event.target.value : value
                                )
                              )
                            }
                            aria-label="Tipo da nova capacidade"
                          >
                            {CAPABILITY_KIND_ORDER.map((kind) => (
                              <option key={kind} value={kind}>
                                {CAPABILITY_KIND_LABEL[kind] ?? kind}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>

                    <div className="divide-y">
                      {capability.criteria.map((criterion, criterionIndex) => (
                        <div key={`${criterion.number}-${criterionIndex}`} className="flex items-start gap-2 p-2">
                          <Checkbox
                            className="mt-0.5"
                            checked={included[capabilityIndex]?.[criterionIndex] ?? false}
                            onCheckedChange={() =>
                              toggleIncluded(capabilityIndex, criterionIndex)
                            }
                            aria-label="Importar este critério"
                          />
                          <select
                            className="h-8 shrink-0 rounded-md border border-input bg-background px-2 text-xs"
                            value={kinds[capabilityIndex]?.[criterionIndex] ?? "desejavel"}
                            onChange={(event) =>
                              changeKind(
                                capabilityIndex,
                                criterionIndex,
                                event.target.value as CriterionKind
                              )
                            }
                          >
                            {KIND_ORDER.map((value) => (
                              <option key={value} value={value}>
                                {KIND_LABEL[value]}
                              </option>
                            ))}
                          </select>
                          <p className="flex-1 text-sm">{criterion.description}</p>
                        </div>
                      ))}
                      {capability.criteria.length === 0 && (
                        <p className="p-2 text-xs text-muted-foreground">
                          Nenhum critério encontrado nesta capacidade.
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          {parsed && (
            <Button onClick={importCriteria} disabled={saving || totalSelected === 0}>
              <Badge variant="secondary" className="mr-2">
                {totalSelected}
              </Badge>
              {saving ? "Importando..." : "Importar critérios"}
            </Button>
          )}
        </DialogFooter>

      </DialogContent>
    </Dialog>
  );
};

export default ImportTeachingPlanDialog;
