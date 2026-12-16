# Relatórios de frequência e acompanhamento pedagógico

Planejamento da aba **Relatórios** em **Turma → Detalhes da turma**, com emissão de
relatórios assinados digitalmente pelos alunos.

## 1. Objetivo

Listar os alunos de uma turma com o **percentual de falta em cada UC do semestre** e,
a partir das faixas de ausência, permitir emitir dois relatórios oficiais (modelos da
escola em `Downloads`):

| Modelo | Código | Formato | Uso |
| --- | --- | --- | --- |
| Controle de Frequência do Aluno — Guararapes | FR-901-045-V9 | A4 paisagem | Registro de faltas do aluno em uma UC, orientações e ciência de aluno/responsável |
| Acompanhamento Pedagógico — Guararapes | FR-901-045-V8 | A4 paisagem | Relato e ação pedagógica para aluno com baixa assiduidade (uma ou mais UCs) |

## 2. Regras de ausência

Percentual de falta do aluno na UC, comparado com a faixa:

| Faixa | Situação | Cor | Emite relatório? |
| --- | --- | --- | --- |
| `< 5%` | Regular | verde | não |
| `5% a < 10%` | Atenção | amarelo | não |
| `10% a < 15%` | Alerta 10% | laranja | sim |
| `15% a < 20%` | Alerta 15% | laranja | sim |
| `20% a < 25%` | Alerta 20% | vermelho | sim |
| `>= 25%` | Alerta 25% / limite excedido | vermelho | sim |

- A faixa é calculada por **aluno × UC**; a situação do aluno é a **pior faixa** entre
  as UCs do semestre.
- O limite de faltas do modelo é **25%** da carga da UC (`Limite de Faltas` no
  Controle de Frequência).
- Regra de arredondamento: comparar o valor exato (`faltas / referência >= limite`)
  e só arredondar para exibição, para evitar que 9,6% apareça como 10% sem alerta.
- As faixas e cores ficam centralizadas em `src/lib/attendance-reports.ts`, separadas
  de `src/lib/absence.ts` (badges atuais das notas).
- **Denominador (a decidir):** os modelos usam `Total de Aulas` da UC (carga do
  semestre) e limite de 25% sobre ela. Hoje o app calcula falta sobre as **aulas
  dadas** (`absencePercent`). O planejamento assume, para os relatórios oficiais, o
  total de aulas da UC; se a escola usar aulas dadas, basta trocar a referência no
  mesmo módulo.

## 3. Aba Relatórios em TurmaDetalhes

Nova `TabsTrigger value="relatorios"` depois de **Presença**.

### Cabeçalho
- Seletor de semestre já existente na tela (funciona também para semestre concluído,
  em modo consulta/impressão).
- Cards de resumo: alunos regulares, em atenção, em alerta de relatório, e UCs na
  faixa ≥ 25%.
- Filtros: **Todos / Atenção / Alerta**, busca por aluno e filtro por UC.

### Tabela
Linhas = alunos em ordem alfabética; colunas = UCs do semestre + **Situação** + **Ações**.
Cada célula da UC mostra o percentual e um badge com a cor da faixa. A coluna
**Situação** mostra a pior faixa do aluno. Cabeçalho e primeira coluna congelados
(mesmo padrão das outras matrizes).

### Ações
- **Controle de Frequência** (por aluno + UC): gera o relatório com total de aulas,
  limite de 25%, faltas no período (quantidade e %) e tabela de registros
  (data, docente, coordenação, analista de QV, aluno/responsável, data da orientação,
  ação pedagógica). Pode ser emitido para um aluno ou em lote para os alunos em alerta
  da UC.
- **Acompanhamento Pedagógico** (por aluno): inclui as UCs em alerta, os dias de falta
  (`24/07`, `21/08`, …) e o percentual total/texto "Baixa assiduidade". Campos
  editáveis: relato do problema, ação pedagógica, medida (Orientação / Advertência /
  Suspensão — ___ dias), responsável pelo registro.
- **Histórico**: lista de relatórios emitidos/assinados/cancelados do aluno.

### Pré-visualização
Modal em formato A4 paisagem fiel aos modelos, com cabeçalho da escola, logo,
código do formulário, campos preenchidos e bloco de assinaturas. Botões:
**Salvar rascunho**, **Emitir**, **Assinar**, **Imprimir / Salvar PDF** e
**Retificar**.

## 4. Modelo de dados

Migração nova (seguindo o padrão `20261212...`):

```
attendance_reports
  id uuid pk
  class_id uuid -> classes
  semester_number int
  student_id uuid -> auth.users
  report_type text check (controle_frequencia | acompanhamento_pedagogico)
  class_subject_id uuid null -> class_subjects   -- UC no controle de frequência
  band text check (regular | atencao | alerta_10 | alerta_15 | alerta_20 | alerta_25)
  absence_pct numeric(5,2)                        -- retrato no momento da emissão
  missed_lessons int
  reference_lessons int                           -- total de aulas considerado
  status text (rascunho | emitido | assinado_parcial | assinado | cancelado | retificado)
  snapshot jsonb not null                         -- nomes, UCs, dias de falta, cargas
  content jsonb not null default '{}'             -- relato, ação pedagógica, medida, dias
  content_hash text                               -- sha256 do snapshot + content
  issued_by uuid, issued_at timestamptz
  supersedes_report_id uuid null -> attendance_reports
  created_at, updated_at

report_signatures
  id uuid pk
  report_id uuid -> attendance_reports on delete cascade
  role text check (aluno | responsavel_legal | docente | coordenacao | analista_qv)
  signer_name text not null
  signer_user_id uuid null -> auth.users       -- quando assina logado
  method text check (canvas | login)
  signature text                               -- SVG/PNG do traço ou confirmação
  content_hash text not null
  verification_code text not null
  signed_at timestamptz default now()
  unique (report_id, role)
```

- **Snapshot imutável:** ao emitir, o conteúdo é congelado em `snapshot`/`content`.
  Alterações posteriores na chamada não mudam relatório emitido; correções geram um
  novo relatório com `supersedes_report_id`.
- **Rascunho** pode ser editado; a partir de **emitido** só muda status/assinaturas.
- `report_events` (opcional, fase 3): trilha de auditoria (quem emitiu, assinou,
  cancelou e quando).

### Agregação de faltas
A aba não deve ler `attendance` linha a linha (limite de 1000 do PostgREST). Nova RPC:

```
class_attendance_report(p_class_id uuid, p_semester_number int)
  returns table (
    student_id, student_name, class_subject_id, subject_code, subject_name,
    reference_lessons int, missed_lessons int, absence_pct numeric
  )
```

companheira de `class_missed_by_student`/`class_taught_lessons`, e
`student_missed_dates(p_class_id, p_student_id, p_semester_number)` para a lista de
dias usada no Acompanhamento Pedagógico.

### RPCs de gravação
- `issue_attendance_report(...)`: valida permissão (professor da UC ou coordenação),
  recalcula snapshot/hash no servidor e grava o relatório emitido.
- `sign_attendance_report(...)`: valida papel/autenticação, grava assinatura com
  timestamp e hash do servidor; ao completar as assinaturas obrigatórias, marca
  `assinado`.
- `cancel_attendance_report(...)` / retificação.

## 5. Assinatura digital

Duas formas, usando a mesma tabela:

1. **No dispositivo (presencial):** modal de assinatura com canvas (dedo/mouse) ou
   confirmação por nome, escolha do papel (aluno, responsável legal, docente,
   coordenação, analista de QV), nome de quem assina e aceite do texto. Serve para
   aluno, responsável legal e equipe no mesmo atendimento.
2. **Pelo login do aluno:** aluno acessa seus relatórios pendentes (em
   `AlunoTurmaDetalhes` ou rota própria), confere o conteúdo e assina com a sessão
   autenticada (`signer_user_id` preenchido, `method = login`).

- Cada assinatura guarda nome, papel, data/hora do servidor, código de verificação e
  o hash do conteúdo; o PDF/impressão mostra o traço, nome, papel, data/hora e código.
- Nível de assinatura: **eletrônica simples** (desenho + identificação + hash +
  carimbo do servidor). ICP-Brasil/gov.br ou integração com plataforma de assinatura
  fica como evolução futura.
- Assinaturas obrigatórias por modelo (configuráveis):
  - Controle de Frequência: aluno/responsável, docente, coordenação (analista de QV
    opcional).
  - Acompanhamento Pedagógico: aluno, responsável legal (quando aplicável),
    responsável pelo registro (docente/coordenação), analista de QV.

## 6. Impressão / PDF

- Componentes `AttendanceControlReport` e `PedagogicalFollowUpReport` em HTML/CSS de
  impressão (`@page { size: A4 landscape }`), com o texto fixo dos modelos
  ("O aluno está sendo orientado a manter sua frequência diária…", "Baixa
  assiduidade…").
- Botão **Imprimir / Salvar PDF** usa `window.print()` com um container
  `print-only`; o texto sai selecionável e o layout fiel ao modelo.
- Sem biblioteca nova na fase inicial. Se depois for necessário guardar o PDF
  assinado, salvar em Supabase Storage e referenciar no relatório.

## 7. Permissões

- **Coordenação:** vê todas as UCs, emite/assina como coordenação, cancela/retifica.
- **Professor:** vê as UCs da turma; emite/assina como docente nas UCs que leciona.
  Demais UCs somente leitura (mesma lógica de `editableSubjectIds`).
- **Aluno:** vê e assina somente os próprios relatórios.
- RLS nas duas tabelas novas; escrita via RPC para validar papel e calcular hash.
- `public._redirects` e `vercel.json` não mudam.

## 8. Fases de implementação

1. **Regras e dados:** `attendance-reports.ts`, migração com tabelas, RPCs de
   agregação e tipos em `types.ts`; testes SQL em transação com `rollback`.
2. **Aba Relatórios:** tabela aluno × UC com faixas/cores, resumo, filtros e leitura
   dos agregados (sem emissão ainda).
3. **Modelos e emissão:** pré-visualização A4, snapshot, rascunho/emitir, impressão.
4. **Assinaturas:** canvas/presencial, trilha de assinaturas, status, bloqueio após
   assinado; depois assinatura pelo login do aluno.
5. **Polimento:** lote por UC, retificação, documentação em `docs/` e publicação.

## 9. Pontos a confirmar antes de implementar

1. **Denominador do percentual:** total de aulas da UC (como no modelo, com limite
   de 25%) ou aulas dadas (como nos badges atuais)?
2. **Emissão por faixa:** emitir um relatório a cada faixa atingida (10/15/20/25) ou
   um único relatório a partir de 10%?
3. **Controle de Frequência:** uma folha por aluno + UC (como o campo "Aluno(a)" do
   modelo) ou uma folha por UC com todos os alunos?
4. **Acompanhamento Pedagógico:** uma folha por aluno agregando todas as UCs em
   alerta? Quais assinaturas são obrigatórias?
5. **Quem assina:** todos no dispositivo (presencial) já na primeira versão, ou o
   aluno precisa entrar com login para assinar?
6. **Dados da escola:** confirmar cabeçalho/logo, unidade Guararapes e códigos
   FR-901-045-V8/V9 nos relatórios emitidos pelo app.
