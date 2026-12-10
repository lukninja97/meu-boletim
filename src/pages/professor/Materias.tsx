import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CapabilityCriteria } from "@/components/CapabilityCriteria";
import ImportTeachingPlanDialog from "@/components/ImportTeachingPlanDialog";
import GradeRules from "@/components/GradeRules";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, Plus, Trash2, Pencil, ListChecks } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { useRoles } from "@/hooks/use-roles";
import { lessonsFromHours } from "@/lib/workload";

interface Subject {
  id: string;
  name: string;
  code: string;
  description: string | null;
  workload_hours: number | null;
  min_desirable_percent: number;
  total_lessons: number | null;
}

type CapabilityKind = "basica" | "tecnica" | "socioemocional";

interface Capability {
  id: string;
  kind: CapabilityKind;
  position: number;
  description: string;
}

const KIND_LABEL: Record<CapabilityKind, string> = {
  basica: "Básicas",
  tecnica: "Técnicas",
  socioemocional: "Socioemocionais",
};

const KIND_ORDER: CapabilityKind[] = ["basica", "tecnica", "socioemocional"];

interface CriteriaStatus {
  capabilities: number;
  criteria: number;
  pending: number;
}

const Materias = () => {
  const navigate = useNavigate();
  const { home } = useRoles();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    code: "",
    description: "",
    workload_hours: "",
    min_desirable_percent: "60",
  });
  const [editing, setEditing] = useState<Subject | null>(null);
  const [editHours, setEditHours] = useState("");
  const [editMinDesirable, setEditMinDesirable] = useState("60");
  const [viewing, setViewing] = useState<Subject | null>(null);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [capsLoading, setCapsLoading] = useState(false);
  const [criteriaStatus, setCriteriaStatus] = useState<Record<string, CriteriaStatus>>({});
  const [importOpen, setImportOpen] = useState(false);

  const openCapabilities = async (subject: Subject) => {
    setViewing(subject);
    setCapabilities([]);
    setCapsLoading(true);
    const { data, error } = await supabase
      .from("subject_capabilities")
      .select("id, kind, position, description")
      .eq("subject_id", subject.id)
      .order("kind")
      .order("position");
    if (error) {
      toast({ title: "Erro ao carregar capacidades", description: error.message, variant: "destructive" });
    }
    setCapabilities((data as Capability[] | null) || []);
    setCapsLoading(false);
  };

  const capsOf = (kind: CapabilityKind) =>
    capabilities.filter((c) => c.kind === kind).sort((a, b) => a.position - b.position);

  const fetchCriteriaStatus = async () => {
    const { data, error } = await supabase
      .from("subject_criteria_status")
      .select("subject_id, capabilities, criteria, pending");
    if (error) {
      toast({
        title: "Erro ao carregar situação dos critérios",
        description: error.message,
        variant: "destructive",
      });
      return;
    }
    const map: Record<string, CriteriaStatus> = {};
    ((data as ({ subject_id: string } & CriteriaStatus)[] | null) || []).forEach((row) => {
      map[row.subject_id] = {
        capabilities: row.capabilities,
        criteria: row.criteria,
        pending: row.pending,
      };
    });
    setCriteriaStatus(map);
  };

  const totalPending = Object.values(criteriaStatus).reduce((sum, row) => sum + row.pending, 0);

  const saveHours = async () => {
    if (!editing) return;
    const h = parseInt(editHours);
    if (!h || h <= 0) {
      toast({ title: "Informe uma carga horária válida", variant: "destructive" });
      return;
    }
    const min = parseInt(editMinDesirable);
    if (Number.isNaN(min) || min < 0 || min > 100) {
      toast({
        title: "Informe um mínimo de desejáveis entre 0 e 100",
        variant: "destructive",
      });
      return;
    }
    const { error } = await supabase
      .from("subjects")
      .update({ workload_hours: h, min_desirable_percent: min })
      .eq("id", editing.id);
    if (error) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Matéria atualizada" });
      setEditing(null);
      fetchSubjects();
    }
  };

  useEffect(() => {
    fetchSubjects();
    fetchCriteriaStatus();
  }, []);

  const fetchSubjects = async () => {
    const { data, error } = await supabase
      .from("subjects")
      .select("*")
      .order("name");

    if (error) {
      toast({
        title: "Erro ao carregar matérias",
        description: error.message,
        variant: "destructive",
      });
    } else {
      setSubjects(data || []);
    }
    setLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const { error } = await supabase.from("subjects").insert({
      name: formData.name,
      code: formData.code,
      description: formData.description || null,
      workload_hours: parseInt(formData.workload_hours),
      min_desirable_percent: Number.isNaN(parseInt(formData.min_desirable_percent))
        ? 60
        : parseInt(formData.min_desirable_percent),
    });

    if (error) {
      toast({
        title: "Erro ao criar matéria",
        description: error.message,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Matéria criada com sucesso!",
      });
      setOpen(false);
      setFormData({ name: "", code: "", description: "", workload_hours: "", min_desirable_percent: "60" });
      fetchSubjects();
    }
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from("subjects").delete().eq("id", id);
    
    if (error) {
      toast({
        title: "Erro ao excluir matéria",
        description: error.message,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Matéria excluída com sucesso",
      });
      fetchSubjects();
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <Button variant="ghost" onClick={() => navigate(home)} className="mb-2">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Voltar
          </Button>
          <h1 className="text-2xl font-bold text-foreground">Gerenciar Matérias</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Matérias</CardTitle>
              <CardDescription>Lista de todas as matérias cadastradas</CardDescription>
            </div>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Nova Matéria
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Criar Nova Matéria</DialogTitle>
                  <DialogDescription>Preencha os dados da nova matéria</DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <Label htmlFor="name">Nome da Matéria</Label>
                    <Input
                      id="name"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="code">Código</Label>
                    <Input
                      id="code"
                      value={formData.code}
                      onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="hours">Carga Horária (horas)</Label>
                    <Input
                      id="hours"
                      type="number"
                      min={1}
                      value={formData.workload_hours}
                      onChange={(e) => setFormData({ ...formData, workload_hours: e.target.value })}
                      required
                    />
                    {Number(formData.workload_hours) > 0 && (
                      <p className="text-sm text-muted-foreground mt-1">
                        Equivale a <strong>{lessonsFromHours(Number(formData.workload_hours))} aulas</strong> de 45 minutos
                      </p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="min-desirable">Desejáveis mínimos para atingir a capacidade (%)</Label>
                    <Input
                      id="min-desirable"
                      type="number"
                      min={0}
                      max={100}
                      value={formData.min_desirable_percent}
                      onChange={(e) => setFormData({ ...formData, min_desirable_percent: e.target.value })}
                    />
                    <p className="text-sm text-muted-foreground mt-1">
                      0 = basta cumprir os críticos; 100 = todos os desejáveis.
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="description">Descrição</Label>
                    <Textarea
                      id="description"
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    />
                  </div>
                  <Button type="submit" className="w-full">Criar Matéria</Button>
                </form>
              </DialogContent>
            </Dialog>
          </CardHeader>
          <CardContent>
            {totalPending > 0 && (
              <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                <strong>{totalPending}</strong>{" "}
                {totalPending === 1
                  ? "capacidade está sem critério"
                  : "capacidades estão sem critério"}
                . Cada capacidade precisa de pelo menos um critério Desejável ou Crítico; o
                lançamento de notas fica bloqueado até completar.
              </div>
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Código</TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead>Carga Horária</TableHead>
                  <TableHead>Critérios</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {subjects.map((subject) => (
                  <TableRow key={subject.id}>
                    <TableCell className="font-medium">{subject.code}</TableCell>
                    <TableCell>{subject.name}</TableCell>
                    <TableCell>
                      {subject.workload_hours
                        ? `${subject.workload_hours}h (${subject.total_lessons} aulas)`
                        : <span className="text-muted-foreground">Não definida</span>}
                    </TableCell>
                    <TableCell>
                      {(() => {
                        const status = criteriaStatus[subject.id];
                        if (!status || status.capabilities === 0) {
                          return <span className="text-muted-foreground">-</span>;
                        }
                        if (status.pending > 0) {
                          return (
                            <Badge variant="destructive">
                              {status.pending} sem critério
                            </Badge>
                          );
                        }
                        return (
                          <Badge variant="secondary">
                            {status.criteria} {status.criteria === 1 ? "critério" : "critérios"}
                          </Badge>
                        );
                      })()}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{subject.description || "-"}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Ver capacidades e critérios"
                        title="Capacidades e critérios"
                        onClick={() => openCapabilities(subject)}
                      >
                        <ListChecks className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Editar carga horária"
                        onClick={() => { setEditing(subject); setEditHours(String(subject.workload_hours ?? "")); setEditMinDesirable(String(subject.min_desirable_percent ?? 60)); }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(subject.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {subjects.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground">
                      Nenhuma matéria cadastrada
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Configurar matéria</DialogTitle>
              <DialogDescription>{editing?.name}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="edit-hours">Carga Horária (horas)</Label>
                <Input id="edit-hours" type="number" min={1} value={editHours} onChange={(e) => setEditHours(e.target.value)} />
                {Number(editHours) > 0 && (
                  <p className="text-sm text-muted-foreground">
                    Equivale a <strong>{lessonsFromHours(Number(editHours))} aulas</strong> de 45 minutos
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-min-desirable">Desejáveis mínimos para atingir a capacidade (%)</Label>
                <Input
                  id="edit-min-desirable"
                  type="number"
                  min={0}
                  max={100}
                  value={editMinDesirable}
                  onChange={(e) => setEditMinDesirable(e.target.value)}
                />
                <p className="text-sm text-muted-foreground">
                  0 = basta cumprir os críticos; 100 = todos os desejáveis.
                </p>
              </div>
            </div>
            <Button onClick={saveHours} className="w-full">Salvar</Button>
          </DialogContent>
        </Dialog>
        <Dialog
          open={!!viewing}
          onOpenChange={(o) => {
            if (!o) {
              setViewing(null);
              setCapabilities([]);
              fetchCriteriaStatus();
            }
          }}
        >
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Capacidades</DialogTitle>
              <DialogDescription>
                {viewing?.name} ({viewing?.code})
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Cada capacidade precisa de pelo menos um critério. O critério{" "}
              <strong>Crítico</strong> é obrigatório: se não for atendido, a capacidade não é
              atingida. Para atingir a capacidade, também é preciso cumprir{" "}
              <strong>{viewing?.min_desirable_percent ?? 60}%</strong> dos critérios desejáveis.
            </p>
            <div>
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <ListChecks className="mr-2 h-4 w-4" /> Importar critérios do plano de ensino
              </Button>
            </div>
            {capsLoading ? (
              <p className="text-sm text-muted-foreground">Carregando...</p>
            ) : capabilities.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma capacidade cadastrada para esta matéria.
              </p>
            ) : (
              <Tabs defaultValue={KIND_ORDER.find((kind) => capsOf(kind).length) ?? "tecnica"}>
                <TabsList className="flex-wrap h-auto">
                  {KIND_ORDER.map((kind) => {
                    const list = capsOf(kind);
                    if (list.length === 0) return null;
                    return (
                      <TabsTrigger key={kind} value={kind}>
                        {KIND_LABEL[kind]} ({list.length})
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
                {KIND_ORDER.map((kind) => {
                  const list = capsOf(kind);
                  if (list.length === 0) return null;
                  return (
                    <TabsContent key={kind} value={kind} className="mt-3">
                      <ol className="list-decimal ml-5 space-y-3 text-sm">
                        {list.map((cap) => (
                          <li key={cap.id}>
                            <p>{cap.description}</p>
                            <CapabilityCriteria
                              capabilityId={cap.id}
                              onChanged={fetchCriteriaStatus}
                            />
                          </li>
                        ))}
                      </ol>
                    </TabsContent>
                  );
                })}
              </Tabs>
            )}
            {viewing && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-base font-semibold">Regras de nota</h3>
                <GradeRules
                  subjectId={viewing.id}
                  canEdit
                  onChanged={fetchCriteriaStatus}
                />
              </div>
            )}
          </DialogContent>
        </Dialog>

        {viewing && (
          <ImportTeachingPlanDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            subjectId={viewing.id}
            capabilities={capabilities}
            onImported={async () => {
              await openCapabilities(viewing);
              fetchCriteriaStatus();
            }}
          />
        )}
      </main>
    </div>
  );
};

export default Materias;
