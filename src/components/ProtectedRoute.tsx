import { ReactNode, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { AppRole, homeForUser } from "@/lib/roles";

interface ProtectedRouteProps {
  /** Papéis autorizados. Sem `allow`, basta estar autenticado. */
  allow?: AppRole[];
  children: ReactNode;
}

type State =
  | { status: "loading" }
  | { status: "ok" }
  | { status: "redirect"; to: string };

/**
 * Guarda de rota: exige sessão, trata a senha provisória e confere o papel.
 * A checagem de dados continua no RLS — isto é para a UI não abrir telas que
 * vão falhar por permissão.
 */
const ProtectedRoute = ({ allow, children }: ProtectedRouteProps) => {
  const location = useLocation();
  const [state, setState] = useState<State>({ status: "loading" });
  const allowKey = allow ? allow.join(",") : "";

  useEffect(() => {
    let active = true;

    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!active) return;

      if (!user) {
        setState({ status: "redirect", to: "/auth" });
        return;
      }

      if (user.app_metadata?.must_change_password) {
        setState({ status: "redirect", to: "/primeiro-acesso" });
        return;
      }

      if (!allowKey) {
        setState({ status: "ok" });
        return;
      }

      const allowed = allowKey.split(",") as AppRole[];
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      if (!active) return;

      const roles = (data ?? []).map((r) => r.role as AppRole);
      if (roles.some((r) => allowed.includes(r))) {
        setState({ status: "ok" });
        return;
      }
      setState({ status: "redirect", to: await homeForUser(user.id) });
    })();

    return () => {
      active = false;
    };
  }, [allowKey, location.pathname]);

  if (state.status === "loading") {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (state.status === "redirect") {
    // Não redireciona para a própria rota (evita laço quando o usuário não tem papel).
    if (state.to === location.pathname) return <>{children}</>;
    return <Navigate to={state.to} replace />;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
