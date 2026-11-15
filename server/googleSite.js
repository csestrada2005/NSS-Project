// Conectores, bloque 4: lo que un sitio publicado hace con el Google de SU dueño (el cliente), siempre por Wyrd.
// El sitio nunca ve llaves ni permisos; el destino sale de la base, nunca del visitante. Gmail: sólo mensajes fijos de Wyrd.
import { cleanName } from './formInbox.js';

const authJson = (t) => ({ Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const SITE_LIMITS = { bookingSiteHour: 20, bookingIpHour: 4, mailPerRecipientHour: 2, uploadSiteHour: 20, uploadIpHour: 3, availSiteHour: 300, availIpHour: 60, maxUploadBytes: 3 * 1024 * 1024 };
export const UPLOAD_TYPES = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'text/plain': 'txt' };
// Reglas de la agenda: las lee el validador y también el prompt del editor (server/staticServices.js), para que no se separen.
export const DURATIONS = [15, 30, 45, 60];
export const SITE_RULES = { bookingMinLeadMin: 30, bookingMaxDays: 180, availMaxHours: 48, availMaxDays: 180, nameMax: 120, topicMax: 200 };
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const oneLine = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();

/** @returns {{ ok: true, trap: boolean, name: string, email: string, topic: string, startIso: string, durationMin: number } | { ok: false, error: string }} */
export function parseBooking(body, now = Date.now()) {
  if (typeof body?.website === 'string' && body.website.trim()) return { ok: true, trap: true };
  const name = oneLine(body?.name).slice(0, SITE_RULES.nameMax);
  const email = oneLine(body?.email);
  const topic = oneLine(body?.topic).slice(0, SITE_RULES.topicMax);
  const start = new Date(body?.startIso);
  const durationMin = Number(body?.durationMin ?? 30);
  if (!name) return { ok: false, error: 'name is required' };
  if (email.length > 254 || !EMAIL.test(email)) return { ok: false, error: 'invalid email' };
  if (Number.isNaN(start.getTime())) return { ok: false, error: 'invalid date' };
  if (start.getTime() < now + SITE_RULES.bookingMinLeadMin * 60000 || start.getTime() > now + SITE_RULES.bookingMaxDays * 86400000) return { ok: false, error: 'date out of range' };
  if (!DURATIONS.includes(durationMin)) return { ok: false, error: 'invalid length' };
  return { ok: true, trap: false, name, email, topic, startIso: start.toISOString(), durationMin };
}

/** Mensajes fijos: el sitio sólo aporta datos, nunca texto libre del mensaje. Todo lo del visitante va escapado. */
export function visitorBookingMail({ siteName, ownerName, name, startIso, durationMin, meetUrl }) {
  const site = cleanName(siteName);
  const when = new Date(startIso).toUTCString().replace(' GMT', ' UTC');
  return {
    subject: `Tu llamada con ${site} está agendada`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111"><p>Hola ${esc(name)},</p><p>Tu llamada con <b>${esc(ownerName || site)}</b> quedó agendada para <b>${esc(when)}</b> (${durationMin} min).</p><p><a href="${esc(meetUrl)}">Entrar a Google Meet</a></p></div>`,
  };
}

/**
 * Ratos ocupados del calendario principal en [fromIso, toIso]. Lee con el mismo permiso calendar.events (no hay permiso nuevo).
 * Ignora eventos cancelados y los marcados «disponible». null = no se pudo leer (quien llama NO debe agendar a ciegas).
 * @returns {Promise<{ start: string, end: string }[] | null>}
 */
export async function busyBlocks({ fetchFn = fetch, accessToken, fromIso, toIso }) {
  try {
    const q = new URLSearchParams({ timeMin: new Date(fromIso).toISOString(), timeMax: new Date(toIso).toISOString(), singleEvents: 'true', maxResults: '250', fields: 'items(status,transparency,start,end)' });
    const r = await fetchFn(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!r.ok) return null;
    const body = await r.json().catch(() => null);
    if (!Array.isArray(body?.items)) return null;
    return body.items
      .filter((e) => e.status !== 'cancelled' && e.transparency !== 'transparent')
      .map((e) => ({ start: e.start?.dateTime ?? e.start?.date, end: e.end?.dateTime ?? e.end?.date }))
      .filter((b) => b.start && b.end && !Number.isNaN(Date.parse(b.start)) && !Number.isNaN(Date.parse(b.end)));
  } catch { return null; }
}

/** ¿El rato pedido choca con algún bloque ocupado? */
export function slotConflicts(blocks, startIso, durationMin) {
  const s = Date.parse(startIso);
  const e = s + durationMin * 60000;
  return blocks.some((b) => Date.parse(b.start) < e && Date.parse(b.end) > s);
}

/** @returns {{ ok: true, fromIso: string, toIso: string } | { ok: false, error: string }} Ventana de consulta: hasta 2 días, desde hoy hasta 180 días. */
export function parseAvailability(body, now = Date.now()) {
  const from = Date.parse(body?.fromIso);
  const to = Date.parse(body?.toIso);
  if (Number.isNaN(from) || Number.isNaN(to) || to <= from) return { ok: false, error: 'invalid range' };
  if (to - from > SITE_RULES.availMaxHours * 3600_000 || to < now || from > now + SITE_RULES.availMaxDays * 86400000) return { ok: false, error: 'range out of bounds' };
  return { ok: true, fromIso: new Date(from).toISOString(), toIso: new Date(to).toISOString() };
}

export const bookingRow = ({ name, email, topic, startIso, durationMin, meetUrl }) => [new Date().toISOString(), name, email, topic, startIso, durationMin, meetUrl ?? ''];
export const BOOKING_HEADERS = ['Recibido', 'Nombre', 'Correo', 'Tema', 'Inicio', 'Duración (min)', 'Meet'];

/** Fila de formulario: columnas = etiquetas en el orden de llegada (la primera vez fija el encabezado). */
export const formRow = (fields) => [new Date().toISOString(), ...fields.map((f) => `${f.label}: ${f.value}`)];
export const FORM_HEADERS = ['Recibido', 'Mensaje'];

// Una celda que empieza con = + - @ se leería como fórmula en Hojas: se neutraliza.
const cell = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v);

/** Crea (una vez) la hoja del proyecto en el Drive del dueño. @returns {Promise<string|null>} id */
export async function createSheet({ fetchFn = fetch, accessToken, title, headers }) {
  try {
    const r = await fetchFn('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST', headers: authJson(accessToken),
      body: JSON.stringify({ properties: { title }, sheets: [{ data: [{ startRow: 0, startColumn: 0, rowData: [{ values: headers.map((h) => ({ userEnteredValue: { stringValue: h } })) }] }] }] }),
    });
    const body = await r.json().catch(() => ({}));
    return r.ok && body.spreadsheetId ? body.spreadsheetId : null;
  } catch { return null; }
}

export async function appendRow({ fetchFn = fetch, accessToken, spreadsheetId, row }) {
  try {
    const r = await fetchFn(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST', headers: authJson(accessToken), body: JSON.stringify({ values: [row.map(cell)] }),
    });
    return r.ok;
  } catch { return false; }
}

export async function createFolder({ fetchFn = fetch, accessToken, name }) {
  try {
    const r = await fetchFn('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST', headers: authJson(accessToken), body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }),
    });
    const body = await r.json().catch(() => ({}));
    return r.ok && body.id ? body.id : null;
  } catch { return null; }
}

/** @returns {{ ok: true, bytes: Buffer, mime: string, ext: string } | { ok: false, error: string }} */
export function parseUpload(body) {
  const mime = String(body?.mimeType ?? '');
  const ext = UPLOAD_TYPES[mime];
  if (!ext) return { ok: false, error: 'file type not allowed' };
  const b64 = typeof body?.data === 'string' ? body.data : '';
  if (!b64 || b64.length > Math.ceil(SITE_LIMITS.maxUploadBytes * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return { ok: false, error: 'invalid file' };
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length === 0 || bytes.length > SITE_LIMITS.maxUploadBytes) return { ok: false, error: 'file too large' };
  return { ok: true, bytes, mime, ext };
}

/** Archivo en la carpeta del proyecto; el nombre lo pone Wyrd (nunca el del visitante). */
export async function uploadFile({ fetchFn = fetch, accessToken, folderId, name, mime, bytes }) {
  const boundary = `wyrd${Date.now().toString(36)}`;
  const head = Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folderId] })}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--`);
  try {
    const r = await fetchFn('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, body: Buffer.concat([head, bytes, tail]),
    });
    return r.ok;
  } catch { return false; }
}
