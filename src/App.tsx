import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import NotFound from "./pages/NotFound";
import ProfessorDashboard from "./pages/professor/ProfessorDashboard";
import Alunos from "./pages/professor/Alunos";
import Turmas from "./pages/professor/Turmas";
import TurmaDetalhes from "./pages/professor/TurmaDetalhes";
import ConfigurarSemestre from "./pages/professor/ConfigurarSemestre";
import Cursos from "./pages/professor/Cursos";
import Materias from "./pages/professor/Materias";
import Presenca from "./pages/professor/Presenca";
import Horarios from "./pages/professor/Horarios";
import CoordenadorDashboard from "./pages/coordenador/CoordenadorDashboard";
import Professores from "./pages/coordenador/Professores";
import PrimeiroAcesso from "./pages/PrimeiroAcesso";
import ResetPassword from "./pages/ResetPassword";
import AlunoDashboard from "./pages/aluno/AlunoDashboard";
import AlunoTurmaDetalhes from "./pages/aluno/AlunoTurmaDetalhes";
import ProtectedRoute from "./components/ProtectedRoute";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/primeiro-acesso" element={<PrimeiroAcesso />} />
          <Route path="/reset-password" element={<ResetPassword />} />

          {/* Qualquer sessão autenticada */}
          <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />

          {/* Coordenador */}
          <Route path="/coordenador" element={<ProtectedRoute allow={["coordenador"]}><CoordenadorDashboard /></ProtectedRoute>} />
          <Route path="/coordenador/professores" element={<ProtectedRoute allow={["coordenador"]}><Professores /></ProtectedRoute>} />

          {/* Professor */}
          <Route path="/professor" element={<ProtectedRoute allow={["professor"]}><ProfessorDashboard /></ProtectedRoute>} />

          {/* Professor e coordenador */}
          <Route path="/professor/alunos" element={<ProtectedRoute allow={["professor", "coordenador"]}><Alunos /></ProtectedRoute>} />
          <Route path="/professor/turmas" element={<ProtectedRoute allow={["professor", "coordenador"]}><Turmas /></ProtectedRoute>} />
          <Route path="/professor/turmas/:id" element={<ProtectedRoute allow={["professor", "coordenador"]}><TurmaDetalhes /></ProtectedRoute>} />
          <Route path="/professor/turmas/:id/semestre" element={<ProtectedRoute allow={["professor", "coordenador"]}><ConfigurarSemestre /></ProtectedRoute>} />
          {/* Notas agora vivem nos detalhes da turma; mantém o link antigo funcionando */}
          <Route path="/professor/notas" element={<Navigate to="/professor/turmas" replace />} />
          <Route path="/professor/presenca" element={<ProtectedRoute allow={["professor", "coordenador"]}><Presenca /></ProtectedRoute>} />
          <Route path="/professor/horarios" element={<ProtectedRoute allow={["professor", "coordenador"]}><Horarios /></ProtectedRoute>} />

          {/* Catálogo acadêmico: escrita é do coordenador */}
          <Route path="/professor/cursos" element={<ProtectedRoute allow={["coordenador"]}><Cursos /></ProtectedRoute>} />
          <Route path="/professor/materias" element={<ProtectedRoute allow={["coordenador"]}><Materias /></ProtectedRoute>} />

          {/* Aluno */}
          <Route path="/aluno" element={<ProtectedRoute allow={["aluno"]}><AlunoDashboard /></ProtectedRoute>} />
          <Route path="/aluno/turmas/:id" element={<ProtectedRoute allow={["aluno"]}><AlunoTurmaDetalhes /></ProtectedRoute>} />
          {/* Telas antigas de notas/frequência foram unificadas nos detalhes da turma */}
          <Route path="/aluno/turmas" element={<Navigate to="/aluno" replace />} />
          <Route path="/aluno/notas" element={<Navigate to="/aluno" replace />} />
          <Route path="/aluno/frequencia" element={<Navigate to="/aluno" replace />} />

          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
