import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { AppRole } from "@/lib/roles";

/**
 * Papéis do usuário logado (public.user_roles). Usado para decidir o que a UI
 * mostra — a autorização de verdade continua no RLS.
 */
export function useRoles() {
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!active) return;
      if (!user) {
        setRoles([]);
        setLoading(false);
        return;
      }
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      if (!active) return;
      setRoles((data ?? []).map((r) => r.role as AppRole));
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, []);

  return {
    roles,
    loading,
    isCoordenador: roles.includes("coordenador"),
    isProfessor: roles.includes("professor"),
    isAluno: roles.includes("aluno"),
    /** Página inicial do papel (mesma prioridade de src/lib/roles.ts). */
    home: roles.includes("coordenador")
      ? "/coordenador"
      : roles.includes("professor")
        ? "/professor"
        : roles.includes("aluno")
          ? "/aluno"
          : "/auth",
  };
}
