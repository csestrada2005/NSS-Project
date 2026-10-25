import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteTargets, writeRecords, connectSite, disconnectSite, removeTagged, SITE_TAG, EMAIL_TAG } from './domainSite.js';

// F2: el sitio publicado bajo el dominio del cliente. Mundo falso: Cloudflare DNS (una zona) + Vercel (un proyecto).
function world({ records = [], vercelDomains = {}, failVercelAdd = null, failDnsWriteAt = null, verifiedAfterVerify = true } = {}) {
  const recs = records.map((r, i) => ({ id: r.id ?? `r${i}`, proxied: false, ...r }));
  const vd = { ...vercelDomains };
  const log = [];
  let writes = 0;
  const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const m = init.method ?? 'GET';
    const u = new URL(url);
    log.push(`${m} ${u.hostname.startsWith('api.cloudflare') ? 'CF' : 'VERCEL'} ${u.pathname}`);
    if (u.hostname === 'api.cloudflare.com') {
      if (m === 'GET') { const name = u.searchParams.get('name'); return j(200, { result: recs.filter((r) => r.name === name) }); }
      if (m === 'POST') {
        writes += 1;
        if (failDnsWriteAt === writes) return j(400, { errors: [{ message: 'x' }] });
        const b = JSON.parse(init.body); const rec = { id: `n${writes}`, ...b, name: b.name }; recs.push(rec); return j(200, { result: rec });
      }
      if (m === 'PATCH') { const id = u.pathname.split('/').pop(); const r = recs.find((x) => x.id === id); Object.assign(r, JSON.parse(init.body)); return j(200, { result: r }); }
      if (m === 'DELETE') { const id = u.pathname.split('/').pop(); const i = recs.findIndex((x) => x.id === id); if (i >= 0) recs.splice(i, 1); return j(200, {}); }
    }
    if (u.pathname.startsWith('/v6/domains/')) return j(200, { recommendedIPv4: [{ rank: 1, value: ['76.76.21.21'] }], recommendedCNAME: [{ rank: 1, value: 'cname.vercel-dns.com.' }] });
    if (u.pathname.endsWith('/domains') && m === 'POST') {
      if (failVercelAdd) return j(failVercelAdd.status, { error: { code: failVercelAdd.code } });
      const b = JSON.parse(init.body);
      if (vd[b.name]) return j(409, { error: { code: 'domain_already_in_use' } });
      vd[b.name] = { verified: false, redirect: b.redirect ?? null };
      return j(200, { name: b.name, verified: false, verification: [] });
    }
    if (u.pathname.endsWith('/verify')) { const name = decodeURIComponent(u.pathname.split('/').slice(-2)[0]); if (vd[name]) vd[name].verified = verifiedAfterVerify; return j(200, {}); }
    const name = decodeURIComponent(u.pathname.split('/').pop());
    if (m === 'GET') return vd[name] ? j(200, { name, verified: vd[name].verified, verification: [] }) : j(404, {});
    if (m === 'DELETE') { delete vd[name]; return j(200, {}); }
    throw new Error(`url inesperada ${m} ${url}`);
  };
  return { fetchImpl, recs, vd, log };
}
const Z = { id: 'z1', name: 'ana.com' };
const V = { token: 'vt', teamId: 'team', projectName: 'nebu-abc' };
const args = (w) => ({ domain: 'ana.com', zone: Z, v: V, cfToken: 'cf', fetchImpl: w.fetchImpl });
const mine = (w) => w.recs.filter((r) => r.comment === SITE_TAG).map((r) => `${r.type} ${r.name} ${r.content} proxied=${r.proxied}`).sort();

test('destinos: la raíz y www van juntos; un subdominio va solo', () => {
  assert.deepEqual(siteTargets('ana.com', 'ana.com'), { primary: 'ana.com', www: 'www.ana.com', records: [{ type: 'A', fqdn: 'ana.com' }, { type: 'CNAME', fqdn: 'www.ana.com' }] });
  assert.equal(siteTargets('www.ana.com', 'ana.com').primary, 'ana.com');
  assert.deepEqual(siteTargets('tienda.ana.com', 'ana.com'), { primary: 'tienda.ana.com', www: null, records: [{ type: 'CNAME', fqdn: 'tienda.ana.com' }] });
});

test('conectar la raíz: A + CNAME www SIN proxy y con la marca de Wyrd; www redirige (308) a la raíz en Vercel', async () => {
  const w = world();
  const r = await connectSite(args(w));
  assert.deepEqual(mine(w), ['A ana.com 76.76.21.21 proxied=false', 'CNAME www.ana.com cname.vercel-dns.com proxied=false']);
  assert.deepEqual(Object.keys(w.vd).sort(), ['ana.com', 'www.ana.com']);
  assert.equal(w.vd['www.ana.com'].redirect, 'ana.com');
  assert.deepEqual([r.primary, r.verified], ['ana.com', true]);
});

test('Vercel aún no verifica: queda pendiente (verified false) y no se inventa un «activo»', async () => {
  const w = world({ verifiedAfterVerify: false });
  assert.equal((await connectSite(args(w))).verified, false);
});

test('un subdominio sólo escribe su CNAME y no toca el resto de la zona', async () => {
  const w = world({ records: [{ type: 'A', name: 'ana.com', content: '1.2.3.4' }, { type: 'MX', name: 'ana.com', content: 'mail.ana.com', priority: 10 }] });
  await connectSite({ ...args(w), domain: 'tienda.ana.com' });
  assert.deepEqual(mine(w), ['CNAME tienda.ana.com cname.vercel-dns.com proxied=false']);
  assert.equal(w.recs.filter((r) => r.comment !== SITE_TAG).length, 2);
});

test('un registro AJENO en el mismo nombre: NO se escribe nada, ni en Vercel, y se informa cuál es', async () => {
  const w = world({ records: [{ type: 'A', name: 'ana.com', content: '9.9.9.9' }] });
  await assert.rejects(connectSite(args(w)), (e) => e.code === 'DNS_CONFLICT' && e.conflicts[0].content === '9.9.9.9');
  assert.deepEqual(w.vd, {});
  assert.deepEqual(w.recs.map((r) => r.content), ['9.9.9.9'], 'el ajeno sigue intacto');
  assert.ok(!w.log.some((l) => l.startsWith('POST')), 'ninguna escritura');
});

test('si el registro ajeno ya apunta EXACTAMENTE a donde se necesita, no se toca ni se reclama', async () => {
  const w = world({ records: [{ type: 'A', name: 'ana.com', content: '76.76.21.21' }] });
  await connectSite(args(w));
  assert.deepEqual(mine(w), ['CNAME www.ana.com cname.vercel-dns.com proxied=false']);
});

test('reconectar es idempotente y actualiza sólo lo propio (también si estaba con proxy)', async () => {
  const w = world();
  await connectSite(args(w));
  w.recs.find((r) => r.type === 'A').proxied = true;
  w.recs.find((r) => r.type === 'A').content = '1.1.1.1';
  await connectSite(args(w));
  assert.deepEqual(mine(w), ['A ana.com 76.76.21.21 proxied=false', 'CNAME www.ana.com cname.vercel-dns.com proxied=false']);
});

test('si falla el DNS a medias se deshace lo que Wyrd creó (y el ajeno queda igual)', async () => {
  const w = world({ records: [{ type: 'MX', name: 'ana.com', content: 'mail.ana.com' }], failDnsWriteAt: 2 });
  await assert.rejects(connectSite(args(w)), (e) => e.code === 'DNS_WRITE_FAILED');
  assert.deepEqual(w.recs.map((r) => r.type), ['MX']);
  assert.deepEqual(w.vd, {});
});

test('si Vercel rechaza el dominio (es de otra cuenta), se deshace el DNS y el error trae el código de Vercel sin secretos', async () => {
  const w = world({ failVercelAdd: { status: 403, code: 'forbidden' } });
  await assert.rejects(connectSite(args(w)), (e) => e.code === 'VERCEL_ADD_FAILED' && e.vercelCode === 'forbidden' && !/vt|cf/.test(e.message.replace('vercel add domain', '')));
  assert.deepEqual(w.recs, []);
});

test('desconectar quita de Vercel y SÓLO los registros con la marca de Wyrd', async () => {
  const w = world({ records: [{ type: 'MX', name: 'ana.com', content: 'mail.ana.com' }, { type: 'TXT', name: 'ana.com', content: 'v=spf1 x' }] });
  await connectSite(args(w));
  await disconnectSite(args(w));
  assert.deepEqual(w.recs.map((r) => r.type).sort(), ['MX', 'TXT']);
  assert.deepEqual(w.vd, {});
});

test('registros de correo: varios TXT/MX conviven; un CNAME ajeno que choca bloquea; los de otra marca no se borran', async () => {
  const wanted = [
    { type: 'TXT', fqdn: 'send.ana.com', content: 'v=spf1 include:amazonses.com ~all' },
    { type: 'MX', fqdn: 'send.ana.com', content: 'feedback-smtp.us-east-1.amazonses.com', priority: 10 },
    { type: 'TXT', fqdn: 'resend._domainkey.ana.com', content: 'p=MIGf' },
  ];
  const w = world({ records: [{ type: 'TXT', name: 'send.ana.com', content: 'otro txt' }] });
  const r = await writeRecords({ token: 'cf', zoneId: 'z1', wanted, tag: EMAIL_TAG, fetchImpl: w.fetchImpl });
  assert.equal(r.created.length, 3);
  assert.equal(w.recs.filter((x) => x.comment === EMAIL_TAG).length, 3);
  assert.ok(w.recs.some((x) => x.content === 'otro txt'));
  const again = await writeRecords({ token: 'cf', zoneId: 'z1', wanted, tag: EMAIL_TAG, fetchImpl: w.fetchImpl });
  assert.deepEqual([again.created.length, again.updated.length], [0, 0]);
  const blocked = world({ records: [{ type: 'CNAME', name: 'resend._domainkey.ana.com', content: 'otro.com' }] });
  await assert.rejects(writeRecords({ token: 'cf', zoneId: 'z1', wanted: [wanted[2]], tag: EMAIL_TAG, fetchImpl: blocked.fetchImpl }), (e) => e.code === 'DNS_CONFLICT');
  assert.equal(await removeTagged({ token: 'cf', zoneId: 'z1', fqdns: ['send.ana.com', 'resend._domainkey.ana.com'], tag: EMAIL_TAG, fetchImpl: w.fetchImpl }), 3);
  assert.ok(w.recs.some((x) => x.content === 'otro txt'));
});
