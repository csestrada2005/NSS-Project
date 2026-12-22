// Cuentas de usuario de un sitio importado — D3 (2026-11-14). Correo y contraseña; D3b separa «cuentas» de «confirmación de correo».
// Encender cuentas = configurar el Auth del proyecto de Supabase del sitio con la API de administración (la misma de authSiteUrl.js y
// authSignup.js): registro permitido, autoconfirmar, contraseña mínima de 8. Nombres de campo de la referencia oficial
// (PATCH /v1/projects/{ref}/config/auth): disable_signup (boolean), mailer_autoconfirm (boolean), password_min_length (integer).
// Condiciones de seguridad (las de authSignup.js): el token y la llave de servicio del sitio SOLO se usan aquí como cabecera; ningún mensaje de
// error ni respuesta los lleva (solo códigos HTTP); el que llama verifica ANTES que el usuario es dueño del proyecto.
import { configureAuthSignup } from './authSignup.js';
import { ROLES_SQL } from './staticDbChange.js';
import { badCredentials, clientIdHint, disableOwnGoogle, enableOwnGoogle, googleValues, readOwnGoogle, requireNewPasswords, unverifiedUsers } from './staticGoogleOwn.js';
import { loggerFor } from './errorLog.js';
import { mayEditProject } from './projectAccess.js';
const logError = loggerFor('sitio');

export const ACCOUNTS_MIN_PASSWORD = 8;
export const USERS_PER_PAGE = 50;
const fail = (res, status, code, error) => res.status(status).json({ error, code });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const authUrl = (ref) => `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

/** ¿Hay cuentas? Contraseña mínima de 8 (la marca que pone enableAccounts). Registro (signupOpen) y confirmación de correo (confirmEmail) son interruptores aparte (D3b). */
export function accountsFrom(config) {
  return {
    enabled: Number(config?.password_min_length) >= ACCOUNTS_MIN_PASSWORD,
    signupOpen: config?.disable_signup !== true,
    confirmEmail: config?.mailer_autoconfirm === false,
  };
}

/** «Pedir confirmación de correo»: autoconfirmar apagado = confirmar. Lee de vuelta; lanza si Supabase no lo dejó. */
export async function setEmailConfirmation(ref, token, on, fetchImpl = fetch) {
  const up = await fetchImpl(authUrl(ref), { method: 'PATCH', headers: headers(token), body: JSON.stringify({ mailer_autoconfirm: !on }) });
  if (!up.ok) throw new Error(`PATCH config/auth ${up.status}`);
  const state = await readAccountsState(ref, token, fetchImpl);
  if (state.confirmEmail !== on) throw new Error('config/auth: la confirmación de correo no quedó como se pidió');
  return state;
}

export async function readAccountsState(ref, token, fetchImpl = fetch) {
  const r = await fetchImpl(authUrl(ref), { headers: headers(token) });
  if (!r.ok) throw new Error(`GET config/auth ${r.status}`);
  return accountsFrom(await r.json());
}

/** Enciende las cuentas. Idempotente. Lee de vuelta: si Supabase no dejó los tres valores, lanza (no se da por hecho). */
export async function enableAccounts(ref, token, fetchImpl = fetch) {
  const body = { disable_signup: false, mailer_autoconfirm: true, password_min_length: ACCOUNTS_MIN_PASSWORD };
  const up = await fetchImpl(authUrl(ref), { method: 'PATCH', headers: headers(token), body: JSON.stringify(body) });
  if (!up.ok) throw new Error(`PATCH config/auth ${up.status}`);
  const state = await readAccountsState(ref, token, fetchImpl);
  if (!state.enabled || !state.signupOpen || state.confirmEmail) throw new Error('config/auth: las cuentas no quedaron encendidas');
  return state;
}

/** Una página de usuarios (solo correo y fechas). La llave de servicio va en la cabecera y no vuelve en ningún campo. */
export async function listUsers(url, serviceKey, { page = 1, perPage = USERS_PER_PAGE } = {}, fetchImpl = fetch) {
  const r = await fetchImpl(`${url}/auth/v1/admin/users?page=${page}&per_page=${perPage}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } });
  if (!r.ok) throw new Error(`GET admin/users ${r.status}`);
  const body = await r.json();
  const users = (Array.isArray(body?.users) ? body.users : []).map((u) => ({ id: typeof u.id === 'string' ? u.id : null, email: u.email ?? null, created_at: u.created_at ?? null, last_sign_in_at: u.last_sign_in_at ?? null }));
  const total = Number(r.headers.get('x-total-count') ?? body?.total ?? users.length);
  return { users, total: Number.isFinite(total) ? total : users.length };
}

/** Correo de cada id (a lo más 50 por llamada): para mostrar de quién es cada fila de una tabla «user». */
export async function emailsFor(url, serviceKey, ids, fetchImpl = fetch) {
  const out = {};
  await Promise.all(ids.map(async (id) => {
    const r = await fetchImpl(`${url}/auth/v1/admin/users/${id}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } });
    if (r.ok) out[id] = (await r.json())?.email ?? null;
  }));
  return out;
}

/**
 * @param {{
 *   repo: () => object|null, requireOwner: Function,
 *   mgmtToken: () => string|undefined,
 *   target: (projectId: string) => Promise<{ ref: string, url: string, serviceKey: string }|null>,
 *   email?: { available: () => boolean, status: (ref: string) => Promise<{ active: boolean, sender: string|null }>, setup: (projectId: string, ref: string) => Promise<void> },
 *   google?: { customDomain?: (projectId: string) => Promise<string|null>, origins: (projectId: string) => Promise<string[]>, endSessions: (projectId: string, userId: string) => Promise<void>, forget: (projectId: string) => void },
 *   fetchImpl?: typeof fetch,
 * }} deps
 */
export function registerStaticAuth(app, { repo, requireOwner, mgmtToken, target, email = { available: () => false, status: async () => ({ active: false, sender: null }), setup: async () => {} }, google = { origins: async () => [], endSessions: async () => { throw new Error('sin sesiones'); }, forget: () => {} }, sql = async () => { throw new Error('sin SQL'); }, fetchImpl = fetch }) {
  async function owned(req, res) {
    const { projectId } = req.params;
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const project = await r.getProject(projectId);
    if (!mayEditProject(req, project)) { fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.'); return null; }
    if (project.kind !== 'static') { fail(res, 409, 'NOT_STATIC', 'Este proyecto no es un sitio importado.'); return null; }
    const t = await target(projectId);
    if (!t?.ref || !t?.url) { fail(res, 409, 'NO_DB', 'Este sitio todavía no tiene base de datos.'); return null; }
    return t;
  }
  const token = () => mgmtToken();
  /** D4: solo aquí se escribe en wyrd_roles (SQL del servidor; el id ya viene validado como uuid). */
  const markAdmin = async (projectId, userId, on) => {
    if (on) await sql(projectId, `${ROLES_SQL}\ninsert into public.wyrd_roles (user_id, role) values ('${userId}', 'admin') on conflict (user_id) do nothing;`);
    else await sql(projectId, `delete from public.wyrd_roles where user_id = '${userId}';`).catch((e) => { if (!/wyrd_roles/.test(String(e?.message))) throw e; });   // sin tabla = ya no es administrador
  };

  /** { enabled, signupOpen } del Auth del sitio. */
  app.get('/api/projects/:projectId/static-auth/status', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      if (!token()) return fail(res, 503, 'NOT_CONFIGURED', 'La administración de cuentas no está configurada.');
      const state = await readAccountsState(t.ref, token(), fetchImpl);
      // Correo de cuenta (D3b): available = Wyrd tiene con qué enviar; active = el Auth del sitio ya sale por Resend (se lee en vivo).
      const mail = email.available() ? await email.status(t.ref).catch(() => ({ active: false, sender: null })) : { active: false, sender: null };
      res.json({ ...state, email: { available: email.available(), active: mail.active, sender: mail.sender } });
    } catch (err) {
      logError('[static-auth] status failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'STATUS_FAILED', 'No se pudo leer el estado de las cuentas.');
    }
  });

  /** Activa el correo de cuenta del sitio (llave de solo envío propia del proyecto, SMTP y textos en español). Idempotente. */
  app.post('/api/projects/:projectId/static-auth/email/setup', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      if (!token() || !email.available()) return fail(res, 503, 'NOT_CONFIGURED', 'El correo de cuentas no está configurado.');
      await email.setup(req.params.projectId, t.ref);
      res.json({ active: true });
    } catch (err) {
      logError('[static-auth] email setup failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'EMAIL_FAILED', 'No se pudo activar el correo de cuentas.');
    }
  });

  /** «Pedir confirmación de correo al registrarse»: solo con el correo activo (si no, nadie recibiría el enlace y nadie podría entrar). */
  app.put('/api/projects/:projectId/static-auth/confirmation', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      if (!token()) return fail(res, 503, 'NOT_CONFIGURED', 'La administración de cuentas no está configurada.');
      if (typeof req.body?.on !== 'boolean') return fail(res, 400, 'BAD_BODY', 'Falta on (true o false).');
      if (req.body.on && !(email.available() && (await email.status(t.ref)).active)) return fail(res, 409, 'NO_EMAIL', 'Primero activa el correo de cuentas.');
      const state = await setEmailConfirmation(t.ref, token(), req.body.on, fetchImpl);
      res.json({ confirmEmail: state.confirmEmail });
    } catch (err) {
      logError('[static-auth] confirmation failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'CONFIRMATION_FAILED', 'No se pudo cambiar la confirmación de correo.');
    }
  });

  /** Lista de solo lectura, 50 por página. */
  app.get('/api/projects/:projectId/static-auth/users', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      const page = Math.min(1000, Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1));
      const out = await listUsers(t.url, t.serviceKey, { page, perPage: USERS_PER_PAGE }, fetchImpl);
      // D4: quién es administrador (la tabla puede no existir todavía: entonces nadie).
      let admins = new Set();
      let rolesOn = false;
      try {
        const rows = await sql(req.params.projectId, 'select user_id::text as id from public.wyrd_roles');
        admins = new Set((Array.isArray(rows) ? rows : []).map((x) => x.id));
        rolesOn = true;
      } catch { /* sin wyrd_roles */ }
      res.json({ ...out, users: out.users.map((u) => ({ ...u, admin: Boolean(u.id && admins.has(u.id)) })), rolesOn, page, perPage: USERS_PER_PAGE });
    } catch (err) {
      logError('[static-auth] users failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'USERS_FAILED', 'No se pudo leer la lista de usuarios.');
    }
  });

  /** D4: el dueño marca o quita a un administrador. Solo aquí se escribe en wyrd_roles (SQL del servidor, id validado como uuid). */
  app.put('/api/projects/:projectId/static-auth/users/:userId/admin', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      const { userId } = req.params;
      if (!UUID_RE.test(userId)) return fail(res, 400, 'BAD_USER', 'Usuario no válido.');
      if (typeof req.body?.on !== 'boolean') return fail(res, 400, 'BAD_BODY', 'Falta on (true o false).');
      if (req.body.on) {
        const who = await emailsFor(t.url, t.serviceKey, [userId], fetchImpl);
        if (!who[userId]) return fail(res, 404, 'NO_USER', 'Ese usuario ya no existe.');
      }
      await markAdmin(req.params.projectId, userId, req.body.on);
      res.json({ admin: req.body.on });
    } catch (err) {
      logError('[static-auth] admin mark failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'ADMIN_FAILED', 'No se pudo cambiar el administrador.');
    }
  });

  // B-2 (MCP): lo mismo, por correo. Así Claude nunca recibe la lista de correos de los visitantes: solo «hecho» o «no existe».
  // shortcut: recorre la lista de 50 en 50 hasta 40 páginas (2,000 cuentas); un sitio con más necesita buscar en la base de Auth.
  app.post('/api/projects/:projectId/static-auth/admin-by-email', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail(res, 400, 'BAD_EMAIL', 'Correo no válido.');
      if (typeof req.body?.on !== 'boolean') return fail(res, 400, 'BAD_BODY', 'Falta on (true o false).');
      let id = null;
      for (let page = 1; page <= 40 && !id; page++) {
        const out = await listUsers(t.url, t.serviceKey, { page, perPage: USERS_PER_PAGE }, fetchImpl);
        id = out.users.find((u) => (u.email ?? '').toLowerCase() === email)?.id ?? null;
        if (out.users.length < USERS_PER_PAGE) break;
      }
      if (!id || !UUID_RE.test(id)) return fail(res, 404, 'NO_USER', 'No hay ninguna cuenta del sitio con ese correo.');
      await markAdmin(req.params.projectId, id, req.body.on);
      res.json({ admin: req.body.on });
    } catch (err) {
      logError('[static-auth] admin por correo:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'ADMIN_FAILED', 'No se pudo cambiar el administrador.');
    }
  });

  /**
   * D4: el dueño le pone contraseña a un ADMINISTRADOR (p. ej. entró con Google y el panel del sitio pide correo y contraseña). A un usuario
   * normal no: la fila de wyrd_roles lo decide en el servidor, no el navegador. La contraseña viaja solo a Supabase: no se guarda, no se registra
   * y ninguna respuesta ni error la lleva.
   */
  app.put('/api/projects/:projectId/static-auth/users/:userId/password', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      const { userId } = req.params;
      if (!UUID_RE.test(userId)) return fail(res, 400, 'BAD_USER', 'Usuario no válido.');
      const pw = req.body?.password;
      if (typeof pw !== 'string' || pw.length < ACCOUNTS_MIN_PASSWORD || Buffer.byteLength(pw, 'utf8') > 72) return fail(res, 400, 'BAD_PASSWORD', `La contraseña debe tener entre ${ACCOUNTS_MIN_PASSWORD} y 72 caracteres.`);
      let isAdmin = false;
      try { isAdmin = (await sql(req.params.projectId, `select 1 as ok from public.wyrd_roles where user_id = '${userId}'`))?.length > 0; } catch { /* sin wyrd_roles: nadie es administrador */ }
      if (!isAdmin) return fail(res, 403, 'NOT_ADMIN', 'Solo se puede cambiar la contraseña de un administrador.');
      const r = await fetchImpl(`${t.url}/auth/v1/admin/users/${userId}`, { method: 'PUT', headers: { apikey: t.serviceKey, Authorization: `Bearer ${t.serviceKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
      if (r.status === 422) return fail(res, 422, 'WEAK_PASSWORD', 'Esa contraseña no la acepta el sistema de cuentas. Usa otra más larga o distinta.');
      if (!r.ok) throw new Error(`PUT admin/users/id ${r.status}`);
      res.json({ ok: true });
    } catch (err) {
      logError('[static-auth] admin password failed:', err?.message ?? err);   // el mensaje es solo un código HTTP
      if (!res.headersSent) fail(res, 502, 'PASSWORD_FAILED', 'No se pudo cambiar la contraseña.');
    }
  });

  /** «Permitir que cualquiera se registre»: apaga o enciende el registro público. */
  app.put('/api/projects/:projectId/static-auth/signup', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      if (!token()) return fail(res, 503, 'NOT_CONFIGURED', 'La administración de cuentas no está configurada.');
      if (typeof req.body?.open !== 'boolean') return fail(res, 400, 'BAD_BODY', 'Falta open (true o false).');
      const r = await configureAuthSignup(t.ref, token(), !req.body.open, fetchImpl);
      if (!r.verified) return fail(res, 502, 'NOT_VERIFIED', 'Supabase no confirmó el cambio.');
      res.json({ signupOpen: req.body.open });
    } catch (err) {
      logError('[static-auth] signup failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'SIGNUP_FAILED', 'No se pudo cambiar el registro.');
    }
  });

  /** «Usar el Google de este negocio» (D3c): estado, valores a copiar en Google Cloud y condiciones. El secreto jamás sale. */
  app.get('/api/projects/:projectId/static-auth/google-own', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      if (!token()) return fail(res, 503, 'NOT_CONFIGURED', 'La administración de cuentas no está configurada.');
      const [own, state, bad, origins, customDomain] = await Promise.all([readOwnGoogle(t.ref, token(), fetchImpl), readAccountsState(t.ref, token(), fetchImpl), unverifiedUsers(t.url, t.serviceKey, fetchImpl), google.origins(req.params.projectId), google.customDomain ? google.customDomain(req.params.projectId) : null]);
      res.json({ configured: own.enabled, clientIdHint: own.enabled ? clientIdHint(own.clientId) : null, customDomain: customDomain ?? null, values: googleValues({ origins, siteUrl: t.url }), conditions: { confirmEmail: state.confirmEmail, unverified: bad.length } });
    } catch (err) {
      logError('[static-auth] google-own status failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'GOOGLE_OWN_FAILED', 'No se pudo leer el estado de Google.');
    }
  });

  app.put('/api/projects/:projectId/static-auth/google-own', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      if (!token()) return fail(res, 503, 'NOT_CONFIGURED', 'La administración de cuentas no está configurada.');
      const { clientId, clientSecret } = req.body ?? {};
      const why = badCredentials(clientId, clientSecret);
      if (why) return fail(res, 400, 'BAD_BODY', why === 'clientId' ? 'El ID de cliente debe terminar en .apps.googleusercontent.com.' : 'El secreto debe tener entre 10 y 200 caracteres, sin espacios.');
      if (!(await readAccountsState(t.ref, token(), fetchImpl)).confirmEmail) return fail(res, 409, 'NEEDS_CONFIRMATION', 'Primero enciende «Pedir confirmación de correo al registrarse».');
      const bad = await unverifiedUsers(t.url, t.serviceKey, fetchImpl);
      if (bad.length) return res.status(409).json({ error: 'Hay usuarios con contraseña sin verificar.', code: 'UNVERIFIED_USERS', count: bad.length });
      await enableOwnGoogle(t.ref, token(), clientId, clientSecret, fetchImpl);
      google.forget(req.params.projectId);
      res.json({ configured: true, clientIdHint: clientIdHint(clientId) });
    } catch (err) {
      logError('[static-auth] google-own save failed:', err?.message ?? err);   // sin el cuerpo: ahí va el secreto
      if (!res.headersSent) fail(res, 502, 'GOOGLE_OWN_FAILED', 'No se pudo configurar Google.');
    }
  });

  app.post('/api/projects/:projectId/static-auth/google-own/require-reset', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      const count = await requireNewPasswords(t.url, t.serviceKey, await unverifiedUsers(t.url, t.serviceKey, fetchImpl), (id) => google.endSessions(req.params.projectId, id), fetchImpl);
      res.json({ count });
    } catch (err) {
      logError('[static-auth] require-reset failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'RESET_FAILED', 'No se pudo exigir la nueva contraseña.');
    }
  });

  app.delete('/api/projects/:projectId/static-auth/google-own', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      if (!token()) return fail(res, 503, 'NOT_CONFIGURED', 'La administración de cuentas no está configurada.');
      await disableOwnGoogle(t.ref, token(), fetchImpl);
      google.forget(req.params.projectId);
      res.json({ configured: false });
    } catch (err) {
      logError('[static-auth] google-own off failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'GOOGLE_OWN_FAILED', 'No se pudo volver al Google de Wyrd.');
    }
  });

  /** Correos de los user_id que muestra una tabla «user» (máx. 50). */
  app.post('/api/projects/:projectId/static-auth/emails', async (req, res) => {
    try {
      const t = await owned(req, res);
      if (!t) return;
      const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids)] : null;
      if (!ids || ids.length > 50 || ids.some((i) => typeof i !== 'string' || !UUID_RE.test(i))) return fail(res, 400, 'BAD_BODY', 'ids inválidos (hasta 50 uuid).');
      res.json({ emails: await emailsFor(t.url, t.serviceKey, ids, fetchImpl) });
    } catch (err) {
      logError('[static-auth] emails failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'EMAILS_FAILED', 'No se pudieron leer los correos.');
    }
  });
}
