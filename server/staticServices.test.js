import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SERVICES_MSG, SERVICE_EXAMPLES, USES_SERVICES, servicesCannot, servicesSystemText } from './staticServices.js';
import { FORM_LIMITS, TRAP_FIELD, parseSubmission } from './formInbox.js';
import { DURATIONS, SITE_LIMITS, SITE_RULES, UPLOAD_TYPES, parseAvailability, parseBooking, parseUpload } from './googleSite.js';
import { systemPrompt } from './staticEdit.js';
import { TEST_SYSTEM } from './staticTest.js';

// Brief G: el editor aprende los servicios de Google del dueño. Los contratos del prompt salen de las constantes REALES y se prueban
// contra los validadores REALES: si alguien cambia un campo o un tope sin tocar el prompt, estas pruebas fallan.
const ON = { googleOn: true, googleEmail: 'dueno@gmail.com', dest: null, sheets: { forms: false, bookings: false }, folder: false };
const text = (state = ON, extra = {}) => servicesSystemText({ base: 'https://wyrd.test/', projectId: 'p1', state, ...extra });

test('los cuerpos de ejemplo del contrato pasan por los validadores reales (y los validadores siguen rechazando lo que el contrato prohíbe)', () => {
  const form = parseSubmission(SERVICE_EXAMPLES.form());
  assert.deepEqual([form.ok, form.trap], [true, false]);
  assert.equal(parseSubmission({ ...SERVICE_EXAMPLES.form(), [TRAP_FIELD]: 'bot' }).trap, true);
  const tooMany = Object.fromEntries(Array.from({ length: FORM_LIMITS.maxFields + 1 }, (_, i) => [`c${i}`, 'x']));
  assert.equal(parseSubmission({ fields: tooMany }).ok, false);
  assert.equal(parseSubmission({ fields: { a: 'x'.repeat(FORM_LIMITS.maxValue + 1) } }).ok, false);

  assert.equal(parseAvailability(SERVICE_EXAMPLES.availability()).ok, true);
  const day = 86400000;
  assert.equal(parseAvailability({ fromIso: new Date(Date.now() + day).toISOString(), toIso: new Date(Date.now() + day + (SITE_RULES.availMaxHours + 1) * 3600000).toISOString() }).ok, false);

  const b = parseBooking(SERVICE_EXAMPLES.booking());
  assert.deepEqual([b.ok, b.trap], [true, false]);
  for (const d of DURATIONS) assert.equal(parseBooking({ ...SERVICE_EXAMPLES.booking(), durationMin: d }).ok, true, `${d} min`);
  assert.equal(parseBooking({ ...SERVICE_EXAMPLES.booking(), durationMin: 7 }).ok, false);
  assert.equal(parseBooking({ ...SERVICE_EXAMPLES.booking(), startIso: new Date(Date.now() + 5 * 60000).toISOString() }).ok, false);          // antes del mínimo
  assert.equal(parseBooking({ ...SERVICE_EXAMPLES.booking(), startIso: new Date(Date.now() + (SITE_RULES.bookingMaxDays + 1) * day).toISOString() }).ok, false);

  const u = parseUpload(SERVICE_EXAMPLES.upload());
  assert.equal(u.ok, true);
  assert.equal(parseUpload({ ...SERVICE_EXAMPLES.upload(), mimeType: 'application/x-msdownload' }).ok, false);
  assert.equal(parseUpload({ mimeType: 'text/plain', data: Buffer.alloc(SITE_LIMITS.maxUploadBytes + 1).toString('base64') }).ok, false);
});

test('el prompt nombra cada campo de los ejemplos y cada tope real (si cambian, el texto cambia solo y esta prueba lo ve)', () => {
  const t = text();
  for (const kind of ['form', 'availability', 'booking', 'upload']) for (const key of Object.keys(SERVICE_EXAMPLES[kind]())) assert.ok(t.includes(`"${key}"`), `${kind}.${key}`);
  for (const key of Object.keys(SERVICE_EXAMPLES.form().fields)) void key;                                       // las etiquetas del ejemplo son libres
  for (const v of [FORM_LIMITS.maxFields, FORM_LIMITS.maxKey, FORM_LIMITS.perSiteHour, FORM_LIMITS.perIpHour, SITE_LIMITS.availIpHour, SITE_LIMITS.bookingIpHour, SITE_LIMITS.mailPerRecipientHour, SITE_LIMITS.uploadIpHour, SITE_LIMITS.maxUploadBytes, SITE_RULES.availMaxHours, SITE_RULES.availMaxDays, SITE_RULES.bookingMinLeadMin, SITE_RULES.bookingMaxDays, SITE_RULES.nameMax, SITE_RULES.topicMax]) assert.ok(t.includes(String(v)), String(v));
  for (const d of DURATIONS) assert.ok(t.includes(String(d)), `duración ${d}`);
  for (const m of Object.keys(UPLOAD_TYPES)) assert.ok(t.includes(`"${m}"`), m);
  assert.ok(t.includes(TRAP_FIELD));
  // direcciones absolutas con el id del proyecto
  for (const path of ['/api/public/form/p1', '/api/public/site/p1/availability', '/api/public/site/p1/booking', '/api/public/site/p1/upload']) assert.ok(t.includes(`POST https://wyrd.test${path}`), path);
  assert.doesNotMatch(t, /\/\/api/);                                                                           // sin doble barra al unir
});

test('las respuestas y errores del prompt existen de verdad en las rutas de server.js', () => {
  const src = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('./routes/publico.js', import.meta.url), 'utf8'); // B5: las rutas públicas viven en routes/publico.js
  for (const frag of ["'Too many submissions. Try again later.'", "'Too many requests. Try again later.'", "'Too many uploads. Try again later.'", "code: 'SLOT_BUSY'", "code: 'NOT_CONFIGURED'", 'meetUrl: event.meetUrl, mailSent', '/api/public/form/:projectId', '/api/public/site/:projectId/booking', '/api/public/site/:projectId/upload', '/api/public/site/:projectId/availability', 'res.json({ busy })']) assert.ok(src.includes(frag), frag);
  const sheet = fs.readFileSync(new URL('./googleSite.js', import.meta.url), 'utf8');
  for (const frag of ['file type not allowed', 'file too large', 'invalid file']) assert.ok(sheet.includes(frag), frag);
  const t = text();
  for (const frag of ['file type not allowed', 'file too large', 'invalid file', 'SLOT_BUSY', 'NOT_CONFIGURED', 'mailSent', 'meetUrl', '"busy"']) assert.ok(t.includes(frag), frag);
  // el servidor sigue sin aceptar destino, calendario ni carpeta del visitante: el contrato no los ofrece
  assert.doesNotMatch(t, /"to"|"calendarId"|"folderId"|"destination"/);
});

test('el estado refleja la realidad: sin Google solo el formulario con destino; sin nada, ningún contrato; con Google, los cuatro', () => {
  const none = text({ googleOn: false, dest: null });
  assert.match(none, /Google is NOT connected/);
  assert.doesNotMatch(none, /POST https/);
  assert.match(none, /use cannot/);

  const destOnly = text({ googleOn: false, dest: 'yo@negocio.test' });
  assert.match(destOnly, /POST https:\/\/wyrd\.test\/api\/public\/form\/p1/);
  assert.doesNotMatch(destOnly, /\/booking|\/upload|\/availability/);
  assert.match(destOnly, /Form destination: set \(yo@negocio\.test\)/);
  assert.match(destOnly, /NOT available now/);

  const all = text({ ...ON, dest: 'yo@negocio.test', sheets: { forms: true, bookings: true }, folder: true });
  for (const p of ['/form/p1', '/availability', '/booking', '/upload']) assert.ok(all.includes(p), p);
  assert.match(all, /Sheet of form answers: ready/);
  assert.match(all, /Drive folder for uploads: ready/);
  assert.match(text(ON), /created on the first answer/);
  assert.match(text(ON), /own e-mail \(dueno@gmail\.com\)/);                                                    // sin destino: llega a la cuenta conectada
});

test('el bloque nunca lleva llaves, tokens ni nada fuera del estado permitido', () => {
  const state = { ...ON, accessToken: 'ya29.SECRETO', refresh_token_enc: 'enc:XYZ', serviceKey: 'sb_service', clientSecret: 'GOCSPX-x', password: 'hunter2' };
  const t = text(state);
  for (const s of ['ya29', 'SECRETO', 'enc:XYZ', 'sb_service', 'GOCSPX', 'hunter2']) assert.ok(!t.includes(s), s);
  assert.doesNotMatch(t, /eyJ|service_role|api[_-]?key/i);
});

test('reglas del código del sitio: trampa, estados, 429 sin reintento, agenda con huecos libres, archivo validado, aviso al dueño que no pierde lo guardado', () => {
  const t = text();
  assert.match(t, /Never call Google directly/);
  assert.match(t, new RegExp(`"${TRAP_FIELD}": ""`));
  assert.match(t, /sending, sent and error/);
  assert.match(t, /on 429 say there were too many attempts[\s\S]*do NOT retry by yourself/);
  assert.match(t, /offer ONLY free slots/);
  assert.match(t, /visitor's own time zone/);
  assert.match(t, /BEFORE sending/);
  assert.match(t, /NOTICE TO THE OWNER[\s\S]*inbox table[\s\S]*NOT lost[\s\S]*visitor still sees success/);
  assert.match(t, /los mensajes llegan a tu correo/);
  assert.match(text({ ...ON, dest: 'a@b.test' }), /los mensajes llegan a a@b\.test/);
  assert.match(t, /A call made from the preview is REAL/);
});

test('«Ojo: probarlo aquí manda correos de verdad.» solo la primera vez que el sitio usa un servicio', () => {
  assert.match(text(ON, { firstTime: true }), /exactly: "Ojo: probarlo aquí manda correos de verdad\."/);
  assert.doesNotMatch(text(ON, { firstTime: false }), /exactly: "Ojo/);
  assert.equal(SERVICES_MSG.realMail, 'Ojo: probarlo aquí manda correos de verdad.');
  assert.ok(USES_SERVICES.test("fetch('https://x.test/api/public/form/abc')"));
  assert.ok(USES_SERVICES.test('fetch(`${B}/api/public/site/abc/booking`)'));
  assert.ok(USES_SERVICES.test('/api/public/site/abc/upload'));
  assert.ok(!USES_SERVICES.test('/api/public/site/abc/ai'));                                                    // la IA del sitio no cuenta
});

test('cannot: cada frase exacta con su condición', () => {
  const msgs = (s) => servicesCannot(s).map(([m]) => m);
  assert.deepEqual(msgs({ googleOn: false, hasDest: false }), [SERVICES_MSG.noGoogle, SERVICES_MSG.noDest, SERVICES_MSG.notAvailable]);
  assert.deepEqual(msgs({ googleOn: false, hasDest: true }), [SERVICES_MSG.noGoogle, SERVICES_MSG.notAvailable]);     // el formulario sí sale por el correo de Wyrd
  assert.deepEqual(msgs({ googleOn: true, hasDest: false }), [SERVICES_MSG.notAvailable]);                             // sale al Gmail de la cuenta conectada
  assert.deepEqual(msgs({ googleOn: true, hasDest: true }), [SERVICES_MSG.notAvailable]);
  assert.equal(SERVICES_MSG.noGoogle, 'Conecta tu Google en Ajustes → Conectores y vuelve a pedírmelo.');
  assert.equal(SERVICES_MSG.noDest, 'Configura a qué correo llegan los mensajes en Ajustes → Correo.');
  assert.equal(SERVICES_MSG.notAvailable, 'Eso todavía no está disponible para sitios.');
  const p = systemPrompt(false, { dbOn: true, dbReady: true, services: { googleOn: false, hasDest: false } });
  for (const m of [SERVICES_MSG.noGoogle, SERVICES_MSG.noDest, SERVICES_MSG.notAvailable]) assert.equal(p.split(m).length - 1, 1, m);
  const on = systemPrompt(false, { dbOn: true, dbReady: true, services: { googleOn: true, hasDest: false } });
  assert.ok(!on.includes(SERVICES_MSG.noGoogle) && !on.includes(SERVICES_MSG.noDest));
  assert.match(on, /reading the owner's Gmail, e-mails with free text to customers, charging payments, automatic WhatsApp messages, or scheduled reminders/);
  assert.doesNotMatch(on, /Google forms\/sheets/);                                                              // los cannot viejos ya no están
});

test('el modelo de pruebas: máximo un envío real, una sola cita y un solo archivo, y lo dice en las notas', () => {
  assert.match(TEST_SYSTEM, /send it at most once/);
  assert.match(TEST_SYSTEM, /never book more than ONE appointment/);
  assert.match(TEST_SYSTEM, /se creó una cita real de prueba/);
  assert.match(TEST_SYSTEM, /se envió un mensaje de prueba real/);
});
