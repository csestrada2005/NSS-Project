// Acceso al sitio de un proyecto: destino del formulario, roles/usuarios del sitio y llaves (secretos). Mudado de server.js (B5.10e) sin cambiar lógica: el texto de cada ruta es el original.
// El valor de un secreto entra y nunca sale (ver server/projectSecrets.js). siteServicesState se queda en server.js (lo usan otras partes) y llega por `deps`.
import { createClient } from '@supabase/supabase-js';
import { cleanCc, isEmail } from '../formInbox.js';
import { normalizeWhatsapp } from '../siteWhatsapp.js';
import { readRolesState, createProjectUser, setUserRole, deleteProjectUser } from '../projectRoles.js';
import { SHAREABLE_ROLES, pickInvitees } from '../projectAccess.js';
import { deleteServerSecret, isValidSecretName, isValidSecretValue, listServerSecretNames, requiredSecretsFromFiles, secretsStatus, setServerSecret } from '../projectSecrets.js';

export function registerProyectoAcceso(app, deps) {
  const { SUPABASE_MANAGEMENT_TOKEN, decryptAES256, logCrm, logSitio, requireProjectOwner, requireProjectOwnership, siteServicesState, supabaseAdmin } = deps;

  // A dónde llega el formulario del sitio (Bloque 3): lo lee y lo cambia el dueño del proyecto; el cambio vale al instante, sin republicar.
  app.get('/api/projects/:projectId/form-destination', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    // `*`: la columna `cc` (CM2) puede no existir si la migración 20240175 no se ha aplicado.
    const { data, error } = await supabaseAdmin.from('forge_form_destinations').select('*').eq('project_id', projectId).maybeSingle();
    if (error) return res.status(500).json({ error: 'Could not read' });
    // Brief G: si no hay destino guardado y el sitio tiene Google conectado, llega al correo de esa cuenta: se muestra como valor por defecto.
    const g = await siteServicesState(projectId).catch(() => null);
    res.json({ email: data?.email ?? '', cc: Array.isArray(data?.cc) ? data.cc : [], googleEmail: g?.googleOn ? g.googleEmail : null });
  });
  app.put('/api/projects/:projectId/form-destination', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!isEmail(email)) return res.status(400).json({ error: 'Invalid email' });
    const cc = cleanCc(req.body?.cc, email);   // CM2: hasta 2 correos más
    if (!cc) return res.status(400).json({ error: 'Invalid extra emails', code: 'BAD_CC' });
    const row = { project_id: projectId, email, updated_at: new Date().toISOString() };
    let { error } = await supabaseAdmin.from('forge_form_destinations').upsert({ ...row, cc });
    // Sin la migración 20240175 la columna no existe: un destino solo se guarda igual que antes; con extras se avisa.
    const noColumn = error && /\bcc\b/.test(error.message ?? '');
    if (noColumn && !cc.length) ({ error } = await supabaseAdmin.from('forge_form_destinations').upsert(row));
    else if (noColumn) { logSitio('[form] falta la migración 20240175 (cc)'); return res.status(409).json({ error: 'Missing migration', code: 'NO_MIGRATION' }); }
    if (error) { logSitio('[form] destination save error:', error.message); return res.status(500).json({ error: 'Could not save' }); }
    res.json({ ok: true });
  });

  // WN4: WhatsApp del negocio (el sitio arma enlaces wa.me con el mensaje ya escrito). Vacío = quitarlo.
  app.get('/api/projects/:projectId/whatsapp', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    const { data, error } = await supabaseAdmin.from('forge_projects').select('whatsapp').eq('id', projectId).maybeSingle();
    if (error) return res.status(500).json({ error: 'Could not read' });
    res.json({ number: data?.whatsapp ?? '' });
  });
  app.put('/api/projects/:projectId/whatsapp', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    const raw = typeof req.body?.number === 'string' ? req.body.number.trim() : '';
    const number = raw ? normalizeWhatsapp(raw) : null;
    if (raw && !number) return res.status(400).json({ error: 'Invalid number' });
    const { error } = await supabaseAdmin.from('forge_projects').update({ whatsapp: number }).eq('id', projectId);
    if (error) { logSitio('[whatsapp] save error:', error.message); return res.status(500).json({ error: 'Could not save' }); }
    res.json({ ok: true, number: number ?? '' });
  });

  // ---------------------------------------------------------------------------
  // Llaves del proyecto "como Lovable" (2026-10-08): viven SÓLO en los secretos
  // del servidor del proyecto (server/projectSecrets.js). El valor entra y nunca
  // sale: no se devuelve, no se loguea, no se guarda en Wyrd.
  // ---------------------------------------------------------------------------
  async function projectSecretsContext(projectId) {
    const [{ data: project }, { data: fileRows }] = await Promise.all([
      supabaseAdmin.from('forge_projects').select('supabase_project_ref').eq('id', projectId).single(),
      supabaseAdmin.from('forge_files').select('path, content').eq('project_id', projectId).like('path', 'supabase/functions/%'),
    ]);
    return { ref: project?.supabase_project_ref ?? null, required: requiredSecretsFromFiles(fileRows ?? []) };
  }

  // ---------------------------------------------------------------------------
  // Pestaña "Roles" (2026-10-14, Samuel): usuarios y roles de la base DEL
  // PROYECTO, sin IA ni SQL. La lógica vive en server/projectRoles.js; aquí sólo
  // el dueño, la llave (nunca sale del servidor) y las respuestas.
  // ---------------------------------------------------------------------------
  async function projectRolesContext(req, res, projectId) {
    if (!(await requireProjectOwnership(req, res, projectId))) return null;
    if (!supabaseAdmin) { res.status(503).json({ error: 'Database not configured' }); return null; }
    const { data: project } = await supabaseAdmin
      .from('forge_projects')
      .select('supabase_project_url, supabase_service_role_key_enc')
      .eq('id', projectId)
      .single();
    if (!project?.supabase_project_url || !project?.supabase_service_role_key_enc) {
      res.json({ status: 'no-db' });
      return null;
    }
    const client = createClient(project.supabase_project_url, decryptAES256(project.supabase_service_role_key_enc), {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const run = async (sql) => {
      const { data, error } = await client.rpc('exec_sql', { query: sql });
      return error ? { ok: false, error: error.message || String(error) } : { ok: true, rows: Array.isArray(data) ? data : [] };
    };
    return { client, run };
  }

  app.get('/api/projects/:projectId/roles', async (req, res) => {
    const { projectId } = req.params;
    const ctx = await projectRolesContext(req, res, projectId);
    if (!ctx) return;
    try {
      const state = await readRolesState(ctx.run);
      if (state.status === 'error') console.warn(`[roles] ${projectId} · no se pudo leer:`, state.error);
      res.json(state.status === 'error' ? { status: 'error' } : state);
    } catch (err) {
      logCrm(`[roles] ${projectId} · error:`, err?.message ?? err);
      res.json({ status: 'error' });
    }
  });

  app.post('/api/projects/:projectId/roles/users', async (req, res) => {
    const { projectId } = req.params;
    const ctx = await projectRolesContext(req, res, projectId);
    if (!ctx) return;
    const state = await readRolesState(ctx.run);
    const result = await createProjectUser(ctx.client, state, req.body ?? {});
    if (!result.ok) {
      console.warn(`[roles] ${projectId} · alta rechazada: ${result.error}${result.detail ? ` (${result.detail})` : ''}`);
      return res.status(400).json(result);
    }
    console.log(`[roles] ${projectId} · usuario creado rol=${req.body?.role} fichas=${(req.body?.fichas ?? []).join(',') || '-'}`);
    res.json(result);
  });

  app.put('/api/projects/:projectId/roles/users/:userId', async (req, res) => {
    const { projectId, userId } = req.params;
    const ctx = await projectRolesContext(req, res, projectId);
    if (!ctx) return;
    const state = await readRolesState(ctx.run);
    const result = await setUserRole(ctx.client, state, { userId, role: req.body?.role, assign: req.body?.assign === true });
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  });

  app.delete('/api/projects/:projectId/roles/users/:userId', async (req, res) => {
    const { projectId, userId } = req.params;
    const ctx = await projectRolesContext(req, res, projectId);
    if (!ctx) return;
    const result = await deleteProjectUser(ctx.client, { userId, confirmEmail: req.body?.confirmEmail });
    if (!result.ok) return res.status(400).json(result);
    console.log(`[roles] ${projectId} · usuario borrado`);
    res.json(result);
  });

  app.get('/api/projects/:projectId/secrets', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Database not configured' });
    const { ref, required } = await projectSecretsContext(projectId);
    // Sin base no hay servidor: lo que pidan las funciones "falta" y no se puede guardar.
    if (!ref) return res.json({ server: 'none', secrets: secretsStatus(required, []) });
    // El chat sólo pregunta qué falta: sin funciones que pidan llaves no hace falta ir al servidor.
    if (req.query.only === 'missing' && required.size === 0) return res.json({ server: 'ready', secrets: [] });
    if (!SUPABASE_MANAGEMENT_TOKEN) return res.json({ server: 'unavailable', secrets: secretsStatus(required, []) });
    try {
      const names = await listServerSecretNames(ref, SUPABASE_MANAGEMENT_TOKEN);
      res.json({ server: 'ready', secrets: secretsStatus(required, names) });
    } catch (err) {
      console.warn(`[secrets] ${projectId} · no se pudo leer el servidor:`, err?.message ?? err);
      res.json({ server: 'error', secrets: secretsStatus(required, []) });
    }
  });

  app.put('/api/projects/:projectId/secrets', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Secrets not configured', code: 'UNAVAILABLE' });
    const { name, value } = req.body ?? {};
    if (!isValidSecretName(name)) return res.status(400).json({ error: 'invalid name', code: 'BAD_NAME' });
    if (!isValidSecretValue(value)) return res.status(400).json({ error: 'invalid value', code: 'BAD_VALUE' });
    const { ref } = await projectSecretsContext(projectId);
    if (!ref) return res.status(409).json({ error: 'project has no database', code: 'NO_SERVER' });
    try {
      await setServerSecret(ref, SUPABASE_MANAGEMENT_TOKEN, name, value.trim());
    } catch (err) {
      console.error(`[secrets] ${projectId} · ${name} · no se pudo guardar:`, err?.message ?? err);
      return res.status(502).json({ error: 'No se pudo guardar la llave', code: 'SAVE_FAILED' });
    }
    console.log(`[secrets] ${projectId} · ${name} · guardada`);
    res.json({ ok: true });
  });

  app.delete('/api/projects/:projectId/secrets/:name', async (req, res) => {
    const { projectId, name } = req.params;
    if (!(await requireProjectOwnership(req, res, projectId))) return;
    if (!supabaseAdmin || !SUPABASE_MANAGEMENT_TOKEN) return res.status(503).json({ error: 'Secrets not configured', code: 'UNAVAILABLE' });
    if (!isValidSecretName(name)) return res.status(400).json({ error: 'invalid name', code: 'BAD_NAME' });
    const { ref } = await projectSecretsContext(projectId);
    if (!ref) return res.status(409).json({ error: 'project has no database', code: 'NO_SERVER' });
    try {
      await deleteServerSecret(ref, SUPABASE_MANAGEMENT_TOKEN, name);
    } catch (err) {
      console.error(`[secrets] ${projectId} · ${name} · no se pudo borrar:`, err?.message ?? err);
      return res.status(502).json({ error: 'No se pudo borrar la llave', code: 'DELETE_FAILED' });
    }
    console.log(`[secrets] ${projectId} · ${name} · borrada`);
    res.json({ ok: true });
  });

  // SH1 — Compartir proyecto: el dueño elige admins/devs del equipo y ellos editan el MISMO proyecto, sin aceptar nada.
  // Las filas de forge_project_collaborators las escribe solo el servidor (la base no deja escribirlas desde el navegador).
  const teamOf = async () => {
    const { data, error } = await supabaseAdmin.from('profiles').select('id, full_name, email, role, avatar_url').in('role', SHAREABLE_ROLES).order('full_name');
    return error ? null : data ?? [];
  };
  app.get('/api/projects/:projectId/share', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwner(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    const [team, { data: rows, error }] = await Promise.all([
      teamOf(),
      supabaseAdmin.from('forge_project_collaborators').select('user_id').eq('project_id', projectId).eq('status', 'accepted'),
    ]);
    if (!team || error) return res.status(500).json({ error: 'Could not read' });
    res.json({ team: team.filter((p) => p.id !== req.userId), members: (rows ?? []).map((r) => r.user_id) });
  });
  app.post('/api/projects/:projectId/share', async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireProjectOwner(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    const team = await teamOf();
    if (!team) return res.status(500).json({ error: 'Could not read' });
    const ids = pickInvitees(req.body?.userIds, team, req.userId);
    if (ids.length === 0) return res.status(400).json({ error: 'Nobody to share with' });
    const { data: existing, error: readErr } = await supabaseAdmin.from('forge_project_collaborators').select('id, user_id, status, role').eq('project_id', projectId).in('user_id', ids);
    if (readErr) return res.status(500).json({ error: 'Could not read' });
    const had = new Map((existing ?? []).map((r) => [r.user_id, r]));
    const fresh = ids.filter((id) => !had.has(id));
    // Filas viejas (invitación pendiente o rechazada del modal anterior): pasan a aceptada y de edición.
    const revived = ids.filter((id) => had.has(id) && had.get(id).status !== 'accepted');
    const fix = ids.filter((id) => had.has(id) && (had.get(id).status !== 'accepted' || had.get(id).role !== 'edit')).map((id) => had.get(id).id);
    if (fresh.length) {
      const { error } = await supabaseAdmin.from('forge_project_collaborators').insert(fresh.map((user_id) => ({ project_id: projectId, user_id, invited_by: req.userId, role: 'edit', status: 'accepted' })));
      if (error) { logSitio(`[share] ${projectId} · no se pudo compartir: ${error.message}`); return res.status(500).json({ error: 'Could not share' }); }
    }
    if (fix.length) {
      const { error } = await supabaseAdmin.from('forge_project_collaborators').update({ status: 'accepted', role: 'edit' }).in('id', fix);
      if (error) { logSitio(`[share] ${projectId} · no se pudo actualizar: ${error.message}`); return res.status(500).json({ error: 'Could not share' }); }
    }
    const told = [...fresh, ...revived];
    if (told.length) {
      const [{ data: project }, { data: me }] = await Promise.all([
        supabaseAdmin.from('forge_projects').select('name').eq('id', projectId).maybeSingle(),
        supabaseAdmin.from('profiles').select('full_name').eq('id', req.userId).maybeSingle(),
      ]);
      const { error } = await supabaseAdmin.from('notifications').insert(told.map((user_id) => ({
        user_id, type: 'project_shared', title: 'Te compartieron un proyecto',
        body: `${me?.full_name || 'Alguien del equipo'} compartió «${project?.name ?? 'un proyecto'}» contigo. Ya lo ves en tus proyectos de Wyrd.`,
        payload: { project_id: projectId }, read: false,
      })));
      if (error) logSitio(`[share] ${projectId} · aviso no enviado: ${error.message}`);   // compartir ya quedó; el aviso es extra
    }
    console.log(`[share] ${projectId} · compartido con ${told.length} persona(s)`);
    res.json({ ok: true, added: told.length });
  });
  app.delete('/api/projects/:projectId/share/:userId', async (req, res) => {
    const { projectId, userId } = req.params;
    if (!(await requireProjectOwner(req, res, projectId))) return;
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    const { error } = await supabaseAdmin.from('forge_project_collaborators').delete().eq('project_id', projectId).eq('user_id', userId);
    if (error) return res.status(500).json({ error: 'Could not remove' });
    console.log(`[share] ${projectId} · acceso quitado`);
    res.json({ ok: true });
  });
  // Proyectos que otros compartieron conmigo (para la lista de Wyrd), con el nombre de quien los comparte.
  app.get('/api/shared-projects', async (req, res) => {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Not configured' });
    const { data: rows, error } = await supabaseAdmin.from('forge_project_collaborators').select('project_id').eq('user_id', req.userId).eq('status', 'accepted');
    if (error) return res.status(500).json({ error: 'Could not read' });
    const ids = (rows ?? []).map((r) => r.project_id);
    if (ids.length === 0) return res.json({ projects: [] });
    const { data: projects, error: pErr } = await supabaseAdmin.from('forge_projects')
      .select('id, name, description, created_at, updated_at, deployment_url, supabase_project_ref, kind, user_id')
      .in('id', ids).eq('kind', 'static').neq('user_id', req.userId);
    if (pErr) return res.status(500).json({ error: 'Could not read' });
    const owners = [...new Set((projects ?? []).map((p) => p.user_id))];
    const { data: people } = owners.length ? await supabaseAdmin.from('profiles').select('id, full_name, email').in('id', owners) : { data: [] };
    const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name || p.email || null]));
    res.json({ projects: (projects ?? []).map(({ user_id, ...p }) => ({ ...p, shared_by: nameOf.get(user_id) ?? null })) });
  });
}
