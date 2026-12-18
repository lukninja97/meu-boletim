import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Plus, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { useRoles } from "@/hooks/use-roles";
import { DEFAULT_STUDENT_PASSWORD } from "@/lib/default-password";

interface Student {
  id: string;
  full_name: string;
  email?: string;
  courseCode?: string | null;
  city?: string | null;
}

interface EnrollmentRow {
  student_id: string;
  class_id: string;
  status: string;
  enrollment_date: string;
}

interface ClassRow {
  id: string;
  year: number;
  city: string | null;
  course_id: string | null;
  course: string | null;
}

interface CourseRow {
  id: string;
  code: string;
}

/** Curso e cidade do aluno vêm da matrícula ativa mais recente (ou da última matrícula). */
async function loadStudentPlacements() {
  const [{ data: enrolls }, { data: cls }, { data: crs }] = await Promise.all([
    supabase
      .from("enrollments")
      .select("student_id, class_id, status, enrollment_date")
      .order("enrollment_date", { ascending: false }),
    supabase.from("classes").select("id, year, city, course_id, course"),
    supabase.from("courses").select("id, code"),
  ]);

  const classById = new Map<string, ClassRow>(((cls || []) as ClassRow[]).map((c) => [c.id, c]));
  const courseById = new Map<string, CourseRow>(((crs || []) as CourseRow[]).map((c) => [c.id, c]));
  const ranked = ((enrolls || []) as EnrollmentRow[]).slice().sort((a, b) => {
    const ca = classById.get(a.class_id);
    const cb = classById.get(b.class_id);
    const yearDiff = (cb?.year ?? 0) - (ca?.year ?? 0);
    if (yearDiff !== 0) return yearDiff;
    return (b.enrollment_date ?? "").localeCompare(a.enrollment_date ?? "");
  });
  const placement = new Map<string, { courseCode: string | null; city: string | null }>();
  // Prefere a matrícula ativa mais recente; sem ativa, usa a mais recente.
  [...ranked.filter((r) => r.status === "active"), ...ranked].forEach((row) => {
    if (placement.has(row.student_id)) return;
    const cls = classById.get(row.class_id);
    const courseCode = cls?.course_id ? courseById.get(cls.course_id)?.code ?? cls.course ?? null : cls?.course ?? null;
    placement.set(row.student_id, { courseCode, city: cls?.city ?? null });
  });
  return placement;
}

const Alunos = () => {
  const navigate = useNavigate();
  const { home } = useRoles();
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [courseFilter, setCourseFilter] = useState("todos");
  const [cityFilter, setCityFilter] = useState("todas");
  const [open, setOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState({
    full_name: "",
    email: "",
  });

  useEffect(() => {
    fetchStudents();
  }, []);

  const fetchStudents = async () => {
    try {
      const [{ data, error }, placement] = await Promise.all([
        supabase.functions.invoke('list-students'),
        loadStudentPlacements(),
      ]);

      if (error) {
        console.error('Error fetching students:', error);
        toast({
          title: "Erro ao carregar alunos",
          description: error.message,
          variant: "destructive",
        });
        setStudents([]);
      } else {
        const list = ((data.students || []) as Student[]).map((student) => {
          const spot = placement.get(student.id);
          return { ...student, courseCode: spot?.courseCode ?? null, city: spot?.city ?? null };
        });
        setStudents(list);
      }
    } catch (error: any) {
      console.error('Unexpected error:', error);
      toast({
        title: "Erro ao carregar alunos",
        description: error.message,
        variant: "destructive",
      });
      setStudents([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const { data, error } = await supabase.functions.invoke('create-student', {
        body: {
          email: formData.email,
          password: DEFAULT_STUDENT_PASSWORD,
          full_name: formData.full_name,
        },
      });

      if (error) {
        console.error('Error creating student:', error);
        
        // Tratamento específico para email duplicado
        const errorMessage = error.message.toLowerCase().includes('already registered') || 
                            error.message.toLowerCase().includes('email') 
          ? "Email já cadastrado. Use outro endereço."
          : error.message;
        
        toast({
          title: "Erro ao criar aluno",
          description: errorMessage,
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Aluno cadastrado com sucesso!",
        description: `Senha de primeiro acesso: ${DEFAULT_STUDENT_PASSWORD}. O aluno definirá a própria senha ao entrar.`,
      });

      setOpen(false);
      setFormData({ full_name: "", email: "" });
      fetchStudents();
    } catch (error: any) {
      console.error('Unexpected error:', error);
      toast({
        title: "Erro ao cadastrar aluno",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Tem certeza que deseja excluir este aluno?')) {
      return;
    }

    try {
      const { error } = await supabase.functions.invoke('delete-student', {
        body: { user_id: id },
      });

      if (error) {
        console.error('Error deleting student:', error);
        toast({
          title: "Erro ao excluir aluno",
          description: error.message,
          variant: "destructive",
        });
      } else {
        toast({
          title: "Aluno excluído com sucesso",
        });
        fetchStudents();
      }
    } catch (error: any) {
      console.error('Unexpected error:', error);
      toast({
        title: "Erro ao excluir aluno",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: "" });
      const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
      const pick = (r: Record<string, any>, keys: string[]) => {
        const k = Object.keys(r).find((x) => keys.includes(norm(x)));
        return k ? String(r[k]).trim() : "";
      };
      let ok = 0;
      const fails: string[] = [];
      for (const [i, r] of rows.entries()) {
        const full_name = pick(r, ["nome", "nome completo", "name", "full_name"]);
        const email = pick(r, ["email", "e-mail"]);
        if (!full_name || !email) {
          fails.push(`Linha ${i + 2}: dados incompletos (nome e e-mail)`);
          continue;
        }
        const { error } = await supabase.functions.invoke("create-student", {
          body: { full_name, email, password: DEFAULT_STUDENT_PASSWORD },
        });
        if (error) fails.push(`Linha ${i + 2} (${email}): não cadastrado`);
        else ok++;
      }
      toast({
        title: `${ok} aluno(s) cadastrado(s)`,
        description: fails.length ? `${fails.length} com erro: ${fails.slice(0, 3).join("; ")}${fails.length > 3 ? "..." : ""}` : "Importação concluída.",
        variant: fails.length && !ok ? "destructive" : "default",
      });
      fetchStudents();
    } catch (err: any) {
      toast({ title: "Erro ao ler arquivo", description: err.message, variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  const courseOptions = useMemo(
    () =>
      Array.from(new Set(students.map((s) => s.courseCode).filter((c): c is string => Boolean(c)))).sort(
        (a, b) => a.localeCompare(b, "pt-BR")
      ),
    [students]
  );
  const cityOptions = useMemo(
    () =>
      Array.from(new Set(students.map((s) => s.city).filter((c): c is string => Boolean(c)))).sort(
        (a, b) => a.localeCompare(b, "pt-BR")
      ),
    [students]
  );
  const filteredStudents = useMemo(
    () =>
      students.filter((student) => {
        if (courseFilter !== "todos" && student.courseCode !== courseFilter) return false;
        if (cityFilter !== "todas" && student.city !== cityFilter) return false;
        return true;
      }),
    [students, courseFilter, cityFilter]
  );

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
          <h1 className="text-2xl font-bold text-foreground">Gerenciar Alunos</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                Alunos
                <Badge variant="secondary">{filteredStudents.length}</Badge>
              </CardTitle>
              <CardDescription>
                {filteredStudents.length === students.length
                  ? students.length === 1
                    ? "1 aluno cadastrado"
                    : `${students.length} alunos cadastrados`
                  : `${filteredStudents.length} de ${students.length} alunos`}
              </CardDescription>
            </div>
            <div className="flex gap-2">
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleImport} />
            <Button variant="outline" disabled={importing} onClick={() => fileRef.current?.click()} title="Colunas: nome, email. Todos entram com a senha padrão.">
              <Upload className="mr-2 h-4 w-4" />
              {importing ? "Importando..." : "Importar CSV/Excel"}
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Novo Aluno
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Cadastrar Novo Aluno</DialogTitle>
                  <DialogDescription>
                    O aluno entra com a senha padrão <strong>{DEFAULT_STUDENT_PASSWORD}</strong> e define
                    uma nova senha no primeiro acesso.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <Label htmlFor="full_name">Nome Completo</Label>
                    <Input
                      id="full_name"
                      value={formData.full_name}
                      onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      required
                    />
                  </div>
                  <p className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    Senha de primeiro acesso: <strong>{DEFAULT_STUDENT_PASSWORD}</strong>. A troca é
                    obrigatória no primeiro login.
                  </p>
                  <Button type="submit" className="w-full">Cadastrar Aluno</Button>
                </form>
              </DialogContent>
            </Dialog>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
              <div className="w-full sm:w-56">
                <Select value={courseFilter} onValueChange={setCourseFilter}>
                  <SelectTrigger aria-label="Filtrar por curso">
                    <SelectValue placeholder="Curso" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os cursos</SelectItem>
                    {courseOptions.map((code) => (
                      <SelectItem key={code} value={code}>
                        {code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="w-full sm:w-56">
                <Select value={cityFilter} onValueChange={setCityFilter}>
                  <SelectTrigger aria-label="Filtrar por cidade">
                    <SelectValue placeholder="Cidade" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todas">Todas as cidades</SelectItem>
                    {cityOptions.map((city) => (
                      <SelectItem key={city} value={city}>
                        {city}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Curso</TableHead>
                  <TableHead>Cidade</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredStudents.map((student) => (
                  <TableRow key={student.id}>
                    <TableCell className="font-medium">{student.full_name}</TableCell>
                    <TableCell>{student.email}</TableCell>
                    <TableCell>{student.courseCode || "—"}</TableCell>
                    <TableCell>{student.city || "—"}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(student.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {students.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      Nenhum aluno cadastrado
                    </TableCell>
                  </TableRow>
                )}
                {students.length > 0 && filteredStudents.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      Nenhum aluno encontrado com os filtros escolhidos
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </main>
    </div>
  );
};

export default Alunos;
