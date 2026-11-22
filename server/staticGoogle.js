// Entrar con Google en un sitio importado, vía Wyrd — D3b parte 2 (2026-11-14).
// Wyrd hace el inicio de sesión con SU cliente de Google y le entrega al sitio un pase de un solo uso (token_hash de un enlace mágico);
// el sitio lo canjea con wyrdDb.auth.verifyOtp. Nada de Google se configura en la base del sitio y el secreto no sale de aquí.
// Condiciones: rutas públicas SIN cookies (ni se leen ni se ponen), límite por IP, `state` firmado que caduca en 10 min,
// id_token verificado (firma RS256 con las llaves públicas de Google, emisor, audiencia, vigencia, email_verified),
// y el pase vuelve al sitio por redirección al origin validado, dentro del # (el fragmento no viaja a ningún servidor). Sin ventana emergente: Google corta el window.opener. La llave de servicio del sitio solo viaja como cabecera.
import crypto from 'node:crypto';
import { loggerFor } from './errorLog.js';
const logError = loggerFor('sitio');

export const STATE_TTL_MS = 10 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

const b64 = (buf) => Buffer.from(buf).toString('base64url');
// Clave propia de este uso, derivada del secreto del cliente de Google: sin variable nueva y sin reutilizar el secreto tal cual como clave.
const stateKey = (secret) => crypto.createHmac('sha256', String(secret)).update('wyrd:site-google-state:v1').digest();
const mac = (secret, body) => crypto.createHmac('sha256', stateKey(secret)).update(body).digest();

/** state = base64url(json).firma. Lleva projectId, origin, un valor aleatorio y la caducidad. */
export function signState(secret, { projectId, origin, ret = '/' }, now = Date.now()) {
  const body = b64(JSON.stringify({ p: projectId, o: origin, r: ret, n: crypto.randomBytes(12).toString('base64url'), exp: now + STATE_TTL_MS }));
  return `${body}.${b64(mac(secret, body))}`;
}

/** { projectId, origin, ret } o null (formato malo, firma mala o vencido). */
export function verifyState(secret, state, now = Date.now()) {
  if (typeof state !== 'string' || state.length > 2000) return null;
  const [body, sig, extra] = state.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = mac(secret, body);
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const d = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof d.exp !== 'number' || d.exp < now || typeof d.p !== 'string' || typeof d.o !== 'string') return null;
    return { projectId: d.p, origin: d.o, ret: safeRet(d.r) };
  } catch { return null; }
}

/** Ruta a la que vuelve el visitante: solo una ruta del propio sitio (empieza con una sola /), sin saltos de línea ni \. Otra cosa → '/'. */
export const safeRet = (r) => (typeof r === 'string' && r.length <= 300 && /^\/(?![/\\])[^\\\u0000-\u001f]*$/.test(r) ? r : '/');

/** Origin exacto (esquema + host + puerto) o null. Una URL con ruta, usuario o algo extra no es un origin. */
export function exactOrigin(value) {
  try {
    const u = new URL(String(value));
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.origin === String(value) ? u.origin : null;
  } catch { return null; }
}

/** Valida el id_token de Google. Devuelve { email, name } o lanza con un motivo corto (sin el token). */
export async function verifyIdToken(idToken, { clientId, fetchImpl = fetch, now = Date.now(), certs }) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw new Error('id_token: formato');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (header.alg !== 'RS256') throw new Error('id_token: algoritmo');
  const keys = certs ?? (await (await fetchImpl(GOOGLE_CERTS)).json()).keys ?? [];
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('id_token: llave desconocida');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('id_token: firma');
  if (!ISSUERS.includes(claims.iss)) throw new Error('id_token: emisor');
  if (claims.aud !== clientId) throw new Error('id_token: audiencia');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now) throw new Error('id_token: vencido');
  if (claims.email_verified !== true) throw new Error('id_token: correo sin verificar');
  if (typeof claims.email !== 'string' || !claims.email.includes('@')) throw new Error('id_token: sin correo');
  return { email: claims.email.toLowerCase() };
}

/**
 * Crea el usuario del sitio si no existe (correo ya confirmado) y genera un enlace mágico; devuelve su token_hash.
 * Si ya hay una cuenta con ese correo, se entra a ESA cuenta (Google ya verificó el correo).
 */
// Modo de Google de cada sitio, en memoria 60 s; lo borran el interruptor propio (PUT/DELETE de «Google de este negocio») y las cuentas.
const modes = new Map();
export const forgetMode = (projectId) => { modes.delete(projectId); };

export const GOOGLE_MARK = 'wyrd_google_verified';

/**
 * Devuelve { hash, reset }. Cuenta que ya existía y Google aún no la había verificado (sin la marca en app_metadata): alguien pudo
 * registrar ese correo con una contraseña sin confirmarlo, así que antes del pase se le pone una contraseña aleatoria, se cierran sus
 * sesiones (endSessions) y se marca. Orden pensado para reintentar: la marca va al final; si algo falla no hay pase. No hay dato de
 * cuándo se puso la contraseña: sin la marca siempre se trata como no verificada (el usuario recupera con «olvidé mi contraseña»).
 */
export async function passFor({ url, serviceKey, email, signupOpen = true, endSessions }, fetchImpl = fetch) {
  const h = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };
  const made = await fetchImpl(`${url}/auth/v1/admin/users`, { method: 'POST', headers: h, body: JSON.stringify({ email, email_confirm: true, app_metadata: { [GOOGLE_MARK]: true } }) });
  if (!made.ok && made.status !== 422) throw new Error(`admin/users ${made.status}`);   // 422 = ya existe
  if (made.ok && !signupOpen) {
    // El registro está cerrado y esa cuenta no existía: Google no es una puerta trasera. Se deshace lo que se acaba de crear.
    const id = (await made.json())?.id;
    if (id) await fetchImpl(`${url}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: h }).catch(() => null);
    throw new Error('registro cerrado');
  }
  const gen = async () => {
    const link = await fetchImpl(`${url}/auth/v1/admin/generate_link`, { method: 'POST', headers: h, body: JSON.stringify({ type: 'magiclink', email }) });
    if (!link.ok) throw new Error(`generate_link ${link.status}`);
    const body = await link.json();
    const hash = body?.hashed_token ?? body?.properties?.hashed_token;
    if (typeof hash !== 'string' || !hash) throw new Error('generate_link: sin token');
    return { body, hash };
  };
  let { body, hash } = await gen();
  if (made.ok || body?.app_metadata?.[GOOGLE_MARK] === true) return { hash, reset: false };
  const id = body?.id;
  if (typeof id !== 'string' || !id || typeof endSessions !== 'function') throw new Error('generate_link: sin usuario');
  const put = (data) => fetchImpl(`${url}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: h, body: JSON.stringify(data) });
  if (!(await put({ password: crypto.randomBytes(32).toString('base64url') })).ok) throw new Error('admin/users: contraseña');
  await endSessions(id);
  if (!(await put({ app_metadata: { ...(body.app_metadata ?? {}), [GOOGLE_MARK]: true } })).ok) throw new Error('admin/users: marca');
  // Modificar al usuario invalida el pase anterior: el que se entrega se genera DESPUÉS de reiniciar.
  ({ hash } = await gen());
  return { hash, reset: true };
}

/** Vuelta al sitio: redirección al origin exacto + ruta, con el resultado en el fragmento (#), que ningún servidor recibe. */
export const backTo = (origin, ret, fragment) => `${origin}${safeRet(ret)}#${fragment}`;

const plainPage = (text) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Entrar con Google</title></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:3rem 1rem"><p>${text}</p></body></html>`;

/**
 * @param {{
 *   clientId: () => string|undefined, clientSecret: () => string|undefined, appUrl: () => string,
 *   origins: (projectId: string) => Promise<string[]>,
 *   target: (projectId: string) => Promise<{ url: string, serviceKey: string }|null>,
 *   accountsOn: (projectId: string) => Promise<boolean>,
 *   signupOpen: (projectId: string) => Promise<boolean>,
 *   fetchImpl?: typeof fetch, now?: () => number, certs?: object[], limit?: number,
 * }} deps
 */
export function registerStaticGoogle(app, { clientId, clientSecret, appUrl, origins, target, accountsOn, signupOpen = async () => true, endSessions, ownOn = async () => false, fetchImpl = fetch, now = Date.now, certs, limit = 30 }) {
  const hits = new Map();   // ip → [marcas de tiempo]; simple y en memoria (una sola instancia)
  const limited = (req) => {
    const ip = String(req.ip ?? req.socket?.remoteAddress ?? '?');
    const t = now();
    const list = (hits.get(ip) ?? []).filter((x) => t - x < 10 * 60 * 1000);
    list.push(t);
    hits.set(ip, list);
    if (hits.size > 5000) hits.clear();
    return list.length > limit;
  };
  const html = (res, status, body) => { res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'" }); res.status(status).send(body); };
  const back = (res, to) => { res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.redirect(302, to); };
  const redirectUri = () => `${String(appUrl()).replace(/\/+$/, '')}/api/public/site-google/callback`;
  const on = () => Boolean(clientId() && clientSecret());

  app.get('/api/public/site/:projectId/google/start', async (req, res) => {
    try {
      if (limited(req)) return html(res, 429, plainPage('Demasiados intentos. Espera unos minutos.'));
      if (!on()) return html(res, 503, plainPage('Entrar con Google no está disponible.'));
      const { projectId } = req.params;
      const origin = exactOrigin(req.query.origin);
      if (!UUID_RE.test(projectId) || !origin) return html(res, 400, plainPage('Dirección no válida.'));
      if (!(await origins(projectId)).includes(origin)) return html(res, 403, plainPage('Este sitio no puede usar Entrar con Google desde esa dirección.'));
      if (!(await accountsOn(projectId))) return html(res, 409, plainPage('Este sitio no tiene cuentas encendidas.'));
      const q = new URLSearchParams({ client_id: clientId(), redirect_uri: redirectUri(), response_type: 'code', scope: 'openid email profile', state: signState(clientSecret(), { projectId, origin, ret: safeRet(req.query.ret) }, now()), prompt: 'select_account' });
      res.set('Cache-Control', 'no-store');
      res.redirect(302, `${GOOGLE_AUTH}?${q}`);
    } catch (err) {
      logError('[site-google] start failed:', err?.message ?? err);
      if (!res.headersSent) html(res, 502, plainPage('No se pudo iniciar. Inténtalo de nuevo.'));
    }
  });

  app.get('/api/public/site-google/callback', async (req, res) => {
    let origin = null; let ret = '/';
    try {
      if (limited(req)) return html(res, 429, plainPage('Demasiados intentos. Espera unos minutos.'));
      if (!on()) return html(res, 503, plainPage('Entrar con Google no está disponible.'));
      const st = verifyState(clientSecret(), req.query.state, now());
      if (!st) return html(res, 400, plainPage('El intento caducó o no es válido. Cierra esta ventana e inténtalo de nuevo.'));
      origin = st.origin; ret = st.ret;
      const fail = () => back(res, backTo(origin, ret, 'wyrd_error=1'));
      if (typeof req.query.code !== 'string' || req.query.error) return fail();
      // El origin se vuelve a comprobar: pudo dejar de ser del proyecto en esos 10 minutos.
      if (!(await origins(st.projectId)).includes(origin) || !(await accountsOn(st.projectId))) return fail();
      const tok = await fetchImpl(GOOGLE_TOKEN, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: req.query.code, client_id: clientId(), client_secret: clientSecret(), redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
      });
      if (!tok.ok) { console.warn('[site-google] token', tok.status); return fail(); }
      const { id_token: idToken } = await tok.json();
      const { email } = await verifyIdToken(idToken, { clientId: clientId(), fetchImpl, now: now(), certs });
      const site = await target(st.projectId);
      if (!site) return fail();
      const { hash: token_hash, reset } = await passFor({ url: site.url, serviceKey: site.serviceKey, email, signupOpen: await signupOpen(st.projectId), endSessions: (userId) => endSessions(st.projectId, userId) }, fetchImpl);
      console.log(`[site-auth] google-link project=${st.projectId} reset=${reset ? 1 : 0}`);
      back(res, backTo(origin, ret, `wyrd_pass=${encodeURIComponent(token_hash)}`));
    } catch (err) {
      console.warn('[site-google] callback failed:', err?.message ?? err);
      if (res.headersSent) return;
      origin ? back(res, backTo(origin, ret, 'wyrd_error=1')) : html(res, 400, plainPage('No se pudo entrar con Google.'));
    }
  });

  /** Camino de «Continuar con Google» para ese sitio, deducido del estado real del Auth. Público (lo llama el sitio desde su origen): sin cookies, sin datos. */
  app.get('/api/public/site/:projectId/google/mode', async (req, res) => {
    res.set({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    try {
      if (limited(req)) return res.status(429).json({ error: 'Demasiados intentos.' });
      const { projectId } = req.params;
      if (!UUID_RE.test(projectId)) return res.status(400).json({ error: 'Dirección no válida.' });
      const hit = modes.get(projectId);
      if (hit && hit.until > now()) return res.json({ mode: hit.mode });
      let mode = 'off';
      if ((await origins(projectId)).length && (await accountsOn(projectId))) mode = (await ownOn(projectId)) ? 'own' : on() ? 'wyrd' : 'off';
      if (modes.size > 2000) modes.clear();
      modes.set(projectId, { mode, until: now() + 60000 });
      res.json({ mode });
    } catch (err) {
      logError('[site-google] mode failed:', err?.message ?? err);
      if (!res.headersSent) res.status(502).json({ error: 'No se pudo leer.' });
    }
  });
}
