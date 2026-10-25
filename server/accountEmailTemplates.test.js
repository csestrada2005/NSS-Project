import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountEmailFields, parseAccountTemplate, readAccountTemplates, writeAccountTemplate, sendAccountTest, accountKeyCreatedAt } from './accountEmail.js';

// E1b — editar textos, «Enviarme una prueba» y la fecha de la llave. Mundo falso de Auth (config) + Resend (/emails).
function world(cfg0 = {}, { onRead } = {}) {
  let cfg = { ...cfg0 };
  const sent = [];
  let reads = 0;
  const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    if (url.endsWith('/emails')) { sent.push(JSON.parse(init.body)); return j(200, { id: 'e1' }); }
    if (url.endsWith('/config/auth') && method === 'PATCH') { cfg = { ...cfg, ...JSON.parse(init.body) }; return j(200, {}); }
    if (url.endsWith('/config/auth')) { reads += 1; onRead?.(reads, (patch) => { cfg = { ...cfg, ...patch }; }); return j(200, cfg); }
    throw new Error(`url inesperada ${url}`);
  };
  return { fetchImpl, sent, get cfg() { return cfg; }, get reads() { return reads; } };
}
const base = { ref: 'abc', mgmtToken: 'mt' };
const ok = { kind: 'confirmation', subject: 'Hola {{sitio}}', html: '<p>{{correo}}</p><a href="{{enlace}}">Ir</a>', siteName: 'Pilates' };
const ACTIVE = {
  smtp_host: 'smtp.resend.com', smtp_admin_email: 'noreply@nebustudio.com', smtp_sender_name: 'Pilates',
  mailer_subjects_confirmation: 'Confirma {{ .Email }}', mailer_templates_confirmation_content: '<a href="{{ .ConfirmationURL }}">ok</a>',
};

test('plantilla: las variables propias pasan a las de Supabase y el nombre del sitio queda escrito', () => {
  const r = parseAccountTemplate(ok);
  assert.equal(r.fields.mailer_subjects_confirmation, 'Hola Pilates');
  assert.equal(r.fields.mailer_templates_confirmation_content, '<p>{{ .Email }}</p><a href="{{ .ConfirmationURL }}">Ir</a>');
});

test('plantilla: se rechaza lo peligroso o inservible (otras variables de Go, script, sin enlace, asunto con salto, tipo raro)', () => {
  const bad = (patch) => parseAccountTemplate({ ...ok, ...patch }).error;
  assert.equal(bad({ html: '<a href="{{enlace}}">{{ .Data }}</a>' }), 'unknown_variable');
  assert.equal(bad({ html: '<a href="{{enlace}}">{{ .Data.x }}</a>' }), 'unknown_variable');
  assert.equal(bad({ html: '<a href="{{ .ConfirmationURL }}">x</a>' }), 'missing_link'); // las de Go a mano no valen: se escriben las propias
  assert.equal(bad({ html: '<p>sin enlace</p>' }), 'missing_link');
  assert.equal(bad({ html: '<script>x</script>{{enlace}}' }), 'script');
  assert.equal(bad({ subject: 'a\nBcc: x' }), 'subject');
  assert.equal(bad({ subject: 'Mira {{enlace}}' }), 'unknown_variable');
  assert.equal(bad({ kind: 'magic' }), 'kind');
  assert.equal(bad({ html: 'x'.repeat(20001) }), 'html');
});

test('el nombre del sitio con llaves no puede abrir una variable de Go (E1a y E1b)', () => {
  const f = accountEmailFields({ siteName: '{{ .Data }} Brisa' });
  assert.ok(!/\{\{\s*\.Data/.test(f.mailer_templates_confirmation_content) && !/[{}]/.test(f.mailer_subjects_confirmation + f.smtp_sender_name));
  assert.ok(!/\{\{\s*\.Data/.test(JSON.stringify(parseAccountTemplate({ ...ok, siteName: '{{ .Data }}' }))));
});

test('en el asunto el nombre del sitio va tal cual; en el HTML, escapado', () => {
  const r = parseAccountTemplate({ ...ok, subject: 'Hola {{sitio}}', html: '<p>{{sitio}}</p>{{enlace}}', siteName: 'A & B' });
  assert.equal(r.fields.mailer_subjects_confirmation, 'Hola A & B');
  assert.match(r.fields.mailer_templates_confirmation_content, /A &amp; B/);
});

test('leer devuelve las variables propias; guardar escribe sólo los 2 campos de ese tipo y no toca el otro', async () => {
  const w = world({ mailer_subjects_recovery: 'R', mailer_templates_recovery_content: '<a href="{{ .ConfirmationURL }}">{{ .Email }}</a>' });
  const t = await readAccountTemplates({ ...base, fetchImpl: w.fetchImpl });
  assert.equal(t.recovery.html, '<a href="{{enlace}}">{{correo}}</a>');
  const r = await writeAccountTemplate({ ...base, ...ok, fetchImpl: w.fetchImpl });
  assert.deepEqual(r.unexpected, []);
  assert.equal(w.cfg.mailer_subjects_confirmation, 'Hola Pilates');
  assert.equal(w.cfg.mailer_subjects_recovery, 'R');
  await assert.rejects(writeAccountTemplate({ ...base, ...ok, html: '<p>x</p>', fetchImpl: w.fetchImpl }), /invalid_missing_link/);
});

test('guardar: un campo ajeno que cambia se avisa; si la lectura de vuelta no coincide, lanza', async () => {
  const side = world({}, { onRead: (n, set) => { if (n === 2) set({ site_url: 'x' }); } });
  assert.deepEqual((await writeAccountTemplate({ ...base, ...ok, fetchImpl: side.fetchImpl })).unexpected, ['site_url']);
  const stuck = world({});
  const inner = stuck.fetchImpl;
  await assert.rejects(writeAccountTemplate({ ...base, ...ok, fetchImpl: async (u, i) => (i?.method === 'PATCH' ? { ok: true, status: 200, json: async () => ({}) } : inner(u, i)) }), /not_applied/);
});

test('prueba: con Auth ya activo manda un correo con el asunto y la plantilla actuales (enlace de relleno)', async () => {
  const w = world(ACTIVE);
  const r = await sendAccountTest({ ...base, resendKey: 'rk', to: 'yo@x.com', siteName: 'Pilates', fetchImpl: w.fetchImpl, sleep: async () => {} });
  assert.deepEqual(r, { sent: true });
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].subject, '[Prueba] Confirma yo@x.com');
  assert.equal(w.sent[0].from, 'Pilates <noreply@nebustudio.com>');
  assert.match(w.sent[0].html, /href="#"/);
});

test('prueba: espera a que Auth coincida (y manda sólo entonces); si nunca coincide, NO manda nada', async () => {
  const waits = [];
  const late = world({ smtp_host: null }, { onRead: (n, set) => { if (n === 3) set(ACTIVE); } });
  const r = await sendAccountTest({ ...base, resendKey: 'rk', to: 'yo@x.com', siteName: 'P', fetchImpl: late.fetchImpl, sleep: async (ms) => { waits.push(ms); } });
  assert.deepEqual(r, { sent: true });
  assert.equal(waits.length, 2);
  assert.equal(late.sent.length, 1);

  const never = world({ smtp_host: null });
  const r2 = await sendAccountTest({ ...base, resendKey: 'rk', to: 'yo@x.com', siteName: 'P', fetchImpl: never.fetchImpl, attempts: 3, sleep: async () => {} });
  assert.deepEqual(r2, { sent: false, reason: 'not_active' });
  assert.equal(never.sent.length, 0);
});

test('prueba: con otro dominio de envío sólo vale si Auth ya manda desde ese dominio', async () => {
  const w = world(ACTIVE);
  const r = await sendAccountTest({ ...base, resendKey: 'rk', to: 'yo@x.com', siteName: 'P', domain: 'minegocio.mx', fetchImpl: w.fetchImpl, attempts: 2, sleep: async () => {} });
  assert.equal(r.sent, false);
});

test('fecha de la llave: sale de Resend por nombre; si falla, null', async () => {
  const f = async () => ({ ok: true, status: 200, json: async () => ({ data: [{ name: 'wyrd-zzz', created_at: 'otra' }, { name: 'wyrd-abc', created_at: '2026-10-25' }] }) });
  assert.equal(await accountKeyCreatedAt({ ref: 'abc', resendKey: 'rk', fetchImpl: f }), '2026-10-25');
  assert.equal(await accountKeyCreatedAt({ ref: 'abc', resendKey: 'rk', fetchImpl: async () => { throw new Error('red'); } }), null);
});

test('custom_oauth_max_providers (3 → 32767 al poner SMTP propio) ya no se avisa como cambio ajeno', async () => {
  const w = world({ custom_oauth_max_providers: 3 }, { onRead: (n, set) => { if (n === 2) set({ custom_oauth_max_providers: 32767 }); } });
  assert.deepEqual((await writeAccountTemplate({ ...base, ...ok, fetchImpl: w.fetchImpl })).unexpected, []);
});

test('crear cuenta: tras pedirla el formulario se cambia por el aviso «Revisa tu correo»', async () => {
  const { MODULES } = await import('../src/services/modules/catalog.js');
  const form = MODULES.find((m) => m.id === 'accounts').files.find((f) => f.path.endsWith('LoginForm.tsx')).content;
  assert.match(form, /if \(failed\) setMessage\(failed\); else setSent\(true\)/);
  assert.match(form, /if \(sent\) \{[\s\S]*Revisa tu correo[\s\S]*\n  \}\n\n  return \(/);
});
