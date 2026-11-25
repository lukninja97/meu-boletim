import { useNavigate } from "react-router-dom";
import { ArrowLeft, LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface StudentHeaderProps {
  studentName: string;
  title: string;
  subtitle?: string;
  /** Mostra o botão de voltar à esquerda. */
  onBack?: () => void;
  backLabel?: string;
}

/**
 * Cabeçalho padrão da área do aluno: título/voltar à esquerda e, à direita,
 * o nome do aluno e o botão de sair.
 */
const StudentHeader = ({
  studentName,
  title,
  subtitle,
  onBack,
  backLabel = "Voltar",
}: StudentHeaderProps) => {
  const navigate = useNavigate();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    toast.success("Logout realizado com sucesso!");
    navigate("/auth");
  };

  return (
    <header className="border-b bg-card">
      <div className="container mx-auto flex flex-wrap items-center justify-between gap-4 px-4 py-4">
        <div className="min-w-0">
          {onBack && (
            <Button variant="ghost" size="sm" className="-ml-2 mb-1" onClick={onBack}>
              <ArrowLeft className="mr-1 h-4 w-4" />
              {backLabel}
            </Button>
          )}
          <h1 className="truncate text-2xl font-bold text-foreground">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-3">
          <div className="min-w-0 text-right">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Aluno</p>
            <p className="max-w-[240px] truncate text-sm font-semibold text-foreground">
              {studentName || "—"}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Sair
          </Button>
        </div>
      </div>
    </header>
  );
};

export default StudentHeader;
