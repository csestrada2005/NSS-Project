// Conector de Google de Wyrd (Conectores, bloque 1). Funciones puras o con `fetchFn` inyectado, para probarlas sin Google.
// Un solo permiso pedido al conectar (no en el login): Calendar+Meet, Sheets, Drive sólo archivos propios, Gmail sólo enviar.
import crypto from 'crypto';

const G = 'https://www.googleapis.com/auth/';
export const GOOGLE_SCOPES = [`${G}calendar.events`, `${G}spreadsheets`, `${G}drive.file`, `${G}gmail.send`];
const BASE_SCOPES = ['openid', 'email'];
export const STATE_TTL_MS = 10 * 60 * 1000;

const b64 = (b) => Buffer.from(b).toString('base64url');

/** Firma {uid, returnTo, exp}: el regreso de Google no trae sesión, así que el `state` es lo único que dice de quién es. */
export function signState(secret, { uid, returnTo, gsc, gp }, now = Date.now()) {
  // B9c-2: `gsc` = dirección del sitio (`gp` = su proyecto) que va a la lista de Search Console de la persona (va firmada: el regreso no la puede cambiar).
  const body = b64(JSON.stringify({ uid, returnTo, ...(gsc ? { gsc, gp } : {}), exp: now + STATE_TTL_MS, n: crypto.randomBytes(8).toString('hex') }));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyState(secret, token, now = Date.now()) {
  if (typeof token !== 'string') return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = crypto.createHmac('sha256', secret).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p && typeof p.uid === 'string' && p.exp > now ? p : null;
  } catch {
    return null;
  }
}

/** Sólo rutas internas (evita que el regreso mande a otro sitio). */
export function safeReturnTo(p) {
  return typeof p === 'string' && /^\/(?!\/)[^\s\\]*$/.test(p) && p.length <= 300 ? p : '/forge';
}

export function buildAuthUrl({ clientId, redirectUri, state }) {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: [...BASE_SCOPES, ...GOOGLE_SCOPES].join(' '),
    access_type: 'offline', // sin esto Google no entrega refresh_token
    prompt: 'consent', // y con esto lo entrega siempre, también al reconectar
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Google deja desmarcar permisos al conectar: si falta alguno de los 4, no se acepta la conexión. */
export function missingScopes(granted) {
  const have = new Set(String(granted || '').split(/\s+/));
  return GOOGLE_SCOPES.filter((s) => !have.has(s));
}

async function postToken(fetchFn, params) {
  const r = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  let body = {};
  try { body = await r.json(); } catch { /* respuesta sin JSON */ }
  return { ok: r.ok, body };
}

/** Cambia el código por el permiso. Devuelve {ok:false, reason} sin guardar nada si algo no cuadra. */
export async function exchangeCode({ fetchFn = fetch, clientId, clientSecret, redirectUri, code }) {
  const { ok, body } = await postToken(fetchFn, { code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  if (!ok || !body.access_token) return { ok: false, reason: 'exchange' };
  const missing = missingScopes(body.scope);
  if (missing.length) return { ok: false, reason: 'scopes', accessToken: body.access_token, refreshToken: body.refresh_token };
  if (!body.refresh_token) return { ok: false, reason: 'no_refresh', accessToken: body.access_token };
  let email = null;
  try { email = JSON.parse(Buffer.from(String(body.id_token).split('.')[1], 'base64url').toString('utf8')).email ?? null; } catch { /* sin id_token */ }
  if (!email) return { ok: false, reason: 'no_email', accessToken: body.access_token, refreshToken: body.refresh_token };
  return { ok: true, refreshToken: body.refresh_token, scope: body.scope, email };
}

/** 'ok' | 'revoked' (el dueño lo quitó en Google) | 'error' (no se pudo saber; no se toca la conexión). */
export async function checkRefreshToken({ fetchFn = fetch, clientId, clientSecret, refreshToken }) {
  try {
    const { ok, body } = await postToken(fetchFn, { refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token' });
    if (ok && body.access_token) return 'ok';
    return body.error === 'invalid_grant' ? 'revoked' : 'error';
  } catch {
    return 'error';
  }
}

/** Mejor esfuerzo: si Google no contesta, igual se borra la conexión de Wyrd. */
export async function revokeToken(token, fetchFn = fetch) {
  try {
    const r = await fetchFn('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** Permiso de corta vida a partir del guardado. `revoked` = la persona lo quitó en Google (hay que reconectar). */
export async function accessTokenFor({ fetchFn = fetch, clientId, clientSecret, refreshToken }) {
  try {
    const { ok, body } = await postToken(fetchFn, { refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token' });
    if (ok && body.access_token) return { ok: true, accessToken: body.access_token };
    return { ok: false, revoked: body.error === 'invalid_grant' };
  } catch {
    return { ok: false, revoked: false };
  }
}

const authJson = (accessToken) => ({ Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' });

/** Evento con enlace de Meet en el calendario principal de quien confirma. `id` hace seguro reintentar: Google no crea dos Meet con el mismo requestId. */
export async function createMeetEvent({ fetchFn = fetch, accessToken, id, summary, description, startIso, durationMin, attendeeEmail }) {
  const start = new Date(startIso);
  const end = new Date(start.getTime() + durationMin * 60000);
  try {
    const r = await fetchFn('https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=none', {
      method: 'POST',
      headers: authJson(accessToken),
      body: JSON.stringify({
        summary, description,
        start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
        attendees: attendeeEmail ? [{ email: attendeeEmail }] : [],
        conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      }),
    });
    const body = await r.json().catch(() => ({}));
    const meetUrl = body.hangoutLink || body.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri;
    if (!r.ok || !meetUrl || !body.id) return { ok: false };
    return { ok: true, meetUrl, eventId: body.id };
  } catch {
    return { ok: false };
  }
}

/** Evento simple (sin crear Meet) en el calendario de otra persona, con el enlace de la junta ya existente. */
export async function createPlainEvent({ fetchFn = fetch, accessToken, summary, description, location, startIso, durationMin }) {
  const start = new Date(startIso);
  const end = new Date(start.getTime() + durationMin * 60000);
  try {
    const r = await fetchFn('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none', {
      method: 'POST',
      headers: authJson(accessToken),
      body: JSON.stringify({ summary, description, location, start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() } }),
    });
    return { ok: r.ok };
  } catch {
    return { ok: false };
  }
}

const encodedWord =(s) => `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
const noBreaks = (s) => String(s).replace(/[\r\n]+/g, ' ');

/** Mensaje HTML listo para la API de Gmail (base64url). Los encabezados salen sin saltos de línea: nada del exterior puede inyectar otro destinatario. */
export function gmailRaw({ to, subject, html, replyTo }) {
  const lines = [`To: ${noBreaks(to)}`, ...(replyTo ? [`Reply-To: ${noBreaks(replyTo)}`] : []), `Subject: ${encodedWord(noBreaks(subject))}`, 'MIME-Version: 1.0', 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', Buffer.from(html, 'utf8').toString('base64')];
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

/** Sólo enviar (gmail.send), desde la cuenta de quien conectó. */
export async function sendGmail({ fetchFn = fetch, accessToken, to, subject, html, replyTo }) {
  try {
    const r = await fetchFn('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: authJson(accessToken),
      body: JSON.stringify({ raw: gmailRaw({ to, subject, html, replyTo }) }),
    });
    if (!r.ok) {
      // Solo el código y el motivo que da Google (p. ej. «Mail service not enabled» si la cuenta no tiene Gmail): nunca el correo ni el token.
      const e = (await r.json().catch(() => null))?.error;
      console.error(`[gmail] envío rechazado: HTTP ${r.status} ${String(e?.status ?? '').slice(0, 40)} ${String(e?.message ?? '').replace(/\s+/g, ' ').slice(0, 160)}`.trim());
    }
    return r.ok;
  } catch (err) {
    console.error('[gmail] envío falló sin respuesta:', String(err?.message ?? err).slice(0, 120));
    return false;
  }
}

/** A dónde vuelve el navegador al terminar: la misma pantalla con ?google=ok o ?google=<motivo>. */
export function returnUrl(appUrl, returnTo, result) {
  const u = new URL(safeReturnTo(returnTo), appUrl);
  u.searchParams.set('google', result);
  return u.toString();
}
