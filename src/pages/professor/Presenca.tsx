import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft } from "lucide-react";
import { useRoles } from "@/hooks/use-roles";
import AttendanceCall from "@/components/AttendanceCall";

const Presenca = () => {
  const navigate = useNavigate();
  const { home } = useRoles();
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [classId, setClassId] = useState("");

  useEffect(() => {
    supabase.from("classes").select("id,name").order("name").then(({ data }) => setClasses(data || []));
  }, []);

  const classSelector = (
    <div className="space-y-2">
      <Label>Turma</Label>
      <Select value={classId} onValueChange={setClassId}>
        <SelectTrigger><SelectValue placeholder="Escolha a turma" /></SelectTrigger>
        <SelectContent>{classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <Button variant="ghost" onClick={() => navigate(home)} className="mb-2">
            <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <h1 className="text-2xl font-bold text-foreground">Lançar Presença</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 space-y-6">
        {classId ? (
          <AttendanceCall classId={classId} classSelector={classSelector} />
        ) : (
          <Card>
            <CardContent className="pt-6">{classSelector}</CardContent>
          </Card>
        )}
      </main>
    </div>
  );
};

export default Presenca;
