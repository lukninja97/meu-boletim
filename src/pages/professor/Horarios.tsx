import { activeClassSubjects } from "@/lib/semester";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft } from "lucide-react";
import { useRoles } from "@/hooks/use-roles";
import { ReadOnlyNotice } from "@/components/ReadOnlyNotice";
import ClassScheduleEditor, { type ScheduleSubject } from "@/components/ClassScheduleEditor";

type ClassOption = { id: string; name: string; semester: number };

const Horarios = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isProfessor, isCoordenador, loading } = useRoles();
  // Professor e coordenador montam o horário da turma; notas e presença
  // continuam exclusivas do professor. Durante o carregamento dos papéis não
  // mostramos o aviso de leitura para não piscar na tela.
  const readOnly = !loading && !isProfessor && !isCoordenador;
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [classId, setClassId] = useState(() => searchParams.get("turma") ?? "");
  const [subjects, setSubjects] = useState<ScheduleSubject[]>([]);

  useEffect(() => {
    supabase
      .from("classes")
      .select("id, name, semester")
      .order("name")
      .then(({ data }) => setClasses(data || []));
  }, []);

  useEffect(() => {
    if (!classId) {
      setSubjects([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data: links } = await activeClassSubjects(classId);
      const ids = (links || []).map((l) => l.subject_id);
      const { data: subs } = ids.length
        ? await supabase.from("subjects").select("id, name, code").in("id", ids).order("name")
        : { data: [] as ScheduleSubject[] };
      if (!cancelled) setSubjects(subs || []);
    })();
    return () => {
      cancelled = true;
    };
  }, [classId]);

  const selectedClass = classes.find((c) => c.id === classId);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center gap-4">
          <Button variant="outline" onClick={() => navigate(-1)}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <h1 className="text-2xl font-bold text-foreground">Horários</h1>
        </div>
      </header>
      <main className="container mx-auto px-4 py-8 space-y-6">
        {readOnly && <ReadOnlyNotice what="os horários são exibidos" />}
        <Card>
          <CardHeader>
            <CardTitle>Escolha a turma</CardTitle>
          </CardHeader>
          <CardContent>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger className="max-w-sm">
                <SelectValue placeholder="Selecione uma turma" />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} — {c.semester}º semestre
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        {selectedClass && (
          <ClassScheduleEditor
            classId={selectedClass.id}
            semester={selectedClass.semester}
            subjects={subjects}
            readOnly={readOnly}
          />
        )}
      </main>
    </div>
  );
};

export default Horarios;
