import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, Plus, Pencil, Trash2, Upload } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { useRoles } from "@/hooks/use-roles";
import {
  importCoursePlan,
  type CoursePlan,
  type ImportCoursePlanSummary,
} from "@/lib/course-plan";

interface Course { id: string; name: string; code: string; total_semesters: number }
interface Subject { id: string; name: string; code: string; workload_hours: number | null }
interface CourseSubject {
  id: string;
  course_id: string;
  semester_number: number;
  subject_id: string;
  workload_hours: number | null;
}

const emptyForm = { name: "", code: "", total_semesters: 2 };

const normalizeName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toUpperCase();

const nameTokens = (value: string) =>
  new Set(
    normalizeName(value)
      .split(" ")
      .filter((word) => word.length > 2)
      .map((word) => (word.length > 3 && word.endsWith("S") ? word.slice(0, -1) : word))
  );

const similarName = (a: string, b: string) => {
  const left = nameTokens(a);
  const right = nameTokens(b);
  if (left.size === 0 || right.size === 0) return true;
  let common = 0;
  left.forEach((word) => {
    if (right.has(word)) common += 1;
  });
  return common / Math.max(left.size, right.size) >= 0.5;
};

const Cursos = () => {
  const navigate = useNavigate();
  const { home } = useRoles();
  const [courses, setCourses] = useState<Course[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [links, setLinks] = useState<CourseSubject[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Course | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [grid, setGrid] = useState<Record<number, string[]>>({});
  // Horas por semestre, chave `${semestre}:${matéria}`. Vazio = usar o total da matéria.
  const [hours, setHours] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importCourseId, setImportCourseId] = useState("");
  const [importPayload, setImportPayload] = useState<CoursePlan | null>(null);
  const [importFileName, setImportFileName] = useState("");
  const [updateCourse, setUpdateCourse] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportCoursePlanSummary | null>(null);

  const load = async () => {
    const [{ data: c }, { data: s }, { data: l }] = await Promise.all([
      supabase.from("courses").select("id, name, code, total_semesters").order("name"),
      supabase.from("subjects").select("id, name, code, workload_hours").order("name"),
      supabase
        .from("course_subjects")
        .select("id, course_id, semester_number, subject_id, workload_hours"),
    ]);
    setCourses(c || []);
    setSubjects(s || []);
    setLinks(l || []);
  };

  useEffect(() => { load(); }, []);

  const subjectTotal = (sid: string) => subjects.find((x) => x.id === sid)?.workload_hours ?? null;
  const hourKey = (sem: number, sid: string) => `${sem}:${sid}`;

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm);
    setGrid({});
    setHours({});
    setOpen(true);
  };

  const openEdit = (c: Course) => {
    setEditing(c);
    setForm({ name: c.name, code: c.code, total_semesters: c.total_semesters });
    const g: Record<number, string[]> = {};
    const h: Record<string, string> = {};
    links.filter((l) => l.course_id === c.id).forEach((l) => {
      (g[l.semester_number] ||= []).push(l.subject_id);
      h[hourKey(l.semester_number, l.subject_id)] = String(l.workload_hours ?? subjectTotal(l.subject_id) ?? "");
    });
    setGrid(g);
    setHours(h);
    setOpen(true);
  };

  const toggle = (sem: number, sid: string) => {
    const cur = grid[sem] || [];
    const key = hourKey(sem, sid);
    if (cur.includes(sid)) {
      const nextHours = { ...hours };
      delete nextHours[key];
      setHours(nextHours);
      setGrid({ ...grid, [sem]: cur.filter((x) => x !== sid) });
    } else {
      setHours({ ...hours, [key]: String(subjectTotal(sid) ?? "") });
      setGrid({ ...grid, [sem]: [...cur, sid] });
    }
  };

  const parseHours = (value: string | undefined) => {
    const n = Number((value ?? "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const semesterHours = (sem: number) =>
    (grid[sem] || []).reduce((sum, sid) => sum + (parseHours(hours[hourKey(sem, sid)]) ?? 0), 0);

  const save = async () => {
    if (!form.name.trim() || !form.code.trim() || form.total_semesters < 1) {
      return toast({ title: "Preencha nome, sigla e semestres", variant: "destructive" });
    }
    setSaving(true);
    let courseId = editing?.id;
    if (editing) {
      const { error } = await supabase.from("courses").update(form).eq("id", editing.id);
      if (error) { setSaving(false); return toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" }); }
    } else {
      const { data, error } = await supabase.from("courses").insert(form).select("id").single();
      if (error || !data) { setSaving(false); return toast({ title: "Erro ao criar", description: error?.message, variant: "destructive" }); }
      courseId = data.id;
    }
    const wanted: { semester_number: number; subject_id: string; workload_hours: number | null }[] = [];
    for (let s = 1; s <= form.total_semesters; s++) {
      (grid[s] || []).forEach((sid) =>
        wanted.push({
          semester_number: s,
          subject_id: sid,
          workload_hours: parseHours(hours[hourKey(s, sid)]),
        })
      );
    }
    const current = links.filter((l) => l.course_id === courseId);
    const toRemove = current.filter((c) => !wanted.some((w) => w.semester_number === c.semester_number && w.subject_id === c.subject_id));
    const toAdd = wanted.filter((w) => !current.some((c) => w.semester_number === c.semester_number && w.subject_id === c.subject_id));
    const toUpdate = wanted
      .map((w) => ({
        wanted: w,
        link: current.find((c) => c.semester_number === w.semester_number && c.subject_id === w.subject_id),
      }))
      .filter((row) => row.link && (row.link.workload_hours ?? null) !== row.wanted.workload_hours);
    if (toRemove.length) await supabase.from("course_subjects").delete().in("id", toRemove.map((r) => r.id));
    if (toAdd.length) {
      const { error } = await supabase.from("course_subjects").insert(toAdd.map((a) => ({ ...a, course_id: courseId! })));
      if (error) toast({ title: "Erro na grade", description: error.message, variant: "destructive" });
    }
    for (const row of toUpdate) {
      const { error } = await supabase
        .from("course_subjects")
        .update({ workload_hours: row.wanted.workload_hours })
        .eq("id", row.link!.id);
      if (error) {
        toast({ title: "Erro na carga horária", description: error.message, variant: "destructive" });
        break;
      }
    }
    setSaving(false);
    setOpen(false);
    toast({ title: "Curso salvo" });
    load();
  };

  const remove = async (id: string) => {
    if (!confirm("Excluir este curso? As turmas continuam existindo.")) return;
    const { error } = await supabase.from("courses").delete().eq("id", id);
    if (error) return toast({ title: "Erro ao excluir", description: error.message, variant: "destructive" });
    load();
  };

  const openImport = () => {
    setImportCourseId(courses[0]?.id ?? "");
    setImportPayload(null);
    setImportFileName("");
    setImportSummary(null);
    setUpdateCourse(true);
    setImportOpen(true);
  };

  const readPlanFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as CoursePlan;
      if (!Array.isArray(parsed.ucs) || parsed.ucs.length === 0) {
        throw new Error('O JSON precisa ter a lista "ucs" preenchida.');
      }
      setImportPayload(parsed);
      setImportFileName(file.name);
      setImportSummary(null);
      const code = parsed.course?.code?.toUpperCase();
      const match = code
        ? courses.find((course) => course.code.toUpperCase() === code)
        : undefined;
      if (match) setImportCourseId(match.id);
    } catch (err) {
      setImportPayload(null);
      setImportFileName("");
      toast({
        title: "JSON inválido",
        description: (err as Error).message,
        variant: "destructive",
      });
    }
  };

  const expectedHours = (uc: CoursePlan["ucs"][number], code: string) =>
    (uc.targets || [])
      .filter((target) => target.code.toUpperCase() === code.toUpperCase())
      .reduce((sum, target) => sum + (target.hours ?? 0), 0);

  const importRows = (importPayload?.ucs ?? []).flatMap((uc) =>
    (uc.targets || []).map((target) => {
      const subject = subjects.find((s) => s.code.toUpperCase() === target.code.toUpperCase());
      const expected = expectedHours(uc, target.code);
      const sameName =
        !subject || similarName(subject.name, uc.name);
      const status: "nova" | "existe" | "horas" | "codigo" = !subject
        ? "nova"
        : !sameName
          ? "codigo"
          : subject.workload_hours != null && expected > 0 && subject.workload_hours !== expected
            ? "horas"
            : "existe";
      return { uc, target, subject, status };
    })
  );

  const statusLabel: Record<"nova" | "existe" | "horas" | "codigo", string> = {
    nova: "Nova matéria",
    existe: "Já existe",
    horas: "Horas diferentes",
    codigo: "Código de outra matéria",
  };

  const statusVariant = (status: "nova" | "existe" | "horas" | "codigo") =>
    status === "nova" ? "default" : status === "existe" ? "secondary" : status === "horas" ? "outline" : "destructive";

  const runImport = async () => {
    if (!importCourseId || !importPayload) return;
    const target = courses.find((course) => course.id === importCourseId);
    const payloadCode = importPayload.course?.code?.toUpperCase();
    if (payloadCode && target && target.code.toUpperCase() !== payloadCode) {
      return toast({
        title: "Curso não confere",
        description: `O JSON é do curso ${payloadCode}, mas o curso selecionado é ${target.code}.`,
        variant: "destructive",
      });
    }
    setImporting(true);
    try {
      const summary = await importCoursePlan(importCourseId, importPayload, {
        file_name: importFileName || "plano de curso",
        replace_capacities: true,
        update_course: updateCourse,
      });
      setImportSummary(summary);
      toast({
        title: "Plano importado",
        description: `${summary.linked} vínculos e ${summary.capacities} capacidades.`,
      });
      load();
    } catch (err) {
      toast({
        title: "Erro ao importar",
        description: (err as Error).message,
        variant: "destructive",
      });
    } finally {
      setImporting(false);
    }
  };

  const semesters = Array.from({ length: Math.max(1, form.total_semesters || 1) }, (_, i) => i + 1);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <Button variant="ghost" onClick={() => navigate(home)} className="mb-2">
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <h1 className="text-2xl font-bold text-foreground">Gerenciar Cursos</h1>
        </div>
      </header>
      <main className="container mx-auto px-4 py-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Cursos</CardTitle>
              <CardDescription>Cada curso tem seus semestres e as matérias de cada semestre</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={openImport}>
                <Upload className="mr-2 h-4 w-4" /> Importar Plano
              </Button>
              <Button onClick={openNew}><Plus className="mr-2 h-4 w-4" /> Novo Curso</Button>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Curso</TableHead>
                  <TableHead>Sigla</TableHead>
                  <TableHead>Grade</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {courses.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>{c.code}</TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        {Array.from({ length: c.total_semesters }, (_, i) => i + 1).map((s) => (
                          <div key={s} className="flex flex-wrap items-center gap-1 text-sm">
                            <span className="text-muted-foreground w-10">{s}º:</span>
                            {links.filter((l) => l.course_id === c.id && l.semester_number === s).map((l) => (
                              <Badge key={l.id} variant="secondary">
                                {subjects.find((x) => x.id === l.subject_id)?.code}
                                {l.workload_hours != null ? ` (${l.workload_hours}h)` : ""}
                              </Badge>
                            ))}
                          </div>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(c)} aria-label="Editar"><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => remove(c.id)} aria-label="Excluir"><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
                {courses.length === 0 && (
                  <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Nenhum curso cadastrado</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editing ? "Editar Curso" : "Novo Curso"}</DialogTitle>
              <DialogDescription>Informe o curso e marque as matérias de cada semestre</DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <Label htmlFor="cname">Nome do Curso</Label>
                <Input id="cname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="ccode">Sigla</Label>
                <Input id="ccode" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
              </div>
              <div>
                <Label htmlFor="csem">Semestres</Label>
                <Input id="csem" type="number" min={1} max={12} value={form.total_semesters}
                  onChange={(e) => setForm({ ...form, total_semesters: Math.min(12, parseInt(e.target.value) || 1) })} />
              </div>
            </div>
            <Tabs defaultValue="1">
              <TabsList className="flex-wrap h-auto">
                {semesters.map((s) => (
                  <TabsTrigger key={s} value={String(s)}>
                    {s}º Semestre ({(grid[s] || []).length}) · {semesterHours(s)}h
                  </TabsTrigger>
                ))}
              </TabsList>
              {semesters.map((s) => (
                <TabsContent key={s} value={String(s)}>
                  <p className="text-xs text-muted-foreground mb-2">
                    A mesma matéria pode aparecer em mais de um semestre (matéria que atravessa semestres).
                    Nesse caso, ajuste as horas de cada semestre para somarem a carga do curso.
                  </p>
                  <div className="max-h-64 overflow-y-auto border rounded p-2 space-y-1">
                    {subjects.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma matéria cadastrada</p>}
                    {subjects.map((sub) => {
                      const checked = (grid[s] || []).includes(sub.id);
                      const occurrences = Object.values(grid).filter((list) => list.includes(sub.id)).length;
                      return (
                        <div key={sub.id} className="flex items-center gap-2 text-sm p-1 rounded hover:bg-muted">
                          <Checkbox
                            id={`sub-${s}-${sub.id}`}
                            checked={checked}
                            onCheckedChange={() => toggle(s, sub.id)}
                          />
                          <Label htmlFor={`sub-${s}-${sub.id}`} className="flex-1 cursor-pointer font-normal">
                            {sub.name} <span className="text-muted-foreground">({sub.code})</span>
                            {sub.workload_hours != null && (
                              <span className="text-muted-foreground"> · {sub.workload_hours}h no curso</span>
                            )}
                          </Label>
                          {checked && (
                            <div className="flex items-center gap-1">
                              <Input
                                className="h-8 w-20"
                                type="number"
                                min={1}
                                aria-label={`Horas de ${sub.code} no ${s}º semestre`}
                                value={hours[hourKey(s, sub.id)] ?? ""}
                                onChange={(e) => setHours({ ...hours, [hourKey(s, sub.id)]: e.target.value })}
                              />
                              <span className="text-muted-foreground">h</span>
                              {occurrences > 1 && (
                                <span className="text-[11px] text-muted-foreground">neste semestre</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </TabsContent>
              ))}
            </Tabs>
            <Button onClick={save} disabled={saving} className="w-full">{saving ? "Salvando..." : "Salvar Curso"}</Button>
          </DialogContent>
        </Dialog>

        <Dialog
          open={importOpen}
          onOpenChange={(o) => {
            setImportOpen(o);
            if (!o) {
              setImportPayload(null);
              setImportSummary(null);
            }
          }}
        >
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Importar plano de curso</DialogTitle>
              <DialogDescription>
                Selecione o curso e o JSON gerado por <code>tools/plano-curso/extract.py</code>.
                A importação reaproveita matérias pelo código e atualiza as capacidades; os
                critérios já cadastrados são preservados quando a capacidade continua no plano.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="import-course">Curso</Label>
                <select
                  id="import-course"
                  className="mt-1 w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                  value={importCourseId}
                  onChange={(e) => setImportCourseId(e.target.value)}
                >
                  <option value="">Selecione...</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="import-file">Arquivo JSON</Label>
                <Input
                  id="import-file"
                  type="file"
                  accept="application/json,.json"
                  onChange={readPlanFile}
                  className="mt-1"
                />
              </div>
            </div>

            {importFileName && (
              <p className="text-xs text-muted-foreground">Arquivo: {importFileName}</p>
            )}

            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={updateCourse}
                onCheckedChange={(value) => setUpdateCourse(value === true)}
              />
              Atualizar horas e dados do curso com o plano
            </label>

            {importRows.length > 0 && (
              <div className="max-h-80 overflow-y-auto rounded border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Unidade curricular</TableHead>
                      <TableHead>Código</TableHead>
                      <TableHead>Sem.</TableHead>
                      <TableHead>Horas</TableHead>
                      <TableHead>Matéria atual</TableHead>
                      <TableHead>Situação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {importRows.map((row, index) => {
                      const first = index === 0 || importRows[index - 1].uc !== row.uc;
                      return (
                        <TableRow key={`${row.uc.name}-${row.target.code}-${row.target.semester}`}>
                          <TableCell>
                            {first ? (
                              <div>
                                <div className="font-medium">{row.uc.name}</div>
                                <div className="text-xs text-muted-foreground">
                                  {row.uc.hours != null ? `${row.uc.hours}h · ` : ""}
                                  {row.uc.capacities.length} capacidades
                                </div>
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell className="font-medium">{row.target.code}</TableCell>
                          <TableCell>{row.target.semester}º</TableCell>
                          <TableCell>
                            {row.target.hours != null ? `${row.target.hours}h` : "carga da matéria"}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {row.subject ? `${row.subject.code} · ${row.subject.name}` : "-"}
                          </TableCell>
                          <TableCell>
                            <Badge variant={statusVariant(row.status)}>
                              {statusLabel[row.status]}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}

            {importSummary && (
              <div className="rounded border p-3 text-sm space-y-1">
                <p>
                  <strong>Importado:</strong> {importSummary.linked} vínculos,{" "}
                  {importSummary.updated} matérias com capacidades e {importSummary.capacities}{" "}
                  capacidades gravadas.
                </p>
                {importSummary.warnings.length > 0 ? (
                  <ul className="list-disc ml-5 text-amber-700 dark:text-amber-400">
                    {importSummary.warnings.map((warning, i) => (
                      <li key={i}>{warning}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">Sem avisos.</p>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setImportOpen(false)}>
                Fechar
              </Button>
              <Button
                onClick={runImport}
                disabled={!importCourseId || !importPayload || importing}
              >
                {importing ? "Importando..." : "Importar"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
};

export default Cursos;
