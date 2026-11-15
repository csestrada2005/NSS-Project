// Brief G (2026-11-15): el editor de un sitio importado conoce los servicios de Google del dueño (formularios, agenda, archivos, avisos).
// Los servicios YA existen (server.js: /api/public/form y /api/public/site/:id/{availability,booking,upload}); aquí solo se le enseñan al modelo.
// Los contratos salen de las constantes REALES (FORM_LIMITS, SITE_LIMITS, SITE_RULES, DURATIONS, UPLOAD_TYPES, TRAP_FIELD): si cambian, el texto cambia.
// Nada de llaves ni tokens: el estado trae solo si Google está conectado y a qué correo llegan los mensajes.
import { FORM_LIMITS, TRAP_FIELD } from './formInbox.js';
import { DURATIONS, SITE_LIMITS, SITE_RULES, UPLOAD_TYPES } from './googleSite.js';

export const SERVICES_MSG = {
  noGoogle: 'Conecta tu Google en Ajustes → Conectores y vuelve a pedírmelo.',
  noDest: 'Configura a qué correo llegan los mensajes en Ajustes → Correo.',
  notAvailable: 'Eso todavía no está disponible para sitios.',
  realMail: 'Ojo: probarlo aquí manda correos de verdad.',
};

/** Cuerpos de ejemplo de cada servicio: los usa la prueba que los pasa por los validadores reales (si cambian los campos, falla). */
export const SERVICE_EXAMPLES = {
  form: () => ({ fields: { Nombre: 'Prueba Wyrd', Correo: 'prueba@example.com', Mensaje: 'Hola' }, [TRAP_FIELD]: '' }),
  availability: (now = Date.now()) => ({ fromIso: new Date(now + 86400000).toISOString(), toIso: new Date(now + 2 * 86400000).toISOString() }),
  booking: (now = Date.now()) => ({ name: 'Prueba Wyrd', email: 'prueba@example.com', topic: 'Llamada', startIso: new Date(now + 2 * 86400000).toISOString(), durationMin: DURATIONS[1], website: '' }),
  upload: () => ({ mimeType: Object.keys(UPLOAD_TYPES)[0], data: Buffer.from('hola').toString('base64'), website: '' }),
};

/** ¿El código del sitio ya llama alguno de los servicios? (para avisar la primera vez que se agrega uno). */
export const USES_SERVICES = /\/api\/public\/(form\/|site\/[^/\s'"`]+\/(booking|availability|upload))/;

/**
 * Cuándo se niega cada pedido: el servidor lo arma con el estado REAL. → [[mensaje fijo, situación]]
 * Formularios y avisos: bastan con un destino (salen por correo de Wyrd) o con Google conectado (salen de su Gmail, al correo de esa cuenta).
 * Agenda y archivos: exigen Google.
 */
export function servicesCannot({ googleOn = false, hasDest = false } = {}) {
  const items = [];
  if (!googleOn) items.push([SERVICES_MSG.noGoogle, 'a booking / scheduling page, availability, a file-upload field, or anything that writes to the owner\'s Google Calendar, Sheets or Drive']);
  if (!googleOn && !hasDest) items.push([SERVICES_MSG.noDest, 'a contact form, or an e-mail notice when something arrives in the database']);
  items.push([SERVICES_MSG.notAvailable, 'reading the owner\'s Gmail, e-mails with free text to customers, charging payments, automatic WhatsApp messages, or scheduled reminders']);
  return items;
}

const n = (x) => Number(x).toLocaleString('en-US').replace(/,/g, '');

/**
 * Bloque de sistema «Servicios del sitio». `state`: { googleOn, googleEmail, dest, sheets: { forms, bookings }, folder } (nada secreto).
 * `firstTime`: el sitio todavía no llama ningún servicio (el resumen debe avisar que probar manda correos de verdad).
 */
export function servicesSystemText({ base, projectId, state = {}, firstTime = false }) {
  const root = String(base).replace(/\/+$/, '');
  const { googleOn = false, googleEmail = null, dest = null, sheets = {}, folder = false } = state;
  const formOk = googleOn || Boolean(dest);
  const where = dest ? `the destination e-mail ${dest}` : googleOn ? `the connected Google account's own e-mail${googleEmail ? ` (${googleEmail})` : ''}` : 'nowhere (no destination yet)';
  const status = `STATE (real, read now): Google is ${googleOn ? 'CONNECTED' : 'NOT connected'}. Form destination: ${dest ? `set (${dest})` : 'not set'}${googleOn && !dest ? ", so messages go to the connected account's own e-mail" : ''}. Calendar: ${googleOn ? 'the owner\'s main Google Calendar (events get a Meet link)' : 'not available'}. Sheet of form answers: ${googleOn ? (sheets.forms ? 'ready' : 'created on the first answer') : 'not available'}. Sheet of bookings: ${googleOn ? (sheets.bookings ? 'ready' : 'created on the first booking') : 'not available'}. Drive folder for uploads: ${googleOn ? (folder ? 'ready' : 'created on the first upload') : 'not available'}.`;
  const lines = [
    `SITE SERVICES. Wyrd runs four public services with the OWNER's Google; the site only calls them. Absolute addresses for THIS project:`,
    status,
  ];
  if (formOk) {
    lines.push(`1) CONTACT FORM / NOTICE → POST ${root}/api/public/form/${projectId}
   Body: { "fields": { "<visible label>": <text or number>, … }, "${TRAP_FIELD}": "" }. Between 1 and ${FORM_LIMITS.maxFields} fields; label up to ${FORM_LIMITS.maxKey} characters, value up to ${n(FORM_LIMITS.maxValue)}; empty values are dropped and at least one must have text. A field whose label contains "email", "correo" or "mail" with a valid address becomes the reply-to.
   Success: 200 { "ok": true }. Messages go to ${where}.
   Errors: { "error": "<text>" } with 400 (invalid data), 429 (too many: at most ${FORM_LIMITS.perSiteHour} per hour for the site and ${FORM_LIMITS.perIpHour} per hour per visitor), 404/502/503 (could not send or not set up).`);
  }
  if (googleOn) {
    lines.push(`2) AVAILABILITY → POST ${root}/api/public/site/${projectId}/availability
   Body: { "fromIso": "<ISO date-time>", "toIso": "<ISO date-time>" }. The window is at most ${SITE_RULES.availMaxHours} hours, ends in the future and starts at most ${SITE_RULES.availMaxDays} days from now.
   Success: 200 { "busy": [ { "start": "<ISO>", "end": "<ISO>" } ] } (only busy blocks; no titles). Errors: 400, 429 (at most ${SITE_LIMITS.availIpHour} per hour per visitor), 502, 503 { "code": "NOT_CONFIGURED" }.
3) BOOKING with Google Meet → POST ${root}/api/public/site/${projectId}/booking
   Body: { "name": "<up to ${SITE_RULES.nameMax}>", "email": "<visitor's e-mail>", "topic": "<optional, up to ${SITE_RULES.topicMax}>", "startIso": "<ISO date-time>", "durationMin": ${DURATIONS.join(' | ')} (default 30), "${TRAP_FIELD}": "" }. The start must be at least ${SITE_RULES.bookingMinLeadMin} minutes from now and at most ${SITE_RULES.bookingMaxDays} days away.
   Success: 200 { "ok": true, "meetUrl": "<link>", "mailSent": <true|false> } (the visitor also gets a confirmation e-mail; the booking is saved in the owner's calendar and sheet).
   Errors: 400 (invalid data), 409 { "code": "SLOT_BUSY" } (that time was just taken: read availability again), 429 (at most ${SITE_LIMITS.bookingIpHour} bookings per hour per visitor and ${SITE_LIMITS.mailPerRecipientHour} per e-mail), 502, 503 { "code": "NOT_CONFIGURED" }.
4) FILE UPLOAD → POST ${root}/api/public/site/${projectId}/upload
   Body: { "mimeType": ${Object.keys(UPLOAD_TYPES).map((m) => `"${m}"`).join(' | ')}, "data": "<the file in base64, WITHOUT the data: prefix>", "${TRAP_FIELD}": "" }. At most ${n(SITE_LIMITS.maxUploadBytes)} bytes (${SITE_LIMITS.maxUploadBytes / 1024 / 1024} MB) per file. The file goes to the owner's Drive; the visitor cannot choose a name or folder.
   Success: 200 { "ok": true }. Errors: 400 ("file type not allowed" | "file too large" | "invalid file"), 429 (at most ${SITE_LIMITS.uploadIpHour} per hour per visitor), 502, 503 { "code": "NOT_CONFIGURED" }.`);
  }
  if (!formOk) lines.push('The contact form needs a destination e-mail or a connected Google, and the booking and upload services need a connected Google: for those requests use cannot with the exact message listed in "When to use cannot". Do not write site code that calls them.');
  else if (!googleOn) lines.push('Availability, booking and file upload are NOT available now (Google is not connected): for those requests use cannot.');
  lines.push(`Rules for the site code:
- ALWAYS fetch the address above with method POST and header Content-Type: application/json. Never call Google directly and never put keys, tokens or e-mail destinations in the site: the destination is chosen by the server.
- Every body includes "${TRAP_FIELD}": "" — a hidden trap field (kept out of sight with CSS off-screen, tabindex -1, autocomplete off, aria-hidden) that the visitor never sees and stays empty.
- Show three states: sending, sent and error. On error show the server's message in a friendly way in the site's language; on 429 say there were too many attempts and to try later, and do NOT retry by yourself.
- Booking page: first call availability for the day the visitor looks at (one window of at most ${SITE_RULES.availMaxHours} hours) and offer ONLY free slots; use only the allowed durations (${DURATIONS.join(', ')} min) and the date range of the contract; show the confirmation with the date in the visitor's own time zone (Intl.DateTimeFormat) and the Meet link.
- File upload: check the type and the size in the browser with the limits above BEFORE sending, and read the file with FileReader as base64 (strip the "data:…;base64," prefix).
- NOTICE TO THE OWNER: when the site saves something in an inbox table (an order, a message, a lead) and the user wants to know about it by e-mail, in addition to saving in the database send a summary to the form address above (one field per useful value, with label and value; never passwords or tokens). If the notice fails, what was saved in the database is NOT lost and the visitor still sees success: ignore the failure silently.
- When one of these services is connected, the finish summary says which one and where it arrives (for example "los mensajes llegan a ${dest ?? 'tu correo'}", "las citas se crean en tu calendario") and, when it only works with Google connected, says so.${firstTime ? `\n- This is the FIRST time the site uses these services: end the finish summary with exactly: "${SERVICES_MSG.realMail}"` : ''}
- A call made from the preview is REAL (it sends a real e-mail or creates a real event).`);
  return lines.join('\n');
}
