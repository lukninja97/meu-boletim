# Meu Boletim

Boletim escolar online para uma instituição de ensino. O sistema tem três perfis de acesso — **coordenador**, **professor** e **aluno** — e cobre o ciclo acadêmico: cursos e grades, turmas, matrículas, horários, notas, frequência e o fechamento de semestre.

A "estrela-guia" do produto (`.lovable/north-star/north-star.md`) é: **o aluno sabe exatamente como está em cada matéria do seu curso**.

---

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | React 18 + TypeScript, Vite 5, React Router 6 |
| UI | Tailwind CSS 3, shadcn/ui (Radix UI), lucide-react, sonner |
| Estado/dados | Hooks + `supabase-js` (React Query está instalado, mas ainda não é usado nas páginas) |
| Backend | Supabase (Postgres, Auth, Row Level Security, Edge Functions em Deno) |
| Planilhas | `xlsx` (importação de alunos por CSV/Excel) |
| Qualidade | ESLint + TypeScript (`tsc -b` via `vite build`) |
| Origem | Criado no [Lovable](https://lovable.dev), hoje **independente**: banco/Auth em um projeto Supabase próprio (ver [`MIGRACAO.md`](./MIGRACAO.md)) |

> O backend real é o Supabase — não existe servidor Node próprio. A aplicação fala direto com o Postgres via `supabase-js`, e o **RLS** é a camada efetiva de autorização. Nenhuma dependência de runtime do Lovable permanece no código.

---

## Como rodar

### Pré-requisitos

- Node.js 18+ e npm
- O [Supabase CLI](https://supabase.com/docs/guides/cli) já vem como devDependency: use `npx supabase ...` (ou `npm run db:push`, `npm run functions:deploy`)

### Variáveis de ambiente

Copie o modelo e preencha com os dados do seu projeto:

```bash
cp .env.example .env
```

```env
VITE_SUPABASE_URL="https://seu-projeto.supabase.co"
VITE_SUPABASE_PUBLISHABLE_KEY="sua-chave-anon-publicavel"
```

- `VITE_SUPABASE_PUBLISHABLE_KEY` é a chave **anon/public**: pode ir para o browser, mas nunca use a `service_role` no frontend.
- O `.env` está no `.gitignore`; use `.env.example` como referência.
- Trocar de projeto Supabase exige apenas mudar essas duas variáveis — nenhum código muda.

### Instalação e desenvolvimento

```bash
git clone <url-do-repositorio>
cd meu-boletim
npm install
npm run dev
```

O Vite sobe em **http://localhost:8080** (host `::`, porta definida em `vite.config.ts`).

### Scripts

| Script | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento na porta 8080 |
| `npm run build` | Build de produção (`vite build`) |
| `npm run build:dev` | Build em modo development |
| `npm run preview` | Serve o build localmente |
| `npm run lint` | ESLint em todo o projeto |
| `npm run db:test` | Sobe um Postgres temporário e valida schema + RLS |
| `npm run db:push` | Aplica `supabase/migrations` no projeto vinculado |
| `npm run functions:deploy` | Publica todas as Edge Functions |

> Existe apenas `package-lock.json` como lockfile (o antigo `bun.lockb` foi removido).

---

## Perfis e funcionalidades

O papel do usuário vive em `public.user_roles` (`app_role`: `coordenador | professor | aluno`). Após o login, `src/lib/roles.ts` decide a página inicial pela prioridade **coordenador > professor > aluno** — e desvia para `/primeiro-acesso` quando a conta ainda tem a senha provisória.

### Coordenador (`/coordenador`)

- Cadastrar, editar (nome/e-mail) e excluir professores (e o primeiro coordenador do sistema) via `manage-staff`; a conta nasce com senha provisória e `must_change_password`.
- Listar professores e ver quem ainda está "aguardando primeiro acesso".
- Gerenciar o catálogo acadêmico: **cursos** (nome, sigla, total de semestres) e a **grade de cada semestre**, com as **horas da matéria em cada semestre** (a mesma matéria pode atravessar dois semestres); **matérias** (código, nome, carga horária, descrição). Na tela de Cursos, **Importar Plano** carrega o JSON do plano de curso e mostra a prévia antes de gravar; na de Matérias, o ícone de lista exibe as capacidades importadas por tipo.
- Acompanhar (somente leitura) notas e presença — o lançamento é do professor.
- **Gerenciar turmas** como o professor: criar/editar/excluir turma, vincular matérias, escolher o professor de cada uma e matricular alunos. (A turma criada pelo coordenador fica sem professor responsável até ele ser escolhido no seletor.)
- **Gerenciar horários**: montar e alterar a ordem dos blocos de aula de cada turma/dia (mesma tela do professor).

### Professor (`/professor`)

- **Minha semana** (home): horário de segunda a sexta (sábado só quando existe bloco) das turmas em que leciona, com destaque nas próprias aulas e clique para abrir os detalhes da turma.
- **Alunos** (`/professor/alunos`): cadastrar aluno (nome, e-mail) e importar em lote por CSV/Excel (`nome`, `email`). Todos entram com a **senha padrão de primeiro acesso** e são obrigados a definir uma nova senha no primeiro login.
- **Turmas** (`/professor/turmas`): criar turma a partir de um curso/semestre (as matérias da grade entram automaticamente), definir cidade/ano, matricular e remover alunos, vincular/desvincular matérias e escolher o professor responsável por cada uma, editar dados da turma. Mostra o status dos semestres, a checagem de pendências, o botão de **fechar semestre** e o de **reabrir** o semestre anterior (ou o último, quando o curso terminou). Ao fechar, o usuário é levado direto para a configuração do novo semestre.
- **Detalhes da turma** (`/professor/turmas/:id`): progresso das aulas por matéria (calculado pelas chamadas salvas), professores responsáveis, horário da turma, seletor de **semestre** (o ativo ou um concluído, em modo somente leitura) e as abas **Alunos e notas** — matriz aluno × matéria com número de chamada fixo, nota única por matéria e percentual de falta, editável apenas nas matérias do professor logado -, **Critérios** — cadastro dos critérios da matéria pelo professor, avaliação de cada critério por aluno, nota prevista, geração das notas e **Regras de nota** (Tabela de Níveis de Desempenho) — e **Presença**, com o lançamento de chamada da própria turma (mesma tela de `/professor/presenca`, sem precisar escolher a turma). Se o semestre ativo ainda não tem todos os professores e o horário, aparece um aviso com o atalho **Definir professores e horário**.
- **Configurar semestre** (`/professor/turmas/:id/semestre`): depois do fechamento, define o professor de cada matéria do semestre ativo e monta o horário dele. Mostra um checklist (professores e carga semanal) e libera o retorno à turma quando os dois estão prontos. O horário dos semestres anteriores fica preservado.
- **Horários** (`/professor/horarios`): por turma e semestre, montar a ordem dos blocos de aula (matéria + quantidade de aulas, reordenáveis).
- **Presença** (`/professor/presenca`): a chamada é montada a partir do horário do dia selecionado; as faltas são lançadas por bloco, com atalhos para "presente o dia todo", "falta o dia todo", "chegou atrasado" e "saiu mais cedo". A data é escolhida em um calendário que marca com um ponto verde os dias em que a chamada da turma já foi salva (e avisa quando o dia selecionado já tem chamada). Uma chamada lançada no dia errado pode ser excluída com confirmação, removendo os registros daquele dia.
- **Notas**: lançadas dentro dos detalhes da turma, na aba **Alunos e notas** (uma nota por matéria, sem tipo de avaliação nem data) ou geradas a partir dos critérios na aba **Critérios**. O atalho antigo `/professor/notas` redireciona para a lista de turmas.
- **Cursos/Matérias**: as telas são exclusivas do coordenador (a rota exige o papel; o dashboard do professor não expõe esses atalhos).

### Aluno (`/aluno`)

- **Turmas em cards**: a home lista somente as turmas em que o aluno está matriculado (nome, curso, ano, semestre, cidade e situação), com cabeçalho padrão exibindo o nome do aluno e o botão **Sair** à direita.
- **Notas e frequência unificadas** (`/aluno/turmas/:id`): ao clicar no card, a turma abre com uma tabela única por matéria: nota (verde ≥ 50, vermelho abaixo) e percentual de ausência (verde < 10%, amarelo 10–14%, laranja 15–19%, vermelho ≥ 20%), calculado sobre as aulas dadas. Um seletor permite consultar também os semestres já concluídos, em modo somente leitura.

### Primeiro acesso

Contas criadas por coordenador/professor recebem `app_metadata.must_change_password = true`. Ao entrar, o usuário é levado a `/primeiro-acesso` para definir a própria senha; a função `complete-first-access` grava a senha e limpa a flag. Alunos novos usam a senha padrão **`123456`** (`src/lib/default-password.ts`), e a tela de primeiro acesso recusa manter essa senha.

> Não existe autocadastro. A aba "Criar Conta" foi removida da tela de login e o
> signup público está desabilitado no Supabase: contas são criadas apenas pelas
> Edge Functions (`manage-staff`, `create-student`).

---

## Rotas

Todas as rotas internas passam por `src/components/ProtectedRoute.tsx`: exige
sessão, desvia senha provisória para `/primeiro-acesso` e confere o papel do
usuário. A autorização dos dados continua no RLS.

| Rota | Página | Acesso |
| --- | --- | --- |
| `/` | Redireciona conforme a sessão | público |
| `/auth` | Login | público |
| `/primeiro-acesso` | Troca de senha obrigatória | autenticado |
| `/reset-password` | Redefinição de senha via link do e-mail | público (com token) |
| `/dashboard` | Página legada com atalhos para as áreas | autenticado |
| `/coordenador` | Painel do coordenador | coordenador |
| `/coordenador/professores` | Gestão de professores | coordenador |
| `/professor` | Painel do professor | professor |
| `/professor/alunos` | Alunos (CRUD + importação) | professor e coordenador |
| `/professor/turmas` | Turmas, matrículas, matérias, fechamento | professor e coordenador |
| `/professor/turmas/:id` | Detalhes da turma: progresso, professores, horário e notas | professor e coordenador |
| `/professor/turmas/:id/semestre` | Configurar professores e horário do semestre ativo | professor e coordenador |
| `/professor/horarios` | Grade de horários por turma e semestre | professor e coordenador |
| `/professor/presenca` | Chamada | professor (coordenador só visualiza) |
| `/professor/notas` | Redireciona para `/professor/turmas` (notas agora ficam nos detalhes) | professor e coordenador |
| `/professor/cursos` | Cursos e grade curricular | coordenador |
| `/professor/materias` | Matérias e carga horária | coordenador |
| `/aluno` | Painel do aluno com as turmas em cards | aluno |
| `/aluno/turmas/:id` | Notas e frequência unificadas da turma | aluno |
| `/aluno/turmas`, `/aluno/notas`, `/aluno/frequencia` | Redirecionam para `/aluno` (telas antigas unificadas) | aluno |
| `*` | 404 | público |

As rotas internas usam o mesmo `ProtectedRoute`: exige sessão, desvia senha
provisória e confere o papel. A proteção de dados efetiva continua no RLS.

---

## Estrutura do projeto

```text
meu-boletim/
├── src/
│   ├── App.tsx                     # Rotas e providers
│   ├── main.tsx                    # Bootstrap do React
│   ├── index.css                   # Tokens/Tailwind + estilos globais
│   ├── components/                 # AttendanceCall, ClassScheduleEditor, GradesMatrix etc.
│   ├── components/ui/              # Componentes shadcn/ui (gerados)
│   ├── hooks/                      # use-toast, use-mobile
│   ├── integrations/supabase/
│   │   ├── client.ts               # Cliente Supabase tipado (env-based)
│   │   └── types.ts                # Tipos gerados do banco
│   ├── lib/
│   │   ├── roles.ts                # Papel do usuário e página inicial
│   │   ├── semester.ts             # Matérias ativas, checagem, fechamento e reabertura de semestre
│   │   ├── absence.ts              # % de ausência e faixas de cor
│   │   ├── workload.ts             # Conversão horas ⇄ aulas (45 min)
│   │   └── utils.ts                # cn()
│   └── pages/
│       ├── Auth.tsx, PrimeiroAcesso.tsx, ResetPassword.tsx, Dashboard.tsx, Index.tsx
│       ├── coordenador/            # Painel + Professores
│       ├── professor/              # Painel, Alunos, Turmas, Cursos, Matérias,
│       │                           # Horários, Presença, Detalhes da turma,
│       │                           # Configurar semestre
│       └── aluno/                  # Painel com turmas + detalhes (notas e frequência)
├── supabase/
│   ├── config.toml                 # project_id local e verify_jwt das funções
│   ├── functions/                  # Edge Functions (Deno)
│   │   ├── create-student/
│   │   ├── list-students/
│   │   ├── delete-student/
│   │   ├── manage-staff/
│   │   └── complete-first-access/
│   ├── migrations/                 # Baseline + migrações incrementais (RPCs, semestre, horário)
│   ├── migrations_legacy/          # Histórico Lovable (não aplicar)
│   └── tests/                      # Stubs do Supabase + testes de RLS
├── scripts/
│   ├── test-schema.ps1             # Valida schema/RLS em Postgres temporário
│   └── migrate-data.ps1            # Copia dados entre projetos Supabase
├── .env.example                    # Modelo das variáveis do Vite
├── MIGRACAO.md                     # Runbook de saída do Lovable Cloud
└── vite.config.ts                  # Porta 8080 e alias "@" → ./src
```

---

## Modelo de dados

Todas as tabelas ficam em `public` e usam UUID como PK.

| Tabela | Campos principais | Papel |
| --- | --- | --- |
| `profiles` | `id` (= `auth.users.id`), `full_name`, `avatar_url` | Perfil exibido na UI; criado por trigger no signup |
| `user_roles` | `user_id`, `role` (`coordenador/professor/aluno`) | Papéis; único por (`user_id`, `role`) |
| `courses` | `name`, `code`, `total_semesters`, `total_hours`, `eixo_tecnologico`, `habilitation` | Curso e duração |
| `course_subjects` | `course_id`, `semester_number`, `subject_id`, `workload_hours` | Grade curricular por semestre (horas do semestre na matéria) |
| `subjects` | `code` (único), `name`, `description`, `workload_hours`, `min_desirable_percent`, `total_lessons` (gerado) | Catálogo de matérias |
| `subject_capabilities` | `subject_id`, `kind` (`basica/tecnica/socioemocional`), `position`, `description` | Capacidades do plano de curso |
| `capability_criteria` | `capability_id`, `kind` (`desejavel/critico`), `position`, `description` | Critérios de avaliação de cada capacidade |
| `criterion_assessments` | `criterion_id`, `student_id`, `class_subject_id`, `met`, `assessed_by`, `assessed_at` | Atendimento de cada critério por aluno |
| `subject_grade_levels` | `subject_id`, `level`, `grade`, `critical_mode/min/max`, `desirable_mode/min/max`, `description` | Tabela de Níveis de Desempenho da matéria |
| `course_plan_imports` | `course_id`, `file_name`, `file_hash`, `ucs_count`, `warnings`, `imported_by` | Histórico de importações do plano de curso |
| `classes` | `name`, `year`, `semester` (1–12), `course_id`, `city`, `teacher_id`, `course` (legado) | Turmas |
| `class_semesters` | `class_id`, `semester_number`, `status` (`pendente/ativo/concluido`), `closed_at` | Progresso do curso dentro da turma (um ativo por turma) |
| `class_subjects` | `class_id`, `subject_id`, `semester_number`, `teacher_id`, `workload_hours` | Vínculo turma ↔ matéria (e professor responsável) |
| `enrollments` | `student_id`, `class_id`, `status` (`active/inactive/completed`), `roll_number` | Matrículas |
| `grades` | `student_id`, `class_subject_id`, `grade_value` (0–100), `observations` | Notas (uma por matéria) |
| `attendance` | `student_id`, `class_subject_id`, `attendance_date`, `total_classes`, `missed_classes`, `present`, `status` | Frequência por dia/matéria |
| `class_schedules` | `class_id`, `subject_id`, `semester_number`, `day_of_week` (1–6), `lessons_count` (0–20), `order_index` | Blocos de aula por dia e semestre |

Relações em resumo:

```text
courses 1─N course_subjects N─1 subjects
courses 1─N classes 1─N class_subjects N─1 subjects
classes 1─N enrollments N─1 profiles (aluno)
classes 1─N class_semesters
class_subjects 1─N grades     N─1 profiles (aluno)
class_subjects 1─N attendance N─1 profiles (aluno)
classes 1─N class_schedules   N─1 subjects
user_roles N─1 profiles
```

Índices úteis já criados: `user_id` de papéis, `student_id`/`class_id` de matrículas, `student_id` de notas e frequência, `class_id` de `class_subjects`, `class_schedules(class_id, semester_number, day_of_week, order_index)`, além de índices únicos para notas (`student_id, class_subject_id`) e frequência (`student_id, class_subject_id, attendance_date`).

### RLS (resumo)

| Tabela | Aluno | Professor | Coordenador |
| --- | --- | --- | --- |
| `profiles` | vê/edita o próprio | vê todos | vê todos |
| `user_roles` | vê o próprio | vê todos | vê todos |
| `classes` | vê as turmas em que está matriculado | gerencia | gerencia |
| `subjects` | vê | vê | gerencia |
| `courses` / `course_subjects` | vê | vê | gerencia |
| `subject_capabilities` | vê | vê | gerencia |
| `capability_criteria` | vê | vê | gerencia |
| `course_plan_imports` | — | — | gerencia |
| `class_subjects` | vê as da sua turma | gerencia | gerencia |
| `class_semesters` | vê os da sua turma | gerencia | gerencia |
| `enrollments` | vê as próprias | gerencia | gerencia |
| `grades` | vê as próprias | gerencia | vê |
| `attendance` | vê a própria | gerencia | vê |
| `class_schedules` | vê os da sua turma | gerencia | gerencia |

As funções de checagem usam `public.has_role(auth.uid(), 'papel')` (`SECURITY DEFINER`).

---

## Regras de negócio

**Notas**
- Escala **0 a 100** (a escala original 0–10 foi substituída).
- **Uma nota por matéria**: chave de unicidade `(student_id, class_subject_id)`, sem tipo de avaliação nem data — o lançamento é um *upsert*.
- Cada semestre tem seu próprio `class_subject`, então fechar o semestre abre espaço para novas notas sem sobrescrever as anteriores.
- Na matriz de notas o professor edita apenas as próprias matérias; as demais aparecem somente leitura. Coordenador consulta tudo. (O RLS ainda permite escrita a qualquer professor — endurecer é um próximo passo.)
- Na visão do aluno a nota é exibida diretamente; **≥ 50** aparece em verde, abaixo em vermelho.

**Carga horária**
- `total_lessons = round(workload_hours * 60 / 45)` — cada aula tem **45 minutos** (`src/lib/workload.ts`).
- A carga também existe **por semestre**: `course_subjects.workload_hours` e
  `class_subjects.workload_hours`. Uma matéria pode atravessar dois semestres (no curso DEV,
  `PEND` 75+75, `PPDM` 60+60, `PSOF2` 45+45). Quando o vínculo tem `workload_hours`, ela manda;
  quando não, vale o total da matéria (`semesterLessons` em `src/lib/workload.ts`).
- O trigger `class_subjects_fill_workload` copia a carga da grade ao criar o vínculo, para
  nenhum caminho (tela, chamada, fechamento) ficar sem ela.

**Plano de curso e capacidades**
- O extrator `tools/plano-curso/extract.py` lê o PDF do plano e gera um JSON com as UCs,
  os destinos na grade (`targets`: código, semestre, horas) e as capacidades. Ele usa
  `pdfplumber`, fatia páginas com duas UCs e separa as colunas pela reta da tabela.
- A tela **Cursos → Importar Plano** mostra a prévia (nova/já existe/horas diferentes) e chama
  a RPC transacional `import_course_plan`. Ela reaproveita matérias pelo **código** e atualiza as
  capacidades pela chave (matéria, tipo, posição); reimportar não duplica e **preserva os
  critérios** das capacidades que continuam no plano.
- `PBE1`/`PBE2` e `PSOF1`/`PSOF2` são matérias distintas com as mesmas capacidades da UC
  dividida; `PEND`, `PPDM` e `PSOF2` aparecem em dois semestres com a carga repartida.
- No curso DEV: 12 UCs, 1.200h, 113 capacidades básicas/técnicas + 51 socioemocionais.

**Critérios e notas**
- Cada critério pertence a uma capacidade e é **Desejável** ou **Crítico** (tabela
  `capability_criteria`). O Crítico é obrigatório: se não for atendido, a capacidade não é
  atingida.
- Toda capacidade precisa de **pelo menos um critério**. As capacidades importadas nascem sem
  critério e ficam pendentes. O **professor da matéria** cadastra os critérios na aba
  **Critérios** da turma (**Editar critérios**); a coordenação também pode fazer em **Matérias**.
  O banco impede excluir o último critério de uma capacidade e a RLS limita o professor às
  matérias que leciona.
- Enquanto houver capacidade sem critério, o trigger `grades_require_criteria` **bloqueia o
  lançamento de notas** da matéria com uma mensagem clara. A view
  `subject_criteria_status` resume capacidades, critérios e pendências por matéria.
- **Avaliação por aluno**: a aba **Critérios** da turma grava o atendimento de cada
  critério em `criterion_assessments` (um registro por aluno/vínculo/critério). Na primeira
  avaliação, os critérios **Críticos** já vêm marcados como atingidos; desmarque os não
  atingidos. Toda a avaliação é gravada (atingido ou não), o que distingue "sem avaliação"
  de "avaliado com zero critérios".
- **Avaliação por critério**: o botão **Avaliar por critério** abre a matriz critério × aluno,
  com os critérios listados em linha e os alunos em coluna. Os botões **Todos**/**Nenhum**
  marcam a turma inteira num critério; só as células alteradas são salvas, então quem não for
  tocado continua sem avaliação. Usa as RPCs `class_criteria_matrix` e
  `save_class_criterion_assessments`.
- **Regras de nota (Tabela de Níveis de Desempenho)**: a mesma aba tem **Regras de nota**.
  Cada nível (`subject_grade_levels`) define uma faixa de critérios críticos e/ou
  desejáveis e a nota. O aluno recebe o nível de maior número que casar; o botão **Usar
  tabela de exemplo** cria o modelo de 10 níveis (100 a 10). A tabela é por matéria e vale
  para todas as turmas dela.
- **Sem tabela de níveis**, vale a fórmula alternativa: capacidade atingida com **todos os
  críticos** e o mínimo de desejáveis (`subjects.min_desirable_percent`, padrão 60%); nota =
  porcentagem de capacidades atingidas (0–100).
- `save_criterion_assessments` salva um aluno e atualiza a nota; `generate_grades_from_criteria`
  recalcula a matéria e grava em `grades`. As RPCs `student_capability_status`,
  `student_grade_result`, `resolve_grade_level`, `class_criteria_summary` e
  `student_criteria_detail` alimentam a tela e os previews.
- Detalhes em `docs/criterios-e-notas.md`.

**Frequência**
- Percentual de ausência = `faltas / aulas dadas na matéria` (chamadas registradas). Usar a carga total distorcia o número no começo do semestre.
- Registro é agregado por dia e matéria (somatório dos blocos do horário). `status` é texto livre: `presente`, `parcial`, `falta`, `atraso`, `saida_antecipada`.
- O calendário de presença marca as datas já lançadas com a RPC `attendance_dates(p_class_id)`, que devolve só as datas distintas. Consultar `attendance` direto parava no limite de 1000 linhas do PostgREST e escondia os lançamentos mais recentes.
- Aulas dadas e faltas por aluno vêm das RPCs `class_taught_lessons(p_class_id)` e `class_missed_by_student(p_class_id)`, que agregam no banco. Sem isso, a tela de turma (barra de progresso, notas e fechamento do semestre) contava apenas as primeiras 1000 presenças da turma.
- Faixas de cor em `src/lib/absence.ts`: < 10% verde, 10–14% amarelo, 15–19% laranja, ≥ 20% vermelho.

**Número de chamada**
- Fica gravado em `enrollments.roll_number`, vinculado à matrícula (turma + aluno), não à posição na tela.
- A migração inicial preencheu por ordem alfabética dentro da turma; novas matrículas recebem `max(roll_number) + 1` via trigger `assign_enrollment_roll_number`.
- Quando um aluno sai, os números dos demais **não mudam** (a sequência pode ficar com buracos, como em uma lista de chamada real). O índice único `(class_id, roll_number)` evita duplicidade.

**Semestre**
- Toda turma nasce no 1º semestre do curso; `class_semesters` é criado para todos os semestres do curso, com apenas um `ativo` por turma.
- O vínculo turma-matéria é único por `(class_id, subject_id, semester_number)`, então a mesma matéria pode se repetir em semestres diferentes sem quebrar o fechamento.
- **Fechamento** (`close_semester`, transacional): cada matéria ativa precisa ter aulas dadas ≥ as aulas da carga **do semestre** (`coalesce(vinculo.workload_hours, materia.workload_hours)`) e nenhum aluno matriculado sem nota. A RPC valida tudo antes de gravar, marca o semestre atual como `concluido`, ativa o próximo, atualiza `classes.semester` e cria os vínculos de `class_subjects` do próximo semestre a partir da grade do curso, levando junto a carga do semestre. Matérias repetidas herdam o professor do semestre anterior; as demais ficam sem professor até o coordenador definir. No último semestre, o curso é considerado concluído.
- **Reabertura** (`reopen_semester`): reabre o semestre anterior ao ativo (ou o último, quando o curso terminou), desde que o semestre seguinte não tenha notas nem chamadas. Remove os vínculos vazios do semestre seguinte, devolve o status para `pendente` e volta `classes.semester`.
- **Pós-fechamento**: a UI leva direto para `/professor/turmas/:id/semestre`, onde se define o professor de cada nova matéria e se monta o horário do semestre. A tela de detalhes também mostra um aviso enquanto faltar professor ou horário.
- O horário é versionado por `class_schedules.semester_number`: fechar o semestre não apaga o horário anterior, e a chamada do novo semestre só carrega os blocos dele.
- Notas, presenças e aulas dadas do semestre concluído ficam preservadas. As telas de turma (professor e aluno) têm um seletor de semestre para consultá-las; semestre concluído é somente leitura e a aba Presença só é liberada após reabrir.

---

## Edge Functions

Localizadas em `supabase/functions` (Deno). Todas usam `SUPABASE_SERVICE_ROLE_KEY` no servidor e validam o JWT do chamador.

| Função | Quem pode chamar | O que faz |
| --- | --- | --- |
| `create-student` | professor ou coordenador | Cria usuário no Auth (`email_confirm: true`, `must_change_password: true`) e atribui o papel `aluno`; remove a conta se a atribuição falhar. A UI envia a senha padrão `123456` |
| `list-students` | professor ou coordenador | Lista perfis de alunos + e-mails (via Admin API) |
| `delete-student` | professor ou coordenador | Exclui a conta do aluno (após confirmar que o alvo é `aluno`) |
| `manage-staff` | coordenador | `list` professores; `create` professor/coordenador; `update` nome/e-mail de professor; `delete` professor (vínculos como `teacher_id` ficam nulos). Sem coordenador existente, permite criar o primeiro (bootstrap). Cria contas com `must_change_password` |
| `complete-first-access` | qualquer autenticado | Define a nova senha e limpa `must_change_password` |

Deploy:

```bash
npx supabase link --project-ref <project-ref>
npx supabase functions deploy
```

`supabase/config.toml` fixa `verify_jwt = false` para as cinco funções — as chaves
públicas novas (`sb_publishable_...`) não são JWT, então o gateway não consegue
validá-las. Cada função valida o token por conta própria com
`admin.auth.getUser(jwt)` e checa o papel antes de usar `service_role`.

---

## Banco de dados e migrações

Há **uma única trilha de migração ativa**:

```
supabase/migrations/20261118000000_baseline.sql
```

Ela consolida o estado final do schema: 12 tabelas, enum `app_role`
(`coordenador | professor | aluno`), funções `has_role`/`handle_new_user`,
trigger de criação de perfil e 34 políticas de RLS — incluindo a regra de que
**papéis só são atribuídos pelas Edge Functions** (não existe policy de `INSERT`
em `user_roles`).

As trilhas antigas (`supabase/migrations` original e `drizzle/migrations`) foram
preservadas em `supabase/migrations_legacy/` apenas como histórico. Não as
aplique em um banco novo.

### Validar antes de aplicar

```bash
npm run db:test
```

O script sobe um Postgres temporário com `initdb` (sem serviço nem admin),
cria os stubs do Supabase (`auth.users`, `auth.uid()`, roles `anon`/
`authenticated`/`service_role`), aplica o baseline e roda `supabase/tests/rls.sql`.
Os testes cobrem isolamento do aluno, escrita do professor, escrita do
coordenador, bloqueio de auto-promoção e ausência de acesso anônimo.

### Aplicar

```bash
npx supabase db push
```

Ou cole o baseline no SQL Editor do projeto. O passo a passo completo de troca de
projeto está em [`MIGRACAO.md`](./MIGRACAO.md).

---

## Segurança

- **RLS habilitado em todas as tabelas**; a autorização não depende do frontend.
- Papéis ficam fora de `profiles` (tabela dedicada `user_roles`), evitando escalada direta pelo usuário.
- **Nenhum cliente atribui papéis**: não há policy de `INSERT` em `user_roles`; a atribuição é feita apenas pelas Edge Functions com `service_role`.
- Contas criadas pela gestão nascem com senha provisória e troca obrigatória.
- Edge Functions validam JWT e papel antes de usar o cliente administrativo.
- A chave no `.env` é a publicável; a `service_role` existe apenas no runtime das funções.

---

## Diagnóstico do projeto

### Correções aplicadas

1. **Atribuição de papéis restrita.** A policy `"Professors can insert roles"` não existe mais no baseline: papéis passam a ser atribuídos apenas pelas Edge Functions com `service_role`, fechando a escalada de privilégio para `coordenador`.
2. **Coordenador pode usar a página de Alunos.** `create-student`, `list-students` e `delete-student` aceitam `professor` **ou** `coordenador`.
3. **Migrações consolidadas.** As duas trilhas (Supabase + Drizzle) viraram um baseline único, validado por testes de RLS (`npm run db:test`).
4. **Desacoplamento do Lovable.** Dependências `@lovable.dev/*` e o storage de sessão do editor foram removidos; o cliente usa `localStorage` e apenas variáveis de ambiente.
5. **Redefinição de senha.** Nova rota `/reset-password` e link "Esqueci minha senha" no login.
6. **Guarda de rota por papel.** `ProtectedRoute` aplicado a todas as rotas internas: sessão obrigatória, senha provisória desviada para `/primeiro-acesso` e cada área restrita ao seu papel (coordenador, professor ou aluno).
7. **Coordenador gerencia turmas e horários.** O RLS passou de leitura para escrita em turmas, semestres, matrículas, vínculos turma-matéria e horários; notas e presença continuam exclusivas do professor.

### Pendências

**Alta**

1. `classes.course` (texto) está marcado como deprecado, mas ainda é escrito por Turmas e lido pelo painel/detalhes do aluno. Migre as leituras para o join com `courses` e remova a coluna.

**Média**
2. `/dashboard` ainda anuncia funcionalidades genéricas e permite navegar para qualquer área. Pode virar um redirect para `homeForUser`.
3. **RLS de notas ainda é permissivo**: qualquer professor pode escrever em qualquer matéria. A UI já limita às próprias matérias; falta endurecer a policy (por `class_subjects.teacher_id = auth.uid()`). React Query está instalado e não é usado — padronizar cache/estado ajudaria as telas que encadeiam muitas consultas.
4. Limiares de aprovação (50) e de ausência (10/15/20) estão espalhados em componentes; centralizar em `src/lib`.

**Baixa**
5. Dependências de scaffolding sem uso direto (recharts, react-hook-form, date-fns, embla, vaul etc.) aumentam o install; podem ser removidas com os componentes shadcn correspondentes.
6. Não há testes automatizados de UI nem CI; existem `npm run lint` e `npm run db:test` (schema/RLS). O lint ainda acusa `no-explicit-any` em páginas antigas.

---

## Próximos passos sugeridos

1. Transformar `/dashboard` em redirect para `homeForUser`.
2. Remover `classes.course` e ajustar as telas do aluno para usar `courses`.
3. Padronizar acesso a dados (React Query) e constantes de negócio.
4. Adicionar testes de regras (média, frequência, fechamento de semestre) e um workflow de lint/build.
5. Desligar o projeto antigo no Lovable Cloud após validar a migração.

---

## Independência do Lovable

O código não depende mais de runtime do Lovable:

- `@lovable.dev/vite-plugin-dev-server-bridge`, `@lovable.dev/vite-plugin-hmr-gate` e `lovable-tagger` foram removidos;
- o storage de sessão que conversava com o editor (`previewAuthStorage.ts`) foi substituído pelo `localStorage` padrão;
- metatags de Open Graph do Lovable saíram do `index.html`;
- o schema vive em uma trilha única em `supabase/migrations`.

O passo a passo para criar o projeto Supabase próprio, copiar os dados e apontar o
frontend está em [`MIGRACAO.md`](./MIGRACAO.md). O arquivo
`.lovable/north-star/north-star.md` é mantido apenas como registro do produto e
pode ser removido quando o editor não for mais usado.
