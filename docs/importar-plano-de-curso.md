# Importar Plano de Curso (PDF)

Plano para cadastrar, a partir do PDF do Plano de Curso do SENAI, as matérias do curso
com suas **capacidades** (básicas/técnicas e socioemocionais) e os **conhecimentos**.

Documento analisado: `PC CT DESENV SISTEMAS Novo.pdf` (76 páginas, 2023).

---

## 1. O que o PDF entrega

A ementa fica nas páginas **29 a 64**. O documento descreve **12 unidades curriculares**
em 3 módulos, somando **1.200 horas** (confere com o texto do plano).

### MÓDULO BÁSICO — 300h

| Unidade curricular | Carga |
| --- | --- |
| Lógica de Programação e Algoritmos | 75h |
| Sistemas Operacionais | 90h (75 presencial + 15 não presencial) |
| Arquitetura de Redes com IoT | 75h |
| Levantamento de Requisitos | 60h |

### MÓDULO ESPECÍFICO I — 720h

| Unidade curricular | Carga |
| --- | --- |
| Banco de Dados | 75h |
| Linguagem de Marcação | 75h (45 presencial + 30 não presencial) |
| Programação Back-End | 225h |
| Programação Front-End | 150h |
| Programação para Dispositivos Móveis | 120h |
| Internet das Coisas (IoT) | 75h |

### MÓDULO ESPECÍFICO II — 180h

| Unidade curricular | Carga |
| --- | --- |
| Teste de Software | 45h |
| Projetos de Software | 135h |

### Como os 3 módulos viram 4 semestres

O curso é operado em **4 semestres** (`courses.total_semesters = 4`). A grade local já
reflete isso: duas UCs do plano aparecem **divididas em duas matérias**, uma em cada
semestre:

| UC do PDF | Carga | No sistema |
| --- | --- | --- |
| Programação Back-End | 225h | `PBE1` (105h) + `PBE2` (120h) |
| Projetos de Software | 135h | `PSOF1` (45h) + `PSOF2` (90h) |

Distribuição **confirmada** (300h por semestre, 1.200h no total):

| Semestre | Matérias (horas no semestre) | Carga |
| --- | --- | --- |
| 1 | LOPAL 75, SOP 90, ARI 75, LER 60 | 300h |
| 2 | BCD 75, LIMA 75, PBE1 105, PSOF1 45 | 300h |
| 3 | PBE2 120, PEND 75, PPDM 60, PSOF2 45 | 300h |
| 4 | PEND 75, PPDM 60, PSOF2 45, ITCOI 75, TSOF 45 | 300h |

**Consequência importante:** `PEND` (Front-End, 150h), `PPDM` (120h) e `PSOF2` (90h)
atravessam **dois semestres** — a mesma matéria aparece no 3º e no 4º, com metade da carga
em cada um. Isso já é possível na grade (`course_subjects` tem chave única
`course_id, semester_number, subject_id`), mas **as horas passam a ser por semestre**, e não
só por matéria. O modelo precisa de um `workload_hours` no vínculo com o semestre (ver
seção 2), senão o fechamento do 3º semestre vai cobrar 150h de PEND em vez de 75h.

Conferência feita no banco: as **14 matérias** de DEV já cadastradas somam **1.200h** e
cobrem o plano inteiro, sem faltar nem sobrar nenhuma UC:

| Situação | Matérias | Carga |
| --- | --- | --- |
| já na grade (sem. 1 e 2) | LOPAL 75, SOP 90, ARI 75, LER 60, BCD 75, LIMA 75, PBE1 105, PSOF1 45 | 600h |
| **fora da grade** (sem. 3 e 4) | PBE2 120, PEND 150, TSOF 45, PPDM 120, ITCOI 75, PSOF2 90 | 600h |

Ou seja, a importação do PDF não vai criar matéria nenhuma: o trabalho real é (a) **ligar as
6 matérias que faltam** aos semestres 3 e 4, informando as horas de cada semestre, e
(b) gravar as capacidades nas 14.

Coincidência útil: as 6 matérias fora da grade são exatamente as 6 que o PESS mostra na
"unidade curricular" da DEV GUA 1/25 no 2º semestre do portal (600h). O portal não separa
nosso 3º e 4º semestre — quem separa é a escola.

Duas observações sobre o que já existe no banco:

- a matéria de Front-End está com o código `PEND` (provavelmente um erro de digitação de
  `PFE`/`PFEND`); a importação precisa tratar isso como "já existe", não criar outra;
- a matéria `MAT` (Matemática, 100h) **não** faz parte de DEV — está na grade de Ensino
  Fundamental (semestres 1, 2 e 3, sem turma/nota/presença). A importação de DEV não deve
  tocar nela.

Cada unidade curricular traz:

- **Objetivo** (1 parágrafo) — *não será importado*;
- **Capacidades Básicas** ou **Capacidades Técnicas** (lista numerada, 5 a 21 itens) — **sim**;
- **Capacidades Socioemocionais** (3 a 7 itens) — **sim** (também são capacidades);
- **Conhecimentos** (árvore numerada `1.`, `1.1.`, `1.2.1.` — até 4 níveis) — *não será
  importado*;
- Recomendações metodológicas, ambiente pedagógico e referências bibliográficas — *não*.

### Formato que o extrator precisa entender

- A ementa é uma **tabela de duas colunas**: capacidades à esquerda, conhecimentos à direita.
  A reta vertical da tabela varia por página (~305pt a ~333pt); usar um x fixo cortava
  palavras no meio. Mesmo importando só as capacidades, é preciso cortar a coluna da
  direita — senão os conhecimentos entram misturados na lista.
- O cabeçalho (`MÓDULO ...` + `UNIDADE CURRICULAR: ... — N horas`) **se repete em toda página**
  da unidade — inclusive nas de continuação.
- **Uma página pode conter o fim de uma UC e o começo da próxima.** Isso acontece de fato
  (p. 48 termina Linguagem de Marcação e começa Programação Back-End), e é o principal
  ponto de atenção do parser.
- As horas variam de grafia: `75h`, `75 horas`, `225 horas`, `180horas`, travessão `—`, `–` ou `-`.
- A tabela da p. 23 ("Operacionalização em 3 semestres") está **rotacionada** e sai embaralhada
  no texto. Não vale parsear: o vínculo módulo → semestre é o da tabela acima, fixo no
  importador para este curso.

### Parser implementado

`tools/plano-curso/extract.py` (Python + `pdfplumber`) gera o contrato JSON a partir do PDF.
Resultado no PDF `PC CT DESENV SISTEMAS Novo.pdf`:

- **12 unidades curriculares**, nomes e horas corretos, somando **1.200h**;
- **113 capacidades básicas/técnicas + 51 socioemocionais = 164 itens** no PDF;
- 200 linhas em `subject_capabilities`, porque `PBE1`/`PBE2` e `PSOF1`/`PSOF2` são
  matérias distintas que herdam as capacidades da mesma UC dividida;
- nenhum objetivo, conhecimento, recomendação ou referência virou capacidade.

O fatiamento de páginas com duas UCs (p. 48) e o corte de coluna por página (a reta da
tabela varia entre ~305pt e ~333pt) estão resolvidos.

---

## 2. Modelo de dados

O que já existe e será reaproveitado: `courses`, `subjects` (com `workload_hours` e
`total_lessons` gerado em aulas de 45 min), `course_subjects` (grade por semestre) e
`class_subjects` (matérias de uma turma, já com `semester_number`).

Novo:

```sql
-- metadados do curso (não entram no cálculo de nota)
alter table public.courses add column total_hours integer;
alter table public.courses add column eixo_tecnologico text;
alter table public.courses add column habilitation text;

-- carga horária por semestre: uma matéria pode atravessar dois semestres
alter table public.course_subjects add column workload_hours integer;
alter table public.class_subjects  add column workload_hours integer;

-- capacidades da matéria
create table public.subject_capabilities (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  kind text not null check (kind in ('basica', 'tecnica', 'socioemocional')),
  position integer not null,
  description text not null,
  created_at timestamptz default now(),
  unique (subject_id, kind, position)
);

-- histórico de importações (permite reimportar e comparar)
create table public.course_plan_imports (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  file_name text not null,
  file_hash text,
  ucs_count integer not null default 0,
  warnings jsonb not null default '[]'::jsonb,
  imported_by uuid references auth.users(id),
  created_at timestamptz default now()
);
```

RLS seguindo o padrão atual: leitura para `authenticated`, escrita só para `coordenador`
(mesmo formato de `subjects`).

**Decisão embutida:** capacidades ficam ligadas à **matéria** (`subjects`), não ao vínculo
com o curso. É o modelo mais simples e cobre o caso real (a mesma UC tem a mesma ementa em
cursos diferentes). Se um dia dois cursos tiverem ementas diferentes para a mesma matéria,
migramos para uma tabela ligada a `course_subjects`.

### Por que `workload_hours` no vínculo

`subjects.total_lessons` é gerado a partir da carga **total** da matéria (PEND = 150h = 200
aulas de 45 min). Como PEND, PPDM e PSOF2 valem 75h/60h/45h **em cada** semestre, o
fechamento do 3º semestre cobraria 200 aulas de PEND quando só existem 100. A regra passa a
ser:

```
aulas_esperadas = round(coalesce(vinculo.workload_hours, materia.workload_hours) * 60 / 45)
```

`course_subjects.workload_hours` guarda as horas de cada semestre; `class_subjects.workload_hours`
é copiado da grade na criação do vínculo (e no fechamento), para a turma não depender da
grade mudar depois.

### Impacto no que já existe

| Arquivo / função | Mudança |
| --- | --- |
| `close_semester` (RPC) | usar `coalesce(cs.workload_hours, s.workload_hours)` no lugar de `s.total_lessons` nos dois `select` de validação; copiar `workload_hours` no `insert into class_subjects` do próximo semestre |
| `src/lib/semester.ts` (`checkSemester`) | `required` vem do vínculo, com fallback para `total_lessons` da matéria |
| `src/hooks/use-class-details.ts` | `requiredLessons` idem |
| `src/pages/professor/Materias.tsx` | continua mostrando o total da matéria (soma dos semestres); a tela da turma mostra o esperado do semestre |
| tela de Cursos / editor de grade | permitir a mesma matéria em dois semestres, com horas em cada linha |

Nada disso muda notas ou presença já lançadas: os valores antigos ficam com
`workload_hours` nulo e seguem usando o total da matéria.

---

## 3. Contrato do importador (JSON)

O parser (seja Python ou navegador) produz este JSON; a importação só conhece este formato:

```json
{
  "course": {
    "code": "DEV",
    "name": "TÉCNICO EM DESENVOLVIMENTO DE SISTEMAS",
    "total_hours": 1200,
    "total_semesters": 4,
    "eixo_tecnologico": "Informação e Comunicação"
  },
  "ucs": [
    {
      "name": "LÓGICA DE PROGRAMAÇÃO E ALGORITMOS",
      "hours": 75,
      "module": "MÓDULO BÁSICO",
      "targets": [
        { "code": "LOPAL", "semester": 1, "hours": 75 }
      ],
      "capacities": [
        { "kind": "basica", "position": 1, "description": "Identificar a sequência lógica de passos em um algoritmo" },
        { "kind": "socioemocional", "position": 1, "description": "Demonstrar autogestão ..." }
      ]
    },
    {
      "name": "PROGRAMAÇÃO BACK-END",
      "hours": 225,
      "module": "MÓDULO ESPECÍFICO I",
      "targets": [
        { "code": "PBE1", "semester": 2, "hours": 105 },
        { "code": "PBE2", "semester": 3, "hours": 120 }
      ],
      "capacities": []
    },
    {
      "name": "PROGRAMAÇÃO FRONT-END",
      "hours": 150,
      "module": "MÓDULO ESPECÍFICO I",
      "targets": [
        { "code": "PEND", "semester": 3, "hours": 75 },
        { "code": "PEND", "semester": 4, "hours": 75 }
      ],
      "capacities": []
    }
  ]
}
```

`targets` é a ponte entre **uma UC do PDF** e **as linhas da grade do banco**. Sem ele, uma UC
de 225h não teria como alimentar `PBE1` e `PBE2` (duas matérias, dois semestres), nem uma UC
de 150h como PEND poderia aparecer **duas vezes** na grade com 75h em cada semestre. Regras:

- `targets` vazio ou ausente → uma matéria com o código sugerido e o total de horas da UC;
- mais de um target → a ementa é **replicada** em todas as linhas (a UC do plano é uma só; a
  divisão é operacional);
- a soma das horas dos targets deve fechar com as horas da UC (PEND: 75 + 75 = 150);
  divergência vira `warning`, não bloqueia;
- o mesmo `code` pode aparecer em dois targets (PEND nos semestres 3 e 4) — vira duas linhas
  de `course_subjects`, cada uma com suas horas;
- `code` de um target que já existe no banco → "já existe" (reaproveita a matéria e atualiza
  as capacidades, preservando os critérios), nunca cria duplicata. É assim que `PEND`
  (Front-End) entra sem virar `PFE`.

Importação por RPC transacional `import_course_plan(p_course_id uuid, p_payload jsonb, p_options jsonb)`:

- cria/reaproveita matérias por `targets[].code` (e por nome normalizado quando não houver código);
- atualiza `workload_hours` da matéria **só quando houver um único target** (em UC dividida, o
  total é a soma e a matéria pode já existir);
- grava `course_subjects (semester_number, subject_id, workload_hours)` por target;
- **atualiza** as capacidades pela chave (matéria, `kind`, `position`) dentro da transação —
  como a ementa é replicada, os targets divididos recebem as mesmas linhas. As capacidades que
  continuam no plano mantêm o id e os critérios já cadastrados; as que saíram são removidas
  (com seus critérios, por cascade);
- grava o resumo em `course_plan_imports`;
- devolve `{ created, updated, linked, warnings }`.

Reimportar o mesmo PDF não duplica nada.

---

## 4. Fluxo na interface

Em **Cursos** (`/professor/cursos`), botão **Importar plano de curso (PDF)**.

1. **Enviar** — arquivo PDF.
2. **Analisar** — barra de progresso; parser roda e devolve o JSON.
3. **Revisar** — tabela editável, **uma linha por (matéria, semestre)** — uma UC dividida em
   `PBE1`/`PBE2`, ou em `PEND` 3º/4º, gera duas linhas com o mesmo nome e as mesmas capacidades:

   | Matéria | Código | Horas no semestre | Semestre | Módulo | Capacidades | Situação |
   | --- | --- | --- | --- | --- | --- | --- |

   - código sugerido pelas iniciais, editável;
   - semestre por seletor (padrão: a distribuição de 4 semestres da seção 1);
   - situação: **nova**, **já existe** (reaproveitar), **conflito** (horas diferentes),
     **código em uso** por outra matéria;
   - quando uma UC é dividida, um cabeçalho mostra o total da UC e avisa se a soma não fechar;
   - ações em massa: aplicar semestre a todos, marcar todos como reaproveitar/criar.
4. **Importar** — chama a RPC e mostra o resumo (`X criadas, Y atualizadas, Z vinculadas`).

Depois da importação, cada matéria ganha uma aba **Capacidades** (lista por tipo — básicas /
técnicas / socioemocionais) na tela de Matérias. Cada capacidade mostra seus **critérios**
(Desejável/Crítico) e permite cadastrá-los; veja `docs/criterios-e-notas.md`.

---

## 5. Regras do parser

1. Delimitar a ementa: da página 29 até a seção "Organização de Turmas".
2. Localizar cada cabeçalho `UNIDADE CURRICULAR: <nome> — <horas>` (ignorando a palavra
   "curricular" no texto corrido da introdução, que aparece na mesma página).
3. Processar a página em **fatias** entre cabeçalhos consecutivos — inclusive quando há dois
   na mesma página.
4. Recortar o conteúdo **abaixo do cabeçalho** (senão o cabeçalho da página seguinte é colado
   na última capacidade) e acima do rodapé.
5. Separar as colunas pela **reta vertical da tabela** (varia por página, ~305–333pt; fallback
   299pt) e **usar só a coluna esquerda** (capacidades).
6. Capacidades: item novo a cada linha `^\d+\.`; linhas seguintes são continuação. O título
   `Capacidades Socioemocionais` muda o tipo do bloco seguinte.
7. Encerrar o bloco em marcadores específicos (`Recomendações Metodológicas`,
   `Ambiente Pedagógico`, `Referências`, `Página N`) — padrões curtos como `^Ambiente`
   casavam com a palavra "ambientes" dentro de uma capacidade.
8. Normalizar espaços, unir palavras quebradas por hífen, preservar acentos.
9. Ignorar: cabeçalho/rodapé, "Competências Específicas e Socioemocionais", "Objetivo",
   a coluna de conhecimentos, recomendações, ambiente, referências.

---

## 6. Onde o parser roda

| Opção | Como | Prós | Contras |
| --- | --- | --- | --- |
| **A. CLI Python** (recomendado para começar) | `tools/plano-curso/extract.py` gera o JSON; a tela importa o JSON | Rápido, reaproveita o protótipo, fácil de testar | Exige rodar um comando fora do site |
| B. Navegador | `pdfjs-dist` no front, mesmo algoritmo em TS | Coordenador faz tudo sozinho | +1 dependência, algoritmo duplicado |
| C. Edge Function | lib de PDF no Deno | Tudo no servidor | Limite de tempo/memória, dependência pesada |

Caminho sugerido: **A agora, B depois**. O JSON é o contrato — quando o algoritmo migrar para
o navegador, a importação não muda.

---

## 7. Fases

1. **Modelo** — migração com `course_subjects.workload_hours`, `class_subjects.workload_hours`,
   `subject_capabilities`, `course_plan_imports` e metadados do curso; RLS; tipos em `types.ts`.
2. **Carga por semestre** — ajustar `close_semester`, `semester.ts`, `use-class-details.ts` e a
   criação de `class_subjects` para usar as horas do vínculo (com fallback no total da matéria).
   Sem isso, o 3º semestre não fecha com PEND/PPDM/PSOF2 divididos.
3. **Grade de 4 semestres** — lançar as 6 matérias nos semestres 3 e 4 com as horas da seção 1
   (pela tela de Cursos ou pelo importador).
4. **RPC** `import_course_plan` — transacional, idempotente, com resumo.
5. **Parser** — `tools/plano-curso`, com teste usando este PDF (aceite da seção 8).
6. **Tela de revisão** — JSON, tabela editável, conflitos, importar.
7. **Exibição** — aba Capacidades na matéria.
8. **Upload de PDF no navegador** (opcional, depois).

---

## 8. Critérios de aceite

- 12 unidades curriculares extraídas, com nome e horas corretos.
- Soma das horas = 1.200.
- 113 capacidades básicas/técnicas + 51 socioemocionais = **164 itens** no PDF (200 linhas
  no banco, contando a réplica em `PBE1`/`PBE2` e `PSOF1`/`PSOF2`).
- Toda UC com pelo menos uma capacidade (básica/técnica ou socioemocional), sem item vazio.
- Nenhum texto de referência, recomendação ou conhecimento virando capacidade.
- Reimportar o mesmo arquivo não cria duplicatas (validado: 200 capacidades antes e depois).
- Grade final: 4 semestres com 300h cada; `PEND`, `PPDM` e `PSOF2` presentes no 3º e no 4º,
  com as horas divididas.
- Fechamento do 3º semestre cobra 100 aulas de PEND (75h), não 200.
- Matéria já cadastrada com horas diferentes aparece como conflito, não sobrescreve sozinha.
- `tsc` e `vite build` passando; RPC testada em transação com rollback (resumo `linked 17`,
  `created 0`, `updated 14`, `capacities 200`, sem avisos).

---

## 9. Decisões

1. ~~**Semestre por módulo**~~ — **resolvido**: **4 semestres de 300h**:
   1º LOPAL/SOP/ARI/LER; 2º BCD/LIMA/PBE1/PSOF1; 3º PBE2/PEND(75)/PPDM(60)/PSOF2(45);
   4º PEND(75)/PPDM(60)/PSOF2(45)/ITCOI/TSOF. PEND, PPDM e PSOF2 atravessam dois semestres.
2. ~~**Códigos**~~ — **resolvido**: manter os existentes (`LOPAL`, `SOP`, `ARI`, `LER`, `BCD`,
   `LIMA`, `PBE1`, `PBE2`, `PEND`, `PPDM`, `ITCOI`, `TSOF`, `PSOF1`, `PSOF2`); `PEND` continua
   como está.
3. ~~**Escopo do conteúdo**~~ — **resolvido**: importar **somente as capacidades** (básicas/
   técnicas e socioemocionais). Objetivo, conhecimentos, recomendações e referências ficam de
   fora.
4. ~~**`MAT` (Matemática, 100h)**~~ — **resolvido**: é do Ensino Fundamental; a importação de
   DEV não toca nela.
5. ~~**Divisão presencial / não presencial**~~ — **resolvido**: guardar **só o total** no
   vínculo (`workload_hours`). A divisão citada no plano (SOP 75+15, LIMA 45+30) não vira
   coluna.
6. **Quem vê**: capacidades visíveis só para coordenação/professor ou também para o aluno?

---

## 10. Status

- **Fase 1 (modelo) — feito**: migração `20261207000000_capacidades_e_carga_por_semestre`
  (colunas de carga no vínculo, `subject_capabilities`, `course_plan_imports`, `workload_lessons`),
  tipos em `types.ts`.
- **Fase 2 (carga por semestre) — feito**: `close_semester` usa a carga do vínculo,
  `semesterLessons` em `src/lib/workload.ts`, `semester.ts` e `use-class-details.ts` ajustados,
  trigger `class_subjects_fill_workload` (`20261207000200`).
- **Fase 3 (grade de 4 semestres) — feito**: migração
  `20261207000100_grade_dev_quatro_semestres` (300h por semestre, PEND/PPDM/PSOF2 divididos);
  o editor de Cursos agora pede as horas de cada semestre.
- **Fase 4 (RPC) — feito**: migração `20261207000300_import_course_plan.sql` com
  `import_course_plan(p_course_id, p_payload, p_options)` transacional e idempotente; matéria
  nova recebe a carga do **destino** (PBE1 105h, PBE2 120h), não o total da UC.
- **Fase 5 (parser) — feito**: `tools/plano-curso/extract.py` e `grade-dev.json`; 12 UCs,
  1.200h, 113 capacidades básicas/técnicas, 51 socioemocionais, nenhum aviso de
  correspondência. O JSON também é o contrato de `src/lib/course-plan.ts`.
- **Importação real de DEV — feita**: curso `55f824a1-c634-4d03-82a5-82913a159648`
  (`DEV`), 17 vínculos, 200 capacidades, 4 semestres com 300h, `total_hours = 1.200`;
  hash do PDF `19dcb593…b3a0f`; reimportação validada sem duplicar.
- **Fase 6 (tela de revisão) — feita**: em **Cursos → Importar Plano** o coordenador escolhe o
  curso, carrega o JSON, vê a prévia (nova / já existe / horas diferentes / código de outra
  matéria) e importa pela RPC; o resumo mostra vínculos, capacidades e avisos.
- **Fase 7 (exibição) — feita**: em **Matérias**, o ícone de lista abre as capacidades da
  matéria em abas (Básicas / Técnicas / Socioemocionais), com contagem.
- **Critérios das capacidades — feito**: migração `20261207000400_criterios_capacidades`
  (tabela `capability_criteria`, view `subject_criteria_status`, travas de exclusão e de
  lançamento de notas) e edição em **Matérias**. Ver `docs/criterios-e-notas.md`.
- **Fase 8 (upload de PDF no navegador) — pendente**: hoje o PDF vira JSON pelo CLI.
- `tsc` e `vite build` passando; trigger validado no banco (PEND no 3º semestre recebe 75h).
