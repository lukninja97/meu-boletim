import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { homeForUser } from "@/lib/roles";
import { KeyRound, MailWarning } from "lucide-react";

type Status = "checking" | "ready" | "invalid";

const ResetPassword = () => {
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>("checking");
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [resendEmail, setResendEmail] = useState("");
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || session) {
        setEmail(session?.user.email ?? null);
        setStatus("ready");
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setEmail(session.user.email ?? null);
        setStatus("ready");
      } else if (!window.location.hash.includes("access_token")) {
        // Sem sessão e sem token no hash: link expirado, já usado ou aberto direto.
        setStatus("invalid");
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      return toast({ title: "A senha precisa ter pelo menos 6 caracteres", variant: "destructive" });
    }
    if (password !== confirm) {
      return toast({ title: "As senhas não conferem", variant: "destructive" });
    }

    setSaving(true);
    const { data, error } = await supabase.auth.updateUser({ password });
    setSaving(false);

    if (error) {
      return toast({ title: "Erro ao salvar a senha", description: error.message, variant: "destructive" });
    }

    toast({ title: "Senha alterada com sucesso" });
    navigate(data.user ? await homeForUser(data.user.id) : "/auth");
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResending(true);
    const { error } = await supabase.auth.resetPasswordForEmail(resendEmail, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setResending(false);
    if (error) {
      return toast({ title: "Erro ao enviar o link", description: error.message, variant: "destructive" });
    }
    toast({ title: "Link enviado", description: "Confira a caixa de entrada e o spam." });
  };

  if (status === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <p className="text-muted-foreground">Verificando o link...</p>
      </div>
    );
  }

  if (status === "invalid") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MailWarning className="h-5 w-5 text-destructive" /> Link inválido ou expirado
            </CardTitle>
            <CardDescription>
              Informe seu e-mail para receber um novo link de redefinição.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleResend} className="space-y-2">
              <Label htmlFor="resend-email">E-mail</Label>
              <Input
                id="resend-email"
                type="email"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                required
              />
              <Button type="submit" className="w-full" disabled={resending}>
                {resending ? "Enviando..." : "Enviar novo link"}
              </Button>
            </form>
            <Link to="/auth" className="block text-center text-sm text-muted-foreground hover:underline">
              Voltar para o login
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" /> Definir nova senha
          </CardTitle>
          <CardDescription>
            {email ? `Nova senha para ${email}` : "Escolha a nova senha da sua conta."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-password">Nova senha</Label>
              <Input
                id="new-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirmar senha</Label>
              <Input
                id="confirm-password"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
                minLength={6}
              />
            </div>
            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? "Salvando..." : "Salvar senha"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};

export default ResetPassword;
