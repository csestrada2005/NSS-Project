// «Usar el Google de este negocio» — D3c parte 1 (2026-11-15). El dueño pega el ID de cliente y el secreto de un permiso de Google creado a nombre
// del negocio; Wyrd los pasa UNA vez al Auth del proyecto de Supabase del sitio (proveedor Google) y no guarda nada. Campos de la referencia
// oficial (PATCH /v1/projects/{ref}/config/auth): external_google_enabled, external_google_client_id, external_google_secret.
// Condiciones de seguridad: el secreto no se devuelve, no se registra y no aparece en ningún mensaje de error (solo códigos HTTP);
// el que llama verifica ANTES que el usuario es dueño del proyecto. Con credenciales propias el enlace de cuentas lo hace Supabase, no Wyrd.
import crypto from 'node:crypto';
import { GOOGLE_MARK } from './staticGoogle.js';

const SUFFIX = '.apps.googleusercontent.com';
const authUrl = (ref) => `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const mgmt = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
const admin = (serviceKey) => ({ apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' });

/** Forma del ID de cliente y del secreto; devuelve el motivo corto o null. */
export function badCredentials(clientId, clientSecret) {
  if (typeof clientId !== 'string' || !clientId.endsWith(SUFFIX) || clientId.length <= SUFFIX.length || clientId.length > 200 || /\s/.test(clientId)) return 'clientId';
  if (typeof clientSecret !== 'string' || clientSecret.length < 10 || clientSecret.length > 200 || /\s/.test(clientSecret)) return 'clientSecret';
  return null;
}

/** Últimos 12 caracteres del ID antes del sufijo (la pista que se muestra; nunca el ID completo). */
export const clientIdHint = (clientId) => String(clientId ?? '').replace(SUFFIX, '').slice(-12);

// shortcut: dominio registrable por heurística (dos etiquetas, tres si la segunda es com/co/org/net/gob/edu); sin lista de sufijos públicos, subir si aparece un caso raro.
const registrable = (host) => {
  const p = host.split('.');
  return p.slice(p.length >= 3 && /^(com|co|org|net|gob|edu)$/.test(p[p.length - 2]) ? -3 : -2).join('.');
};

/** Lo que el dueño copia en Google Cloud: dominios autorizados, orígenes de JavaScript y dirección de regreso del Auth de ESE proyecto. */
export function googleValues({ origins, siteUrl }) {
  const hosts = origins.map((o) => new URL(o).hostname);
  return {
    authorizedDomains: [...new Set([...hosts.map(registrable), registrable(new URL(siteUrl).hostname)])],
    jsOrigins: origins,
    redirectUri: `${siteUrl.replace(/\/+$/, '')}/auth/v1/callback`,
  };
}

/** { enabled, clientId } del proveedor Google del Auth del sitio. El secreto, si Supabase lo devolviera, se descarta aquí. */
export async function readOwnGoogle(ref, token, fetchImpl = fetch) {
  const r = await fetchImpl(authUrl(ref), { headers: mgmt(token) });
  if (!r.ok) throw new Error(`GET config/auth ${r.status}`);
  const c = await r.json();
  return { enabled: c?.external_google_enabled === true, clientId: typeof c?.external_google_client_id === 'string' ? c.external_google_client_id : '' };
}

/** Enciende el proveedor propio y lee de vuelta (encendido y con ese ID). Lanza sin incluir el secreto. */
export async function enableOwnGoogle(ref, token, clientId, clientSecret, fetchImpl = fetch) {
  const up = await fetchImpl(authUrl(ref), { method: 'PATCH', headers: mgmt(token), body: JSON.stringify({ external_google_enabled: true, external_google_client_id: clientId, external_google_secret: clientSecret }) });
  if (!up.ok) throw new Error(`PATCH config/auth ${up.status}`);
  const s = await readOwnGoogle(ref, token, fetchImpl);
  if (!s.enabled || s.clientId !== clientId) throw new Error('config/auth: Google propio no quedó encendido');
  return s;
}

export async function disableOwnGoogle(ref, token, fetchImpl = fetch) {
  const up = await fetchImpl(authUrl(ref), { method: 'PATCH', headers: mgmt(token), body: JSON.stringify({ external_google_enabled: false }) });
  if (!up.ok) throw new Error(`PATCH config/auth ${up.status}`);
  if ((await readOwnGoogle(ref, token, fetchImpl)).enabled) throw new Error('config/auth: Google propio sigue encendido');
}

/**
 * Usuarios con contraseña (proveedor email) sin la marca de Google: no se puede saber si su correo se confirmó de verdad ni cuándo se puso
 * la contraseña, así que todos cuentan (la regla segura). Solo ids.
 * shortcut: hasta 10 páginas de 1000 usuarios; un sitio mayor no podrá encender hasta que esto pagine mejor.
 */
export async function unverifiedUsers(url, serviceKey, fetchImpl = fetch) {
  const ids = [];
  for (let page = 1; page <= 10; page++) {
    const r = await fetchImpl(`${url}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers: admin(serviceKey) });
    if (!r.ok) throw new Error(`GET admin/users ${r.status}`);
    const users = (await r.json())?.users ?? [];
    for (const u of users) if (u?.id && (u.app_metadata?.providers ?? []).includes('email') && u.app_metadata?.[GOOGLE_MARK] !== true) ids.push(u.id);
    if (users.length < 1000) break;
  }
  return ids;
}

/** «Exigirles nueva contraseña»: aleatoria, sesiones cerradas y marca (así ya no cuentan). Recuperan con «olvidé mi contraseña». */
export async function requireNewPasswords(url, serviceKey, ids, endSessions, fetchImpl = fetch) {
  for (const id of ids) {
    const put = (data) => fetchImpl(`${url}/auth/v1/admin/users/${id}`, { method: 'PUT', headers: admin(serviceKey), body: JSON.stringify(data) });
    const cur = await fetchImpl(`${url}/auth/v1/admin/users/${id}`, { headers: admin(serviceKey) });
    if (!cur.ok) throw new Error(`GET admin/users/id ${cur.status}`);
    const meta = (await cur.json())?.app_metadata ?? {};
    if (!(await put({ password: crypto.randomBytes(32).toString('base64url') })).ok) throw new Error('admin/users: contraseña');
    await endSessions(id);
    if (!(await put({ app_metadata: { ...meta, [GOOGLE_MARK]: true } })).ok) throw new Error('admin/users: marca');
  }
  return ids.length;
}
