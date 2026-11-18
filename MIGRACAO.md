# Migração para um projeto Supabase próprio

Sair do Lovable Cloud sem reescrever o app: o frontend já usa apenas
`VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`, e o schema foi consolidado
em um único baseline.

Tempo estimado: **2 a 4 horas**, quase tudo painel + comandos. O único ponto
delicado é a migração das contas (senhas).

---

## O que já está pronto no repositório

| Item | Onde |
| --- | --- |
| Schema final consolidado (12 tabelas, 34 políticas, funções, triggers) | `supabase/migrations/20261118000000_baseline.sql` |
| Teste do schema + RLS em Postgres local | `scripts/test-schema.ps1` |
| Cópia de dados entre projetos | `scripts/migrate-data.ps1` |
| Remoção das dependências do Lovable | `package.json`, `vite.config.ts`, `client.ts`, `index.html` |
| Tela de redefinição de senha | `/reset-password` |
| Modelo de variáveis de ambiente | `.env.example` |

Migrações antigas ficaram em `supabase/migrations_legacy/` apenas como histórico.

---

## 1. Criar o projeto

1. https://supabase.com/dashboard → **New project**.
2. Anote a **região** (de preferência a mais próxima do Brasil: `sa-east-1`).
3. Guarde a senha do banco — ela é usada no `supabase link`/`db push`.
4. Em **Project Settings → API**, copie:
   - **Project URL** (`https://<ref>.supabase.co`)
   - **anon / publishable key**

---

## 2. Aplicar o schema

### Opção A — CLI (recomendado)

```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push
```

O CLI aplica `supabase/migrations/20261118000000_baseline.sql` e registra a
migração no histórico remoto.

### Opção B — SQL Editor

Cole o conteúdo de `supabase/migrations/20261118000000_baseline.sql` e execute.
Depois registre a versão (para o CLI não tentar reaplicar):

```sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261118000000', 'baseline');
```

### Conferir

```sql
select count(*) from pg_policies where schemaname = 'public';   -- 34
select count(*) from information_schema.tables
 where table_schema = 'public' and table_type = 'BASE TABLE';   -- 12
```

---

## 3. Configurar o Auth

Em **Authentication**:

- **URL Configuration**
  - Site URL: `https://seu-dominio.com`
  - Redirect URLs: `https://seu-dominio.com/**` e `http://localhost:8080/**`
- **Providers → Email**
  - Desmarque **Enable sign ups** (o app não usa cadastro público; contas são
    criadas pelas Edge Functions).
  - Mantenha a confirmação de e-mail desligada ou configure SMTP próprio.
- **SMTP Settings** (produção)
  - Sem SMTP próprio, o Supabase usa um remetente limitado e os e-mails de
    recuperação podem cair em spam. Configure Resend/SendGrid.
- **Email Templates → Recovery**
  - O link deve apontar para `{{ .SiteURL }}/reset-password`
    (a tela existe justamente para receber esse link).

> `resetPasswordForEmail` continua funcionando mesmo com signup desabilitado.

---

## 4. Publicar as Edge Functions

```bash
npx supabase login
npx supabase functions deploy --project-ref <ref>
```

As cinco funções (`create-student`, `list-students`, `delete-student`,
`manage-staff`, `complete-first-access`) recebem `SUPABASE_URL` e
`SUPABASE_SERVICE_ROLE_KEY` automaticamente — não precisa configurar secrets.

> **Use o CLI.** O editor do painel ("Deploy a new function → Via Editor") empacota
> os `npm:`/`https:` imports via `esm.sh` no navegador e falha em dependências
> transitivas do `supabase-js` (`Module not found ...storage-js`). O CLI empacota
> localmente e não tem esse problema.
>
> **`verify_jwt = false`** em todas as funções (ver `supabase/config.toml`): as
> chaves `sb_publishable_...` não são JWT e seriam rejeitadas pelo gateway. Cada
> função valida o token sozinha antes de agir.

Conferir:

```bash
npx supabase functions list
```

---

## 5. Migrar os dados

> **Começando com banco vazio?** Pule para o passo 6 e cadastre professores/alunos
> pelo próprio app. O schema já cria tudo que é necessário.

### 5.1 Obter a string de conexão da origem

No painel do Lovable Cloud (ou do Supabase, se o projeto estiver vinculado),
procure **Database → Connection string**. Use a conexão direta/pooler com
`?sslmode=require`.

Se o painel **não** expuser a string:

- exporte as tabelas como CSV pelo painel e importe no destino (`Table Editor →
  Insert → Import data`), na ordem: `courses`, `subjects`, `profiles`,
  `classes`, `course_subjects`, `class_subjects`, `enrollments`, `grades`,
  `attendance`, `class_schedules`, `class_semesters`, `user_roles`;
- as contas precisarão ser recriadas (ver 5.3).

### 5.2 Copiar

```powershell
powershell -ExecutionPolicy Bypass -File scripts\migrate-data.ps1 `
  -SourceDbUrl "postgresql://postgres.<ref-origem>:<senha>@<host>:5432/postgres?sslmode=require" `
  -TargetDbUrl "postgresql://postgres.<ref-destino>:<senha>@<host>:5432/postgres?sslmode=require"
```

O script:

1. copia `auth.users` + `auth.identities` (preserva hashes bcrypt e
   `app_metadata.must_change_password`);
2. remove o trigger `on_auth_user_created` durante a importação e o recria depois;
3. copia todas as tabelas de `public`;
4. deixa os dumps em `%TEMP%\boletim-migracao-*` para conferência.

> **Versões:** use um `pg_dump` de versão **maior ou igual** à do servidor de
> origem. Se a origem for PG 17 e seu cliente for 16, o dump é recusado. Nesse
> caso instale o cliente 17 ou use `npx supabase db dump`.

### 5.3 Alternativa sem acesso ao banco

Rode com `-SkipAuth` para copiar só o schema público e recrie as contas:

1. bootstrap do primeiro coordenador (passo 6);
2. como coordenador, recadastre professores em `/coordenador/professores`;
3. como professor, recadastre alunos em `/professor/alunos`;
4. reatribua turmas/matérias aos novos usuários (os `teacher_id` antigos não
   existirão mais).

É trabalhoso; prefira a migração com `auth` sempre que possível.

---

## 6. Bootstrap do primeiro coordenador

Só é necessário se nenhum coordenador foi migrado. A função `manage-staff`
permite criar **um** coordenador quando não existe nenhum:

```bash
curl -X POST "https://<ref>.supabase.co/functions/v1/manage-staff" \
  -H "apikey: <anon-key>" \
  -H "Authorization: Bearer <anon-key>" \
  -H "Content-Type: application/json" \
  -d '{"action":"create","role":"coordenador","full_name":"Seu Nome","email":"voce@escola.br","password":"senha-forte"}'
```

A conta nasce com `must_change_password`, então o primeiro login cai em
`/primeiro-acesso`.

---

## 7. Apontar o frontend

```bash
cp .env.example .env
```

```dotenv
VITE_SUPABASE_URL="https://<ref>.supabase.co"
VITE_SUPABASE_PUBLISHABLE_KEY="<anon-key>"
```

```bash
npm run dev
```

O `.env` agora está no `.gitignore`. O arquivo antigo continua versionado no
histórico do git — se a chave antiga era pública, não há segredo em jogo, mas
rotacione por higiene.

---

## 8. Validar (checklist)

| # | Cenário | Esperado |
| --- | --- | --- |
| 1 | Login do coordenador | cai em `/coordenador` |
| 2 | `/coordenador/professores` | lista, cria, edita e exclui professor |
| 3 | Login do professor | cai em `/professor`; vê alunos, turmas, notas |
| 4 | `/professor/alunos` como coordenador | lista alunos (não 403) |
| 5 | Login do aluno | vê só as próprias notas/turmas/frequência |
| 6 | Abrir `/coordenador` logado como aluno | dados não aparecem (RLS) |
| 7 | "Esqueci minha senha" | e-mail chega e `/reset-password` salva a nova senha |
| 8 | Console do navegador | sem erros de CORS/401 |

Testes automatizados de schema/RLS (sem tocar em produção):

```bash
npm run db:test
```

---

## 9. Hospedar o frontend

```bash
npm run build
```

Publique `dist/` em Vercel, Netlify ou Cloudflare Pages com **fallback SPA**
(todas as rotas → `index.html`), porque o app usa `BrowserRouter`.

Depois, volte ao passo 3 e troque a Site URL/Redirect URLs para o domínio final.

---

## 10. Rollback

O projeto antigo permanece intacto até você desligá-lo. Para voltar atrás,
basta restaurar o `.env` anterior — nenhuma alteração de código é necessária.
Mantenha o Lovable Cloud ativo por alguns dias após a validação.

---

## Checklist final

- [ ] Projeto criado e schema aplicado (12 tabelas / 34 políticas)
- [ ] `npm run db:test` verde
- [ ] Edge Functions publicadas (5)
- [ ] Auth: Site URL, redirects, signup desabilitado, SMTP
- [ ] Dados migrados e contagens conferidas
- [ ] Coordenador de bootstrap criado
- [ ] `.env` apontando para o projeto novo
- [ ] Checklist de validação por perfil concluído
- [ ] Frontend publicado
- [ ] Lovable Cloud desligado
