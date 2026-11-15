import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultDesign, normalizeDesign, renderDesign, parseDesign, previewHtml } from '../src/utils/accountEmailDesign.js';
import { setupAccountEmail, readAccountTemplates, writeAccountTemplate } from './accountEmail.js';

const LOGO = 'https://wyrd.example.com';

test('diseño por defecto: estilo Nebu (banda oscura, botón rojo, pie) y el logo de Wyrd cuando hay dirección pública', () => {
  const d = defaultDesign('confirmation', 'Pilates', `${LOGO}/`);
  assert.equal(d.logo, `${LOGO}/logo.png`);
  assert.deepEqual([d.band, d.accent, d.footer], ['#0d0d0d', '#e0404f', 'Enviado con Nebu Studio']);
  const h = renderDesign(d);
  assert.match(h, /bgcolor="#0d0d0d"/);
  assert.match(h, /<img src="https:\/\/wyrd\.example\.com\/logo\.png"/);
  assert.match(h, /href="\{\{ \.ConfirmationURL \}\}"/);
  assert.match(h, /Enviado con Nebu Studio/);
  // sin dirección pública (o sin https) no hay imagen: sale el nombre en texto
  for (const base of ['', 'http://localhost:3000']) assert.match(renderDesign(defaultDesign('recovery', 'P', base)), />Nebu Studio</);
});

test('la configuración viaja en la plantilla y se reconoce al leerla; si el HTML se edita a mano, pasa a avanzado', () => {
  const d = defaultDesign('recovery', 'Pilates ñ', LOGO);
  const h = renderDesign(d);
  const back = parseDesign(h);
  assert.equal(back.title, 'Pilates ñ');
  assert.equal(renderDesign(back), h);
  assert.equal(parseDesign(h.replace('Recibimos', 'Hola')), null);
  assert.equal(parseDesign('<p>otro html {{ .ConfirmationURL }}</p>'), null);
  assert.equal(parseDesign('<!--wyrd-design:%%%-->x'), null);
});

test('el comentario de configuración no puede abrir una variable de Go ni cerrarse antes de tiempo', () => {
  const d = normalizeDesign({ ...defaultDesign('confirmation', 'P', LOGO), message: 'Hola {{correo}} --> {{ .Data }}' });
  assert.equal(d.error, 'unknown_variable');
  const ok = normalizeDesign({ ...defaultDesign('confirmation', 'P', LOGO), message: 'Hola {{correo}} -- fin --> x' });
  const first = renderDesign(ok.design).split('\n')[0];
  assert.ok(!first.includes('{{') && first.indexOf('-->') === first.length - 3, first);
  assert.match(renderDesign(ok.design), /Hola \{\{ \.Email \}\}/);
});

test('validación: textos vacíos o largos, colores, logo no https, variables ajenas y HTML en los textos', () => {
  const base = defaultDesign('confirmation', 'P', LOGO);
  const err = (patch) => normalizeDesign({ ...base, ...patch }).error;
  assert.equal(err({ title: '' }), 'title');
  assert.equal(err({ message: 'x'.repeat(401) }), 'message');
  assert.equal(err({ button: 'a\nb' }), 'button');
  assert.equal(err({ band: 'rojo' }), 'color');
  assert.equal(err({ accent: '#fff' }), 'color');
  assert.equal(err({ logo: 'http://x.com/a.png' }), 'logo');
  assert.equal(err({ logo: 'https://x.com/a.png" onerror="x' }), 'logo');
  assert.equal(err({ title: '{{ .ConfirmationURL }}' }), 'unknown_variable');
  assert.equal(err({ note: '' }), undefined, 'el aviso y el pie son opcionales');
  const xss = renderDesign(normalizeDesign({ ...base, title: '<script>alert(1)</script>', button: '"><b>' }).design);
  assert.ok(!/<script>|"><b>/.test(xss));
  assert.match(xss, /&lt;script&gt;/);
});

test('el texto del botón se lee sobre cualquier color (claro u oscuro)', () => {
  const base = defaultDesign('confirmation', 'P', LOGO);
  assert.match(renderDesign({ ...base, accent: '#ffffff' }), /background:#ffffff;color:#111111/);
  assert.match(renderDesign({ ...base, accent: '#e0404f' }), /background:#e0404f;color:#ffffff/);
  assert.match(renderDesign({ ...base, note: '', footer: '' }), /^(?:(?!Enviado con)[\s\S])*$/);
});

test('vista previa: enlace y correo de relleno', () => {
  const p = previewHtml(renderDesign(normalizeDesign({ ...defaultDesign('confirmation', 'P', LOGO), message: 'Para {{correo}}' }).design));
  assert.match(p, /href="#"/);
  assert.match(p, /Para tu@correo\.com/);
});

// --- el servidor: escribir y reintentar -----------------------------------------------------------------------------------

function authWorld(cfg0 = {}) {
  let cfg = { smtp_host: null, ...cfg0 };
  const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const m = init.method ?? 'GET';
    if (url.endsWith('/domains')) return j(200, { data: [{ id: 'd1', name: 'nebustudio.com', status: 'verified' }] });
    if (url.endsWith('/api-keys') && m === 'POST') return j(201, { id: 'k', token: 'tok' });
    if (url.endsWith('/api-keys')) return j(200, { data: [] });
    if (url.endsWith('/config/auth') && m === 'PATCH') { cfg = { ...cfg, ...JSON.parse(init.body) }; return j(200, {}); }
    if (url.endsWith('/config/auth')) return j(200, cfg);
    throw new Error(url);
  };
  return { fetchImpl, get cfg() { return cfg; } };
}
const base = { ref: 'abc', mgmtToken: 'mt' };
const setup = (w, extra = {}) => setupAccountEmail({ ...base, resendKey: 'rk', siteName: 'Pilates', logoBase: LOGO, fetchImpl: w.fetchImpl, ...extra });

test('instalación nueva: los dos correos salen con el diseño Nebu', async () => {
  const w = authWorld();
  await setup(w);
  assert.ok(parseDesign(w.cfg.mailer_templates_confirmation_content));
  assert.equal(parseDesign(w.cfg.mailer_templates_recovery_content).button, 'Cambiar mi contraseña');
});

test('reintentar o cambiar de dominio NO pisa lo que el desarrollador ya personalizó; sí reemplaza lo de fábrica y lo viejo de E1a', async () => {
  const mine = renderDesign({ ...defaultDesign('confirmation', 'Pilates', LOGO), title: 'Mi título' });
  const w = authWorld({
    mailer_subjects_confirmation: 'Mi asunto', mailer_templates_confirmation_content: mine,
    mailer_subjects_recovery: 'Reset', mailer_templates_recovery_content: '<h2>Reset Password</h2><p>Follow this link</p>',
  });
  await setup(w);
  assert.equal(w.cfg.mailer_templates_confirmation_content, mine);
  assert.equal(w.cfg.mailer_subjects_confirmation, 'Mi asunto');
  assert.ok(parseDesign(w.cfg.mailer_templates_recovery_content), 'la de fábrica sí se reemplaza');
  const legacy = authWorld({ mailer_templates_confirmation_content: '<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto"><h2>P</h2></div>' });
  await setup(legacy);
  assert.ok(parseDesign(legacy.cfg.mailer_templates_confirmation_content));
  const html = authWorld({ mailer_templates_confirmation_content: '<p>HTML que escribió el desarrollador {{ .ConfirmationURL }}</p>' });
  await setup(html);
  assert.match(html.cfg.mailer_templates_confirmation_content, /HTML que escribió el desarrollador/);
});

test('leer devuelve el diseño de cada correo (o null si es avanzado)', async () => {
  const w = authWorld({
    mailer_subjects_confirmation: 'A', mailer_templates_confirmation_content: renderDesign(defaultDesign('confirmation', 'Pilates', LOGO)),
    mailer_subjects_recovery: 'B', mailer_templates_recovery_content: '<p>{{ .ConfirmationURL }}</p>',
  });
  const t = await readAccountTemplates({ ...base, fetchImpl: w.fetchImpl });
  assert.equal(t.confirmation.design.title, 'Pilates');
  assert.equal(t.recovery.design, null);
});

test('guardar en modo simple escribe el HTML dibujado y reparte el estilo al otro correo (si también es simple)', async () => {
  const w = authWorld({
    mailer_subjects_confirmation: 'A', mailer_templates_confirmation_content: renderDesign(defaultDesign('confirmation', 'Pilates', LOGO)),
    mailer_subjects_recovery: 'B', mailer_templates_recovery_content: renderDesign(defaultDesign('recovery', 'Pilates', LOGO)),
  });
  const design = { ...defaultDesign('confirmation', 'Pilates', LOGO), accent: '#2563eb', band: '#ffffff', footer: 'Pilates Brisa', message: 'Bienvenida a {{correo}}' };
  await writeAccountTemplate({ ...base, kind: 'confirmation', subject: 'Nuevo asunto', design, siteName: 'Pilates', fetchImpl: w.fetchImpl });
  const c = parseDesign(w.cfg.mailer_templates_confirmation_content);
  const r = parseDesign(w.cfg.mailer_templates_recovery_content);
  assert.equal(c.message, 'Bienvenida a {{correo}}');
  assert.equal(w.cfg.mailer_subjects_confirmation, 'Nuevo asunto');
  assert.deepEqual([r.accent, r.band, r.footer], ['#2563eb', '#ffffff', 'Pilates Brisa']);
  assert.equal(r.message, 'Recibimos una solicitud para cambiar tu contraseña.', 'el texto del otro no cambia');
  assert.equal(w.cfg.mailer_subjects_recovery, 'B');
});

test('guardar en modo simple no toca un otro correo que ya es avanzado, y rechaza diseños inválidos sin escribir nada', async () => {
  const adv = '<p>mío {{ .ConfirmationURL }}</p>';
  const w = authWorld({ mailer_subjects_confirmation: 'A', mailer_subjects_recovery: 'B', mailer_templates_recovery_content: adv });
  const design = defaultDesign('confirmation', 'Pilates', LOGO);
  await writeAccountTemplate({ ...base, kind: 'confirmation', subject: 'X', design, siteName: 'Pilates', fetchImpl: w.fetchImpl });
  assert.equal(w.cfg.mailer_templates_recovery_content, adv);
  const before = JSON.stringify(w.cfg);
  await assert.rejects(writeAccountTemplate({ ...base, kind: 'confirmation', subject: 'X', design: { ...design, accent: 'rojo' }, siteName: 'P', fetchImpl: w.fetchImpl }), /invalid_color/);
  await assert.rejects(writeAccountTemplate({ ...base, kind: 'confirmation', subject: 'a\nb', design, siteName: 'P', fetchImpl: w.fetchImpl }), /invalid_subject/);
  assert.equal(JSON.stringify(w.cfg), before);
});
