# Migrações legadas (histórico apenas)

Estes arquivos são o histórico de migrações do período em que o projeto rodava no
Lovable Cloud, com **duas trilhas paralelas**:

- `supabase/` — schema base e RLS (`supabase/migrations/*.sql` antigos).
- `drizzle/` — evoluções aplicadas pelo app (escala 0–100, horários, frequência,
  cursos, semestres, papel `coordenador`).

Elas **não são mais aplicadas**. O estado final foi consolidado em:

```
supabase/migrations/20261118000000_baseline.sql
```

Não adicione migrações aqui. Novas mudanças de schema vão em `supabase/migrations/`
com timestamp no padrão `YYYYMMDDHHMMSS_descricao.sql`.
