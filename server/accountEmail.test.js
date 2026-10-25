import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupAccountEmail, accountEmailStatus, accountEmailFields, keyName } from './accountEmail.js';

const TOKEN = 'resend-secret-token-xyz';

// Mundo falso de Resend + Supabase Auth. `opts` rompe una pieza a la vez.
function world(opts = {}) {
  const log = [];
  let cfg = { smtp_host: null, rate_limit_email_sent: 2, mailer_subjects_confirmation: null, ...(opts.cfg ?? {}) };
  const keys = [...(opts.keys ?? [])];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    log.push(`${method} ${url}`);
    const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
    if (url.endsWith('/domains')) return j(200, { data: [{ id: 'd1', name: 'nebustudio.com', status: opts.domainStatus ?? 'verified' }] });
    if (url.endsWith('/api-keys') && method === 'POST') { keys.push({ id: 'new', name: JSON.parse(init.body).name }); return j(201, { id: 'new', token: TOKEN }); }
    if (url.endsWith('/api-keys')) return j(200, { data: keys });
    if (url.includes('/api-keys/') && method === 'DELETE') { keys.splice(keys.findIndex((k) => url.endsWith(k.id)), 1); return j(200, {}); }
    if (url.endsWith('/config/auth') && method === 'PATCH') {
      const body = JSON.parse(init.body);
      if (opts.failMain && 'smtp_host' in body) return j(400, { message: 'no' });
      if (opts.failRate && 'rate_limit_email_sent' in body) return j(400, {});
      cfg = { ...cfg, ...body, ...(opts.sideEffect ?? {}) };
      return j(200, {});
    }
    if (url.endsWith('/config/auth')) return j(200, cfg);
    throw new Error(`url inesperada ${url}`);
  };
  return { fetchImpl, log, keys, get cfg() { return cfg; } };
}
const run = (w, extra = {}) => setupAccountEmail({ ref: 'abc', mgmtToken: 'mt', resendKey: 'rk', siteName: 'Pilates <Brisa>', fetchImpl: w.fetchImpl, ...extra });

test('éxito: SMTP y plantillas escritos, tope subido, y las llaves viejas del proyecto se borran', async () => {
  const w = world({ keys: [{ id: 'old', name: keyName('abc') }, { id: 'other', name: keyName('zzz') }] });
  const r = await run(w);
  assert.deepEqual({ active: r.active, rateLimit: r.rateLimit }, { active: true, rateLimit: true });
  assert.equal(w.cfg.smtp_pass, TOKEN);
  assert.equal(w.cfg.rate_limit_email_sent, 30);
  assert.deepEqual(w.keys.map((k) => k.id).sort(), ['new', 'other']); // 'old' fuera; la de OTRO proyecto intacta
  assert.ok(!JSON.stringify(r).includes(TOKEN));
});

test('la llave se pide atada al dominio y de sólo envío', async () => {
  const bodies = [];
  const w = world();
  const inner = w.fetchImpl;
  await run({ ...w, fetchImpl: async (u, i) => { if (i?.method === 'POST' && u.endsWith('/api-keys')) bodies.push(JSON.parse(i.body)); return inner(u, i); } });
  assert.deepEqual(bodies, [{ name: 'wyrd-abc', permission: 'sending_access', domain_id: 'd1' }]);
});

test('si Auth rechaza el SMTP, la llave recién creada se borra y el error no lleva secretos', async () => {
  const w = world({ failMain: true, keys: [{ id: 'old', name: keyName('abc') }] });
  await assert.rejects(run(w), (e) => /PATCH config\/auth 400/.test(e.message) && !e.message.includes(TOKEN));
  assert.deepEqual(w.keys.map((k) => k.id), ['old']); // la vieja sigue sirviendo
});

test('si la lectura de vuelta no coincide, se borra la llave nueva', async () => {
  const w = world({ sideEffect: { smtp_host: 'otro' } });
  await assert.rejects(run(w), /not_applied: smtp_host/);
  assert.equal(w.keys.length, 0);
});

test('dominio sin verificar: no se crea ninguna llave ni se toca Auth', async () => {
  const w = world({ domainStatus: 'pending' });
  await assert.rejects(run(w), /domain_not_verified/);
  assert.ok(!w.log.some((l) => l.startsWith('POST') || l.startsWith('PATCH')));
});

test('si el tope no se deja escribir, los correos igual quedan activos', async () => {
  const r = await run(world({ failRate: true }));
  assert.deepEqual({ active: r.active, rateLimit: r.rateLimit }, { active: true, rateLimit: false });
});

test('un campo ajeno que cambió solo se avisa por nombre (los *_custom_contents no)', async () => {
  const r = await run(world({ sideEffect: { site_url: 'x', mailer_templates_recovery_custom_contents: true } }));
  assert.deepEqual(r.unexpected, ['site_url (undefined → "x")']);
});

test('el nombre del sitio va escapado en la plantilla y limpio en el remitente', () => {
  const f = accountEmailFields({ siteName: 'Pilates <Brisa>' });
  assert.ok(f.mailer_templates_confirmation_content.includes('Pilates &lt;Brisa&gt;'));
  assert.equal(f.smtp_sender_name, 'Pilates Brisa');
  assert.equal(f.smtp_admin_email, 'noreply@nebustudio.com');
});

test('estado: activo sólo si Auth manda por Resend', async () => {
  const st = (cfg) => accountEmailStatus({ ref: 'abc', mgmtToken: 'mt', fetchImpl: world({ cfg }).fetchImpl });
  assert.equal((await st({ smtp_host: 'smtp.resend.com', smtp_user: 'resend' })).active, true);
  assert.equal((await st({ smtp_host: null })).active, false);
});
