import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { z } from 'npm:zod@3'

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const CreateSchema = z.object({
  action: z.literal('create'),
  role: z.enum(['professor', 'coordenador']),
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(255),
  password: z.string().min(6).max(72),
})
const ListSchema = z.object({ action: z.literal('list') })
const UpdateSchema = z.object({
  action: z.literal('update'),
  user_id: z.string().uuid(),
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(255),
})
const DeleteSchema = z.object({
  action: z.literal('delete'),
  user_id: z.string().uuid(),
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const body = await req.json().catch(() => ({}))

    // Caller (may be absent only for bootstrapping the very first coordinator)
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: { user } } = await admin.auth.getUser(jwt)
    let isCoord = false
    if (user) {
      const { data } = await admin.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'coordenador').maybeSingle()
      isCoord = !!data
    }

    if (body.action === 'list') {
      if (!ListSchema.safeParse(body).success) return json({ error: 'Requisição inválida' }, 400)
      if (!isCoord) return json({ error: 'Apenas coordenadores' }, 403)
      const { data: roles } = await admin.from('user_roles').select('user_id').eq('role', 'professor')
      const ids = (roles ?? []).map((r) => r.user_id)
      const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 })
      const teachers = (list?.users ?? [])
        .filter((u) => ids.includes(u.id))
        .map((u) => ({
          id: u.id,
          email: u.email,
          full_name: (u.user_metadata?.full_name ?? u.user_metadata?.name ?? '') as string,
          must_change_password: !!u.app_metadata?.must_change_password,
          created_at: u.created_at,
        }))
      return json({ teachers })
    }

    // Confirma que o alvo é um professor (esta área gerencia apenas professores)
    const isTeacher = async (id: string) => {
      const { data } = await admin.from('user_roles').select('role').eq('user_id', id).eq('role', 'professor').maybeSingle()
      return !!data
    }

    if (body.action === 'update') {
      if (!isCoord) return json({ error: 'Apenas coordenadores' }, 403)
      const parsed = UpdateSchema.safeParse(body)
      if (!parsed.success) return json({ error: 'Dados inválidos: confira nome e e-mail' }, 400)
      const { user_id, full_name, email } = parsed.data
      if (!(await isTeacher(user_id))) return json({ error: 'Professor não encontrado' }, 404)

      const { data: target, error: getErr } = await admin.auth.admin.getUserById(user_id)
      if (getErr || !target?.user) return json({ error: getErr?.message ?? 'Professor não encontrado' }, 404)

      const { error } = await admin.auth.admin.updateUserById(user_id, {
        email,
        email_confirm: true,
        user_metadata: { ...target.user.user_metadata, full_name },
      })
      if (error) return json({ error: error.message }, 400)

      // profiles.full_name é o nome usado nas outras telas (turmas, listas etc.)
      const { error: profileErr } = await admin.from('profiles').upsert({ id: user_id, full_name })
      if (profileErr) return json({ error: `Login atualizado, mas o perfil falhou: ${profileErr.message}` }, 500)
      return json({ success: true })
    }

    if (body.action === 'delete') {
      if (!isCoord) return json({ error: 'Apenas coordenadores' }, 403)
      const parsed = DeleteSchema.safeParse(body)
      if (!parsed.success) return json({ error: 'Requisição inválida' }, 400)
      const { user_id } = parsed.data
      if (user?.id === user_id) return json({ error: 'Você não pode excluir a própria conta' }, 400)
      if (!(await isTeacher(user_id))) return json({ error: 'Professor não encontrado' }, 404)

      const { data: coordRole } = await admin
        .from('user_roles').select('role').eq('user_id', user_id).eq('role', 'coordenador').maybeSingle()
      if (coordRole) return json({ error: 'Este usuário também é coordenador; remova o papel de coordenador antes' }, 400)

      const { error } = await admin.auth.admin.deleteUser(user_id)
      if (error) return json({ error: error.message }, 400)
      return json({ success: true })
    }

    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) return json({ error: 'Dados inválidos: confira nome, e-mail e senha (mínimo 6 caracteres)' }, 400)
    const { role, full_name, email, password } = parsed.data

    if (!isCoord) {
      // Bootstrap: allow creating a coordinator only while none exists
      const { count } = await admin.from('user_roles').select('id', { count: 'exact', head: true }).eq('role', 'coordenador')
      if (!(role === 'coordenador' && (count ?? 0) === 0)) return json({ error: 'Apenas coordenadores' }, 403)
    }

    const { data: created, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { full_name },
      app_metadata: { must_change_password: true },
    })
    if (error || !created.user) {
      if (!error?.message?.includes('already')) return json({ error: error?.message ?? 'Falha ao criar' }, 400)
      // Existing account (e.g. self sign-up): reuse it if it has no role yet
      const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 })
      const existing = list?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())
      if (!existing) return json({ error: 'Este e-mail já está cadastrado' }, 400)
      const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', existing.id)
      if ((roles ?? []).length > 0) return json({ error: 'Este e-mail já está cadastrado com outro perfil' }, 400)
      const { error: upErr } = await admin.auth.admin.updateUserById(existing.id, {
        password, email_confirm: true,
        user_metadata: { ...existing.user_metadata, full_name },
        app_metadata: { ...existing.app_metadata, must_change_password: true },
      })
      if (upErr) return json({ error: upErr.message }, 400)
      const { error: rErr } = await admin.from('user_roles').insert({ user_id: existing.id, role })
      if (rErr) return json({ error: 'Falha ao atribuir perfil' }, 500)
      return json({ success: true, id: existing.id })
    }
    const { error: roleErr } = await admin.from('user_roles').insert({ user_id: created.user.id, role })
    if (roleErr) {
      await admin.auth.admin.deleteUser(created.user.id)
      return json({ error: 'Falha ao atribuir perfil' }, 500)
    }
    return json({ success: true, id: created.user.id })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Erro' }, 500)
  }
})
