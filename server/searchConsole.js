// B9c: Google Search Console a nombre de la cuenta de servicio de Nebu (opción A de Samuel). Sin librería de Google: el permiso
// se pide con un JWT firmado (RS256, crypto de Node). Verificación por etiqueta META en el inicio publicado: sirve igual para la
// dirección de Vercel y para un dominio comprado (la etiqueta viaja con el sitio), así que no hace falta tocar el DNS.
import crypto from 'crypto';

const SCOPES = 'https://www.googleapis.com/auth/siteverification https://www.googleapis.com/auth/webmasters';
const SV = 'https://www.googleapis.com/siteVerification/v1';
const SC = 'https://searchconsole.googleapis.com/webmasters/v3';
const TOKEN_RE = /^[A-Za-z0-9_-]{10,100}$/;   // lo que Google da en content="…"; nada más entra al HTML publicado

/** La llave de la cuenta de servicio (JSON completo en GOOGLE_SERVICE_ACCOUNT_JSON); null si falta o está rota. */
export function serviceAccount(raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
  try {
    const j = JSON.parse(raw ?? '');
    return j?.client_email && j?.private_key ? { email: j.client_email, key: j.private_key } : null;
  } catch { return null; }
}

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

export function signedAssertion(sa, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.email, scope: SCOPES, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 })}`;
  return `${body}.${crypto.createSign('RSA-SHA256').update(body).sign(sa.key, 'base64url')}`;
}

/** La etiqueta que va en el <head> del inicio publicado. */
export const verifyTag = (token) => (TOKEN_RE.test(token ?? '') ? `<meta name="google-site-verification" content="${token}" />` : null);

export function injectHeadTag(html, tag) {
  const i = html.toLowerCase().indexOf('</head>');
  return i < 0 ? tag + html : html.slice(0, i) + tag + html.slice(i);
}

/** Cliente de Google con fetch inyectado. Cada llamada devuelve { ok, status, body }; el mensaje de Google va en `why`. */
export function searchConsoleClient({ sa, fetchImpl = fetch, now = Date.now }) {
  let access = null;
  async function token() {
    if (access && access.exp > now() + 60_000) return access.value;
    const r = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedAssertion(sa, now()) }).toString(),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body?.access_token) throw Object.assign(new Error(`token ${r.status}: ${body?.error_description ?? body?.error ?? 'sin detalle'}`), { google: true });
    access = { value: body.access_token, exp: now() + (body.expires_in ?? 3600) * 1000 };
    return access.value;
  }
  async function call(method, url, json) {
    const r = await fetchImpl(url, { method, headers: { Authorization: `Bearer ${await token()}`, ...(json ? { 'Content-Type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined });
    const body = r.status === 204 ? {} : await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, body, why: String(body?.error?.message ?? `HTTP ${r.status}`).slice(0, 300) };
  }
  const site = (url) => ({ type: 'SITE', identifier: url });
  return {
    /** El código de la etiqueta META para esta dirección (siempre el mismo para la misma cuenta y dirección). */
    async getToken(url) {
      const r = await call('POST', `${SV}/token`, { site: site(url), verificationMethod: 'META' });
      if (!r.ok) return r;
      const m = /content="([^"]+)"/.exec(r.body?.token ?? '');
      return m && TOKEN_RE.test(m[1]) ? { ok: true, token: m[1] } : { ok: false, status: 502, why: 'Google devolvió una etiqueta con otra forma' };
    },
    verify: (url) => call('POST', `${SV}/webResource?verificationMethod=META`, { site: site(url) }),
    addSite: (url) => call('PUT', `${SC}/sites/${encodeURIComponent(url)}`),
    submitSitemap: (url, feed) => call('PUT', `${SC}/sites/${encodeURIComponent(url)}/sitemaps/${encodeURIComponent(feed)}`),
    /** Agrega un dueño sin quitar a los que ya están. */
    async addOwner(url, email) {
      const id = encodeURIComponent(url);
      const cur = await call('GET', `${SV}/webResource/${id}`);
      if (!cur.ok) return cur;
      const owners = [...new Set([...(cur.body.owners ?? []), email])];
      return call('PUT', `${SV}/webResource/${id}`, { site: site(url), owners });
    },
  };
}

// B9c-2: «Agregarlo a mi Search Console». Google solo agrega un sitio a la lista de quien llama, así que la persona da UNA vez
// un permiso corto (solo Search Console); se usa al momento y se devuelve a Google. No se guarda nada.
const USER_SCOPE = 'https://www.googleapis.com/auth/webmasters';

export function userAuthUrl({ clientId, redirectUri, state }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: `openid email ${USER_SCOPE}`, prompt: 'select_account', state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** El regreso de Google: dueño (con la cuenta de Nebu) + sitio en SU lista (con su permiso). Devuelve 'ok' | 'scopes' | 'failed'. */
export async function addToUserList({ client, fetchImpl = fetch, clientId, clientSecret, redirectUri, code, url, log = () => {}, onAdded = async () => {} }) {
  const r = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }).toString(),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) { log(`token ${r.status}: ${body.error ?? ''}`); return 'failed'; }
  const revoke = () => fetchImpl('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: body.access_token }).toString() }).catch(() => {});
  try {
    if (!String(body.scope ?? '').split(/\s+/).includes(USER_SCOPE)) return 'scopes';
    let email = null;
    try { email = JSON.parse(Buffer.from(String(body.id_token).split('.')[1], 'base64url').toString('utf8')).email ?? null; } catch { /* sin id_token */ }
    if (!email) { log('sin correo en id_token'); return 'failed'; }
    const o = await client.addOwner(url, email);
    if (!o.ok) { log(`owner: ${o.why}`); return 'failed'; }
    const a = await fetchImpl(`${SC}/sites/${encodeURIComponent(url)}`, { method: 'PUT', headers: { Authorization: `Bearer ${body.access_token}` } });
    if (!a.ok) { log(`sites.add ${a.status}: ${String((await a.json().catch(() => ({})))?.error?.message ?? '').slice(0, 300)}`); return 'failed'; }
    await onAdded(email).catch((e) => log(`no se guardó quién lo agregó: ${e?.message ?? e}`));   // B9c-3: solo el aviso; el alta ya pasó
    return 'ok';
  } finally { await revoke(); }
}

/**
 * Un paso del botón «Conectar con Google». `state` = lo guardado (forge_projects.search_console). Devuelve el estado nuevo a guardar.
 * Sin código o con otra dirección → pide código y queda «falta publicar». Con código pero sin publicar después → igual, sin llamar a Google.
 */
export async function connectStep({ client, url, state, lastDeployedAt, hasSitemap, now = () => new Date().toISOString() }) {
  const s = state && state.site === url ? state : null;
  if (!s?.token) {
    const t = await client.getToken(url);
    if (!t.ok) return { site: url, status: 'failed', error: t.why, at: now() };
    return { site: url, token: t.token, tokenAt: now(), status: 'needs_publish', at: now() };
  }
  if (!lastDeployedAt || Date.parse(lastDeployedAt) < Date.parse(s.tokenAt)) return { ...s, status: 'needs_publish', error: null, at: now() };
  const v = await client.verify(url);
  if (!v.ok) return { ...s, status: 'failed', error: v.why, at: now() };
  const a = await client.addSite(url);
  if (!a.ok) return { ...s, status: 'failed', error: a.why, at: now() };
  let sitemap = null;
  if (hasSitemap) {
    const m = await client.submitSitemap(url, `${url}sitemap.xml`);
    sitemap = m.ok ? 'sent' : `failed: ${m.why}`;
  }
  return { ...s, status: 'connected', error: null, sitemap, at: now() };
}
