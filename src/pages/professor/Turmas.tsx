import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, Plus, Trash2, Users, BookOpen, Lock, CheckCircle2, XCircle, Pencil, Eye, RotateCcw } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import { useRoles } from "@/hooks/use-roles";
import { checkSemester, closeSemester, reopenSemester, subjectReady, type SubjectCheck } from "@/lib/semester";

interface Class {
  id: string;
  name: string;
  year: number;
  semester: number;
  course: string | null;
  course_id: string | null;
  city: string | null;
}
interface Course { id: string; name: string; code: string; total_semesters: number }
interface CourseSubject {
  course_id: string;
  semester_number: number;
  subject_id: string;
  workload_hours: number | null;
}

interface Subject { id: string; name: string; code: string; }

interface Student {
  id: string;
  full_name: string;
}

interface Enrollment {
  id: string;
  student_id: string;
  roll_number: number | null;
  profiles: Student;
}

const Turmas = () => {
  const navigate = useNavigate();
  const { home, isCoordenador, loading: rolesLoading } = useRoles();
  const [classes, setClasses] = useState<Class[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [courseFilter, setCourseFilter] = useState("todos");
  const [cityFilter, setCityFilter] = useState("todas");
  const [yearFilter, setYearFilter] = useState("todos");
  const [formData, setFormData] = useState({
    name: "",
    year: new Date().getFullYear(),
    semester: 1,
    course_id: "",
    city: "",
  });
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseSubjects, setCourseSubjects] = useState<CourseSubject[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [allEnrollments, setAllEnrollments] = useState<{ student_id: string; class_id: string }[]>([]);
  const [newStudents, setNewStudents] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classSubjects, setClassSubjects] = useState<{ id: string; class_id: string; subject_id: string; semester_number: number | null; teacher_id: string | null }[]>([]);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([]);
  const [teachers, setTeachers] = useState<Student[]>([]);
  const [me, setMe] = useState<string>("");
  const [meIsProfessor, setMeIsProfessor] = useState(false);
  const [subjectTeachers, setSubjectTeachers] = useState<Record<string, string>>({});
  const [editTeachers, setEditTeachers] = useState<Record<string, string>>({});
  const [subjectsOpen, setSubjectsOpen] = useState(false);
  const [subjectsClass, setSubjectsClass] = useState<Class | null>(null);
  const [editSubjects, setEditSubjects] = useState<string[]>([]);
  const [closeClass, setCloseClass] = useState<Class | null>(null);
  const [checks, setChecks] = useState<SubjectCheck[] | null>(null);
  const [closing, setClosing] = useState(false);
  const [reopenTarget, setReopenTarget] = useState<{ cls: Class; semester: number } | null>(null);
  const [reopening, setReopening] = useState(false);
  const [semStatus, setSemStatus] = useState<{ class_id: string; semester_number: number; status: string }[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [editClass, setEditClass] = useState<Class | null>(null);
  const [editForm, setEditForm] = useState({ name: "", year: new Date().getFullYear(), city: "" });
  const [enrollmentOpen, setEnrollmentOpen] = useState(false);
  const [selectedClass, setSelectedClass] = useState<Class | null>(null);
  const [availableStudents, setAvailableStudents] = useState<Student[]>([]);
  const [enrolledStudents, setEnrolledStudents] = useState<Enrollment[]>([]);

  useEffect(() => {
    fetchClasses();
  }, []);

  const fetchClasses = async () => {
    const { data, error } = await supabase
      .from("classes")
      .select("*")
      .order("year", { ascending: false });

    if (error) {
      toast({
        title: "Erro ao carregar turmas",
        description: error.message,
        variant: "destructive",
      });
    } else {
      setClasses((data as Class[]) || []);
    }
    const [{ data: subs }, { data: cs }, { data: crs }, { data: crsSubs }, { data: roles }, { data: enrolls }] = await Promise.all([
      supabase.from("subjects").select("id, name, code").order("name"),
      supabase.from("class_subjects").select("id, class_id, subject_id, semester_number, teacher_id"),
      supabase.from("courses").select("id, name, code, total_semesters").order("name"),
      supabase.from("course_subjects").select("course_id, semester_number, subject_id, workload_hours"),
      supabase.from("user_roles").select("user_id").eq("role", "aluno"),
      supabase.from("enrollments").select("student_id, class_id"),
    ]);
    const { data: { user: cu } } = await supabase.auth.getUser();
    setMe(cu?.id ?? "");
    // Só professor se torna responsável pela turma/matéria; coordenador cria a
    // turma como administrador e deixa o professor ser escolhido no seletor.
    const { data: myRoles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", cu?.id ?? "");
    setMeIsProfessor((myRoles || []).some((r) => r.role === "professor"));
    const { data: profRoles } = await supabase.from("user_roles").select("user_id").eq("role", "professor");
    const pids = (profRoles || []).map((x) => x.user_id);
    if (pids.length) {
      const { data: tp } = await supabase.from("profiles").select("id, full_name").in("id", pids).order("full_name");
      setTeachers(tp || []);
    }
    setCourses(crs || []);
    setCourseSubjects(crsSubs || []);
    setAllEnrollments(enrolls || []);
    const ids = (roles || []).map((x) => x.user_id);
    if (ids.length) {
      const { data: profs } = await supabase.from("profiles").select("id, full_name").in("id", ids).order("full_name");
      setAllStudents(profs || []);
    }
    const { data: sems } = await supabase.from("class_semesters").select("class_id, semester_number, status");
    setSemStatus(sems || []);
    setSubjects(subs || []);
    setClassSubjects(cs || []);
    setLoading(false);
  };

  // Carga do semestre definida na grade do curso (null = usar o total da matéria).
  const gradeHours = (courseId: string | null | undefined, semester: number, sid: string) =>
    courseSubjects.find(
      (cs) => cs.course_id === courseId && cs.semester_number === semester && cs.subject_id === sid
    )?.workload_hours ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const { data: { user } } = await supabase.auth.getUser();
    
    if (!formData.course_id) {
      toast({ title: "Escolha o curso", variant: "destructive" });
      return;
    }
    const course = courses.find((c) => c.id === formData.course_id);
    const { data: created, error } = await supabase.from("classes").insert({
      name: formData.name,
      year: formData.year,
      semester: 1,
      course_id: formData.course_id,
      course: course?.name ?? null,
      city: formData.city || null,
      teacher_id: meIsProfessor ? user?.id : null,
    }).select("id").single();

    if (!error && created && course) {
      const { error: semErr } = await supabase.from("class_semesters").insert(
        Array.from({ length: course.total_semesters }, (_, i) => ({
          class_id: created.id, semester_number: i + 1, status: i === 0 ? "ativo" : "pendente",
        }))
      );
      if (semErr) toast({ title: "Erro ao criar semestres", description: semErr.message, variant: "destructive" });
    }

    if (!error && created && newStudents.length > 0) {
      const rollNumberByStudent = new Map(
        newStudents
          .map((sid) => ({ sid, name: allStudents.find((s) => s.id === sid)?.full_name ?? "" }))
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
          .map((entry, index) => [entry.sid, index + 1] as const)
      );
      const { error: enErr } = await supabase.from("enrollments").insert(
        newStudents.map((sid) => ({
          student_id: sid,
          class_id: created.id,
          status: "active",
          roll_number: rollNumberByStudent.get(sid) ?? null,
        }))
      );
      if (enErr) toast({ title: "Erro ao matricular alunos", description: enErr.message, variant: "destructive" });
    }

    if (!error && created && selectedSubjects.length > 0) {
      const { error: csError } = await supabase.from("class_subjects").insert(
        selectedSubjects.map((sid) => ({
          class_id: created.id,
          subject_id: sid,
          teacher_id: subjectTeachers[sid] || (meIsProfessor ? user?.id : null),
          semester_number: 1,
          workload_hours: gradeHours(formData.course_id, 1, sid),
        }))
      );
      if (csError) toast({ title: "Erro ao vincular matérias", description: csError.message, variant: "destructive" });
    }

    if (error) {
      toast({
        title: "Erro ao criar turma",
        description: error.message,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Turma criada com sucesso!",
      });
      setOpen(false);
      setFormData({ name: "", year: new Date().getFullYear(), semester: 1, course_id: "", city: "" });
      setSelectedSubjects([]);
      setSubjectTeachers({});
      setNewStudents([]);
      setStudentSearch("");
      fetchClasses();
    }
  };

  const selectedCourse = courses.find((c) => c.id === formData.course_id);

  // Alunos já matriculados em outra turma do mesmo curso não entram na lista de
  // seleção, para não duplicar o vínculo do aluno no curso.
  const studentsInOtherClassesOfCourse = (courseId: string, exceptClassId?: string) => {
    const classIds = new Set(
      classes
        .filter((c) => c.course_id === courseId && c.id !== exceptClassId)
        .map((c) => c.id)
    );
    const ids = new Set<string>();
    allEnrollments.forEach((enrollment) => {
      if (classIds.has(enrollment.class_id)) ids.add(enrollment.student_id);
    });
    return ids;
  };

  const pickCourse = (courseId: string, semester: number) => {
    setFormData((f) => ({ ...f, course_id: courseId, semester }));
    const ids = courseSubjects.filter((cs) => cs.course_id === courseId && cs.semester_number === semester).map((cs) => cs.subject_id);
    setSelectedSubjects(ids);
    setSubjectTeachers(Object.fromEntries(ids.map((id) => [id, meIsProfessor ? me : ""])));
    const blocked = studentsInOtherClassesOfCourse(courseId);
    setNewStudents((current) => current.filter((sid) => !blocked.has(sid)));
  };
  const blockedForNewClass = formData.course_id
    ? studentsInOtherClassesOfCourse(formData.course_id)
    : new Set<string>();
  const filteredStudents = allStudents
    .filter((st) => !blockedForNewClass.has(st.id))
    .filter((st) => st.full_name.toLowerCase().includes(studentSearch.toLowerCase()))
    .sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));

  const openSubjects = (c: Class) => {
    setSubjectsClass(c);
    const cur = classSubjects.filter((cs) => cs.class_id === c.id && (cs.semester_number == null || cs.semester_number === c.semester));
    setEditSubjects(cur.map((cs) => cs.subject_id));
    setEditTeachers(Object.fromEntries(cur.map((cs) => [cs.subject_id, cs.teacher_id ?? ""])));
    setSubjectsOpen(true);
  };

  const saveSubjects = async () => {
    if (!subjectsClass) return;
    const current = classSubjects.filter((cs) => cs.class_id === subjectsClass.id && (cs.semester_number == null || cs.semester_number === subjectsClass.semester));
    const toAdd = editSubjects.filter((sid) => !current.some((c) => c.subject_id === sid));
    const toRemove = current.filter((c) => !editSubjects.includes(c.subject_id));
    const { data: { user } } = await supabase.auth.getUser();
    if (toAdd.length) {
      const { error } = await supabase.from("class_subjects").insert(
        toAdd.map((sid) => ({
          class_id: subjectsClass.id,
          subject_id: sid,
          teacher_id: editTeachers[sid] || (meIsProfessor ? user?.id : null),
          semester_number: subjectsClass.semester,
          workload_hours: gradeHours(subjectsClass.course_id, subjectsClass.semester, sid),
        }))
      );
      if (error) return toast({ title: "Erro ao vincular", description: error.message, variant: "destructive" });
    }
    for (const c of current.filter((c) => editSubjects.includes(c.subject_id) && (editTeachers[c.subject_id] || null) !== c.teacher_id)) {
      const { error } = await supabase.from("class_subjects").update({ teacher_id: editTeachers[c.subject_id] || null }).eq("id", c.id);
      if (error) return toast({ title: "Erro ao salvar professor", description: error.message, variant: "destructive" });
    }
    if (toRemove.length) {
      const { error } = await supabase.from("class_subjects").delete().in("id", toRemove.map((r) => r.id));
      if (error) return toast({ title: "Erro ao desvincular (pode haver notas lançadas)", description: error.message, variant: "destructive" });
    }
    toast({ title: "Matérias atualizadas" });
    setSubjectsOpen(false);
    fetchClasses();
  };

  const openEdit = (c: Class) => {
    setEditClass(c);
    setEditForm({ name: c.name, year: c.year, city: c.city ?? "" });
    setEditOpen(true);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editClass) return;
    if (!editForm.name.trim()) {
      toast({ title: "Informe o nome da turma", variant: "destructive" });
      return;
    }
    const { error } = await supabase
      .from("classes")
      .update({
        name: editForm.name.trim(),
        year: editForm.year,
        city: editForm.city.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", editClass.id);

    if (error) {
      toast({ title: "Erro ao salvar turma", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Turma atualizada" });
    setEditOpen(false);
    fetchClasses();
  };

  const openClose = async (c: Class) => {
    setCloseClass(c);
    setChecks(null);
    setChecks(await checkSemester(c.id, c.semester));
  };

  const confirmClose = async () => {
    if (!closeClass) return;
    setClosing(true);
    try {
      const r = await closeSemester(closeClass.id);
      setCloseClass(null);
      fetchClasses();
      if (r.finished) {
        toast({ title: "Curso concluído pela turma!" });
      } else {
        toast({
          title: `${closeClass.semester}º semestre fechado. ${r.semester}º semestre ativo.`,
          description: "Agora defina os professores e o horário das novas matérias.",
        });
        navigate(`/professor/turmas/${closeClass.id}/semestre`);
      }
    } catch (e) {
      toast({ title: "Erro ao fechar semestre", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setClosing(false);
    }
  };

  const confirmReopen = async () => {
    if (!reopenTarget) return;
    setReopening(true);
    try {
      const r = await reopenSemester(reopenTarget.cls.id, reopenTarget.semester);
      toast({ title: `${r.semester}º semestre reaberto`, description: "A turma voltou para esse semestre." });
      setReopenTarget(null);
      fetchClasses();
    } catch (e) {
      toast({ title: "Erro ao reabrir semestre", description: e instanceof Error ? e.message : String(e), variant: "destructive" });
    } finally {
      setReopening(false);
    }
  };

  const teacherPicker = (value: string, onChange: (v: string) => void) => (
    <Select value={value || "none"} onValueChange={(v) => onChange(v === "none" ? "" : v)}>
      <SelectTrigger className="h-8 w-48"><SelectValue placeholder="Professor" /></SelectTrigger>
      <SelectContent>
        <SelectItem value="none">Sem professor</SelectItem>
        {teachers.map((t) => <SelectItem key={t.id} value={t.id}>{t.full_name}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const subjectList = (
    selected: string[],
    onToggle: (id: string) => void
  ) => (
    <div className="max-h-48 overflow-y-auto border rounded p-2 space-y-1">
      {subjects.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma matéria cadastrada</p>
      ) : (
        subjects.map((s) => (
          <label key={s.id} className="flex items-center gap-2 text-sm cursor-pointer p-1 rounded hover:bg-muted">
            <Checkbox checked={selected.includes(s.id)} onCheckedChange={() => onToggle(s.id)} />
            {s.name} <span className="text-muted-foreground">({s.code})</span>
          </label>
        ))
      )}
    </div>
  );

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from("classes").delete().eq("id", id);
    
    if (error) {
      toast({
        title: "Erro ao excluir turma",
        description: error.message,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Turma excluída com sucesso",
      });
      fetchClasses();
    }
  };

  const fetchEnrollmentData = async (classId: string) => {
    // Buscar alunos matriculados
    const { data: enrollments, error: enrollError } = await supabase
      .from("enrollments")
      .select("id, student_id, roll_number")
      .eq("class_id", classId);

    if (enrollError) {
      toast({
        title: "Erro ao carregar matrículas",
        description: enrollError.message,
        variant: "destructive",
      });
      return;
    }

    // Buscar dados dos alunos matriculados
    const enrolledWithProfiles = await Promise.all(
      (enrollments || []).map(async (enrollment) => {
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, full_name")
          .eq("id", enrollment.student_id)
          .single();
        
        return {
          ...enrollment,
          profiles: profile as Student,
        };
      })
    );

    enrolledWithProfiles.sort((a, b) => {
      const ra = a.roll_number ?? Number.MAX_SAFE_INTEGER;
      const rb = b.roll_number ?? Number.MAX_SAFE_INTEGER;
      return ra - rb || a.profiles.full_name.localeCompare(b.profiles.full_name, "pt-BR");
    });

    setEnrolledStudents(enrolledWithProfiles as Enrollment[]);

    // Buscar todos os alunos: primeiro buscar IDs na user_roles, depois profiles
    const { data: alunoRoles, error: rolesError } = await supabase
      .from("user_roles")
      .select("user_id")
      .eq("role", "aluno");

    if (rolesError) {
      toast({
        title: "Erro ao carregar alunos",
        description: rolesError.message,
        variant: "destructive",
      });
      return;
    }

    const alunoIds = (alunoRoles || []).map(r => r.user_id);
    
    if (alunoIds.length === 0) {
      setAvailableStudents([]);
      return;
    }

    const { data: allStudents, error: studentsError } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", alunoIds)
      .order("full_name");

    if (studentsError) {
      toast({
        title: "Erro ao carregar perfis",
        description: studentsError.message,
        variant: "destructive",
      });
      return;
    }

    // Alunos já vinculados a outra turma do mesmo curso não aparecem na lista.
    const courseId = classes.find((c) => c.id === classId)?.course_id;
    let enrolledElsewhere = new Set<string>();
    if (courseId) {
      const otherClassIds = classes
        .filter((c) => c.course_id === courseId && c.id !== classId)
        .map((c) => c.id);

      if (otherClassIds.length) {
        const { data: otherEnrollments, error: otherError } = await supabase
          .from("enrollments")
          .select("student_id")
          .in("class_id", otherClassIds);

        if (otherError) {
          toast({
            title: "Erro ao carregar alunos de outras turmas",
            description: otherError.message,
            variant: "destructive",
          });
          return;
        }

        enrolledElsewhere = new Set((otherEnrollments || []).map((row) => row.student_id));
      }
    }

    // Filtrar alunos que não estão matriculados nesta turma nem em outra do curso
    const enrolledIds = new Set(enrollments?.map((e) => e.student_id) ?? []);
    const available = (allStudents || [])
      .filter((student) => !enrolledIds.has(student.id) && !enrolledElsewhere.has(student.id))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));

    setAvailableStudents(available);
  };

  const handleOpenEnrollment = async (classItem: Class) => {
    setSelectedClass(classItem);
    await fetchEnrollmentData(classItem.id);
    setEnrollmentOpen(true);
  };

  const handleEnroll = async (studentId: string) => {
    if (!selectedClass) return;

    const { data: created, error } = await supabase
      .from("enrollments")
      .insert({
        student_id: studentId,
        class_id: selectedClass.id,
        status: "active",
      })
      .select("roll_number")
      .single();

    if (error) {
      toast({
        title: "Erro ao matricular aluno",
        description: error.message,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Aluno matriculado com sucesso",
        description: created?.roll_number
          ? `Número de chamada: ${created.roll_number}.`
          : undefined,
      });
      fetchEnrollmentData(selectedClass.id);
    }
  };

  const handleUnenroll = async (enrollmentId: string) => {
    if (!selectedClass) return;

    const { error } = await supabase
      .from("enrollments")
      .delete()
      .eq("id", enrollmentId);

    if (error) {
      toast({
        title: "Erro ao remover matrícula",
        description: error.message,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Matrícula removida com sucesso",
      });
      fetchEnrollmentData(selectedClass.id);
    }
  };

  const courseCodeOf = (classItem: Class) =>
    courses.find((c) => c.id === classItem.course_id)?.code || classItem.course || "";

  const courseOptions = Array.from(
    new Set(classes.map(courseCodeOf).filter((code) => code))
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const cityOptions = Array.from(
    new Set(classes.map((c) => c.city).filter((city): city is string => Boolean(city)))
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const yearOptions = Array.from(new Set(classes.map((c) => c.year))).sort((a, b) => b - a);

  const filteredClasses = classes.filter((classItem) => {
    if (courseFilter !== "todos" && courseCodeOf(classItem) !== courseFilter) return false;
    if (cityFilter !== "todas" && classItem.city !== cityFilter) return false;
    if (yearFilter !== "todos" && String(classItem.year) !== yearFilter) return false;
    return true;
  });

  const enrolledCountByClass = new Map<string, number>();
  allEnrollments.forEach((enrollment) => {
    enrolledCountByClass.set(
      enrollment.class_id,
      (enrolledCountByClass.get(enrollment.class_id) ?? 0) + 1
    );
  });

  if (loading || rolesLoading) {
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
          <h1 className="text-2xl font-bold text-foreground">Gerenciar Turmas</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Turmas</CardTitle>
              <CardDescription>
            {filteredClasses.length === classes.length
              ? "Lista de todas as turmas cadastradas"
              : `${filteredClasses.length} de ${classes.length} turmas`}
          </CardDescription>
            </div>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="mr-2 h-4 w-4" />
                  Nova Turma
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Criar Nova Turma</DialogTitle>
                  <DialogDescription>Preencha os dados da nova turma</DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <Label>Curso</Label>
                    <Select value={formData.course_id} onValueChange={(v) => pickCourse(v, 1)}>
                      <SelectTrigger><SelectValue placeholder="Escolha o curso" /></SelectTrigger>
                      <SelectContent>
                        {courses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} ({c.code})</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {courses.length === 0 && <p className="text-xs text-muted-foreground mt-1">Cadastre um curso primeiro na tela Cursos.</p>}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <Label>Semestre</Label>
                      <p className="text-sm text-muted-foreground mt-2">
                        {selectedCourse ? `Começa no 1º de ${selectedCourse.total_semesters}` : "Escolha o curso"}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="city">Cidade</Label>
                      <Input id="city" value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} placeholder="Ex: Guarulhos" />
                    </div>
                    <div>
                      <Label htmlFor="year">Ano</Label>
                      <Input id="year" type="number" value={formData.year} onChange={(e) => setFormData({ ...formData, year: parseInt(e.target.value) })} required />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="name">Nome da Turma</Label>
                    <Input id="name" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} placeholder="Ex: DEV GUA 25/1S" required />
                  </div>
                  {selectedCourse && (
                    <div>
                      <Label>Matérias do {formData.semester}º semestre</Label>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {selectedSubjects.length === 0 ? (
                          <span className="text-sm text-muted-foreground">Nenhuma matéria neste semestre do curso</span>
                        ) : selectedSubjects.map((sid) => {
                          const sub = subjects.find((x) => x.id === sid);
                          return (
                            <div key={sid} className="flex w-full items-center justify-between gap-2 border rounded p-2">
                              <span className="text-sm"><Badge variant="secondary" className="mr-2">{sub?.code}</Badge>{sub?.name}</span>
                              {teacherPicker(subjectTeachers[sid] ?? "", (v) => setSubjectTeachers({ ...subjectTeachers, [sid]: v }))}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div>
                    <Label>Alunos ({newStudents.length} selecionados)</Label>
                    <Input className="mt-1 mb-2" placeholder="Buscar aluno..." value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
                    <div className="max-h-40 overflow-y-auto border rounded p-2 space-y-1">
                      {filteredStudents.length === 0 && <p className="text-sm text-muted-foreground">Nenhum aluno encontrado</p>}
                      {filteredStudents.map((st) => (
                        <label key={st.id} className="flex items-center gap-2 text-sm cursor-pointer p-1 rounded hover:bg-muted">
                          <Checkbox checked={newStudents.includes(st.id)} onCheckedChange={() => setNewStudents(toggle(newStudents, st.id))} />
                          {st.full_name}
                        </label>
                      ))}
                    </div>
                  </div>
                  <Button type="submit" className="w-full">Criar Turma</Button>
                </form>
              </DialogContent>
            </Dialog>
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
              <div className="w-full sm:w-40">
                <Select value={yearFilter} onValueChange={setYearFilter}>
                  <SelectTrigger aria-label="Filtrar por ano">
                    <SelectValue placeholder="Ano" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os anos</SelectItem>
                    {yearOptions.map((year) => (
                      <SelectItem key={year} value={String(year)}>
                        {year}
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
                  <TableHead>Curso</TableHead>
                  <TableHead>Cidade</TableHead>
                  <TableHead>Ano</TableHead>
                  <TableHead>Semestre</TableHead>
                  <TableHead>Matérias</TableHead>
                  <TableHead>Alunos</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredClasses.map((classItem) => (
                  <TableRow key={classItem.id}>
                    <TableCell className="font-medium">
                      <button
                        type="button"
                        className="text-left hover:underline"
                        onClick={() => navigate(`/professor/turmas/${classItem.id}`)}
                      >
                        {classItem.name}
                      </button>
                    </TableCell>
                    <TableCell>{courses.find((c) => c.id === classItem.course_id)?.code || classItem.course || "-"}</TableCell>
                    <TableCell>{classItem.city || "-"}</TableCell>
                    <TableCell>{classItem.year}</TableCell>
                    <TableCell>
                      {(() => {
                        const rows = semStatus.filter((x) => x.class_id === classItem.id);
                        const total = courses.find((c) => c.id === classItem.course_id)?.total_semesters ?? rows.length;
                        const done = rows.length > 0 && rows.every((x) => x.status === "concluido");
                        const prevClosed = rows.find(
                          (x) => x.semester_number === classItem.semester - 1 && x.status === "concluido"
                        );
                        const lastClosed = [...rows]
                          .filter((x) => x.status === "concluido")
                          .sort((a, b) => b.semester_number - a.semester_number)[0];
                        if (done) {
                          return (
                            <div className="flex flex-col items-start gap-1">
                              <Badge>Concluída</Badge>
                              {lastClosed && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setReopenTarget({ cls: classItem, semester: lastClosed.semester_number })}
                                >
                                  <RotateCcw className="mr-1 h-3 w-3" /> Reabrir {lastClosed.semester_number}º
                                </Button>
                              )}
                            </div>
                          );
                        }
                        return (
                          <div className="flex flex-col items-start gap-1">
                            <span>{classItem.semester}º de {total || "?"}</span>
                            <div className="flex flex-wrap gap-1">
                              {rows.length > 0 && !isCoordenador && (
                                <Button variant="outline" size="sm" onClick={() => openClose(classItem)}>
                                  <Lock className="mr-1 h-3 w-3" /> Fechar semestre
                                </Button>
                              )}
                              {prevClosed && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setReopenTarget({ cls: classItem, semester: prevClosed.semester_number })}
                                >
                                  <RotateCcw className="mr-1 h-3 w-3" /> Reabrir {prevClosed.semester_number}º
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        {classSubjects
                          .filter((cs) => cs.class_id === classItem.id && (cs.semester_number == null || cs.semester_number === classItem.semester))
                          .map((cs) => (
                            <Badge key={cs.id} variant="secondary">
                              {subjects.find((s) => s.id === cs.subject_id)?.code}
                            </Badge>
                          ))}
                        {!isCoordenador && (
                          <Button variant="ghost" size="sm" onClick={() => openSubjects(classItem)}>
                            <BookOpen className="mr-1 h-4 w-4" />
                            Vincular
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">
                          {enrolledCountByClass.get(classItem.id) ?? 0}{" "}
                          {(enrolledCountByClass.get(classItem.id) ?? 0) === 1
                            ? "aluno inscrito"
                            : "alunos inscritos"}
                        </Badge>
                        {!isCoordenador && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenEnrollment(classItem)}
                          >
                            <Users className="mr-2 h-4 w-4" />
                            Gerenciar
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Ver detalhes da turma"
                        onClick={() => navigate(`/professor/turmas/${classItem.id}`)}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Editar turma"
                        onClick={() => openEdit(classItem)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(classItem.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {classes.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground">
                      Nenhuma turma cadastrada
                    </TableCell>
                  </TableRow>
                )}
                {classes.length > 0 && filteredClasses.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground">
                      Nenhuma turma encontrada com os filtros escolhidos
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Dialog open={subjectsOpen} onOpenChange={setSubjectsOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Matérias - {subjectsClass?.name}</DialogTitle>
              <DialogDescription>Selecione as matérias desta turma</DialogDescription>
            </DialogHeader>
            {subjectList(editSubjects, (id) => setEditSubjects(toggle(editSubjects, id)))}
            {editSubjects.length > 0 && (
              <div className="space-y-2">
                <Label>Professor de cada matéria</Label>
                {editSubjects.map((sid) => (
                  <div key={sid} className="flex items-center justify-between gap-2">
                    <span className="text-sm">{subjects.find((x) => x.id === sid)?.code}</span>
                    {teacherPicker(editTeachers[sid] ?? "", (v) => setEditTeachers({ ...editTeachers, [sid]: v }))}
                  </div>
                ))}
              </div>
            )}
            <Button onClick={saveSubjects} className="w-full">Salvar</Button>
          </DialogContent>
        </Dialog>

        <Dialog open={enrollmentOpen} onOpenChange={setEnrollmentOpen}>
          <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Gerenciar Alunos - {selectedClass?.name}</DialogTitle>
              <DialogDescription>
                Adicione ou remova alunos desta turma
              </DialogDescription>
            </DialogHeader>
            
            <div className="grid grid-cols-2 gap-6">
              <div>
                <h3 className="font-semibold mb-3">Alunos Disponíveis</h3>
                <div className="space-y-2">
                  {availableStudents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhum aluno disponível</p>
                  ) : (
                    availableStudents.map((student) => (
                      <div key={student.id} className="flex items-center justify-between p-2 border rounded">
                        <span className="text-sm">{student.full_name}</span>
                        <Button
                          size="sm"
                          onClick={() => handleEnroll(student.id)}
                        >
                          <Plus className="h-4 w-4 mr-1" />
                          Adicionar
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <h3 className="font-semibold mb-3">Alunos Matriculados</h3>
                <div className="space-y-2">
                  {enrolledStudents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhum aluno matriculado</p>
                  ) : (
                    enrolledStudents.map((enrollment) => (
                      <div key={enrollment.id} className="flex items-center justify-between p-2 border rounded">
                        <span className="flex min-w-0 items-center gap-2 text-sm">
                          <span className="inline-flex w-7 shrink-0 justify-center rounded bg-muted px-1 py-0.5 text-xs font-semibold text-muted-foreground">
                            {enrollment.roll_number ?? "—"}
                          </span>
                          <span className="truncate">{enrollment.profiles.full_name}</span>
                        </span>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleUnenroll(enrollment.id)}
                        >
                          <Trash2 className="h-4 w-4 mr-1" />
                          Remover
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Editar Turma</DialogTitle>
              <DialogDescription>Ajuste os dados desta turma</DialogDescription>
            </DialogHeader>
            <form onSubmit={saveEdit} className="space-y-4">
              <div>
                <Label>Curso</Label>
                <p className="text-sm mt-1">
                  {courses.find((c) => c.id === editClass?.course_id)?.name || editClass?.course || "-"}
                  <span className="text-muted-foreground"> ({editClass?.semester}º semestre)</span>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="edit-city">Cidade</Label>
                  <Input id="edit-city" value={editForm.city} onChange={(e) => setEditForm({ ...editForm, city: e.target.value })} placeholder="Ex: Guarulhos" />
                </div>
                <div>
                  <Label htmlFor="edit-year">Ano</Label>
                  <Input id="edit-year" type="number" value={editForm.year} onChange={(e) => setEditForm({ ...editForm, year: parseInt(e.target.value) })} required />
                </div>
              </div>
              <div>
                <Label htmlFor="edit-name">Nome da Turma</Label>
                <Input id="edit-name" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required />
              </div>
              <Button type="submit" className="w-full">Salvar Alterações</Button>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={!!closeClass} onOpenChange={(o) => !o && setCloseClass(null)}>
          <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Fechar {closeClass?.semester}º semestre — {closeClass?.name}</DialogTitle>
              <DialogDescription>Só é possível fechar com a carga horária completa e todas as notas lançadas.</DialogDescription>
            </DialogHeader>
            {!checks ? (
              <p className="text-sm text-muted-foreground">Verificando...</p>
            ) : checks.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma matéria vinculada a este semestre.</p>
            ) : (
              <div className="space-y-2">
                {checks.map((c) => (
                  <div key={c.code} className="border rounded p-2 text-sm">
                    <div className="flex items-center gap-2 font-medium">
                      {subjectReady(c) ? <CheckCircle2 className="h-4 w-4 text-primary" /> : <XCircle className="h-4 w-4 text-destructive" />}
                      {c.code} <span className="text-muted-foreground font-normal">{c.name}</span>
                    </div>
                    <p className="text-muted-foreground">
                      Aulas: {c.taught} de {c.required ?? "carga horária não definida"}
                    </p>
                    {c.missingGrades.length > 0 && (
                      <p className="text-destructive">Sem nota: {c.missingGrades.join(", ")}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
            <Button
              className="w-full"
              disabled={!checks || checks.length === 0 || !checks.every(subjectReady) || closing}
              onClick={confirmClose}
            >
              {closing ? "Fechando..." : "Fechar semestre"}
            </Button>
          </DialogContent>
        </Dialog>

        <AlertDialog open={!!reopenTarget} onOpenChange={(open) => !open && setReopenTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Reabrir o {reopenTarget?.semester}º semestre — {reopenTarget?.cls.name}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                A turma volta para o {reopenTarget?.semester}º semestre, que fica ativo de novo. Os
                vínculos vazios do semestre seguinte serão removidos. Só é possível reabrir se o
                semestre seguinte não tiver notas nem chamadas lançadas.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={confirmReopen} disabled={reopening}>
                {reopening ? "Reabrindo..." : "Reabrir semestre"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </main>
    </div>
  );
};

export default Turmas;
