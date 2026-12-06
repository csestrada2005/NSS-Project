import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteTargets, writeRecords, removeTagged, SITE_TAG, EMAIL_TAG } from './domainSite.js';

// F2: registros DNS de Wyrd en la zona del cliente. Mundo falso: Cloudflare DNS (una zona).
function world({ records = [], failDnsWriteAt = null } = {}) {
  const recs = records.map((r, i) => ({ id: r.id ?? `r${i}`, proxied: false, ...r }));
  const log = [];
  let writes = 0;
  const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const m = init.method ?? 'GET';
    const u = new URL(url);
    log.push(`${m} ${u.pathname}`);
    if (m === 'GET') { const name = u.searchParams.get('name'); return j(200, { result: recs.filter((r) => r.name === name) }); }
    if (m === 'POST') {
      writes += 1;
      if (failDnsWriteAt === writes) return j(400, { errors: [{ message: 'x' }] });
      const b = JSON.parse(init.body); const rec = { id: `n${writes}`, ...b, name: b.name }; recs.push(rec); return j(200, { result: rec });
    }
    if (m === 'PATCH') { const id = u.pathname.split('/').pop(); const r = recs.find((x) => x.id === id); Object.assign(r, JSON.parse(init.body)); return j(200, { result: r }); }
    if (m === 'DELETE') { const id = u.pathname.split('/').pop(); const i = recs.findIndex((x) => x.id === id); if (i >= 0) recs.splice(i, 1); return j(200, {}); }
    throw new Error(`url inesperada ${m} ${url}`);
  };
  return { fetchImpl, recs, log };
}
const SITE = [{ type: 'A', fqdn: 'ana.com', content: '192.0.2.1' }, { type: 'CNAME', fqdn: 'www.ana.com', content: 'ana.com' }];
const write = (w, wanted = SITE) => writeRecords({ token: 'cf', zoneId: 'z1', wanted, tag: SITE_TAG, fetchImpl: w.fetchImpl });
const mine = (w) => w.recs.filter((r) => r.comment === SITE_TAG).map((r) => `${r.type} ${r.name} ${r.content} proxied=${r.proxied}`).sort();

test('destinos: la raíz y www van juntos; un subdominio va solo', () => {
  assert.deepEqual(siteTargets('ana.com', 'ana.com'), { primary: 'ana.com', www: 'www.ana.com', records: [{ type: 'A', fqdn: 'ana.com' }, { type: 'CNAME', fqdn: 'www.ana.com' }] });
  assert.equal(siteTargets('www.ana.com', 'ana.com').primary, 'ana.com');
  assert.deepEqual(siteTargets('tienda.ana.com', 'ana.com'), { primary: 'tienda.ana.com', www: null, records: [{ type: 'CNAME', fqdn: 'tienda.ana.com' }] });
});

test('registros del sitio: SIN proxy, con la marca de Wyrd, y sin tocar el resto de la zona', async () => {
  const w = world({ records: [{ type: 'MX', name: 'ana.com', content: 'mail.ana.com', priority: 10 }] });
  await write(w);
  assert.deepEqual(mine(w), ['A ana.com 192.0.2.1 proxied=false', 'CNAME www.ana.com ana.com proxied=false']);
  assert.equal(w.recs.filter((r) => r.comment !== SITE_TAG).length, 1);
});

test('un registro AJENO en el mismo nombre: NO se escribe nada y se informa cuál es', async () => {
  const w = world({ records: [{ type: 'A', name: 'ana.com', content: '9.9.9.9' }] });
  await assert.rejects(write(w), (e) => e.code === 'DNS_CONFLICT' && e.conflicts[0].content === '9.9.9.9');
  assert.deepEqual(w.recs.map((r) => r.content), ['9.9.9.9'], 'el ajeno sigue intacto');
  assert.ok(!w.log.some((l) => l.startsWith('POST')), 'ninguna escritura');
});

test('si el registro ajeno ya apunta EXACTAMENTE a donde se necesita, no se toca ni se reclama', async () => {
  const w = world({ records: [{ type: 'A', name: 'ana.com', content: '192.0.2.1' }] });
  await write(w);
  assert.deepEqual(mine(w), ['CNAME www.ana.com ana.com proxied=false']);
});

test('reescribir es idempotente y actualiza sólo lo propio (también si estaba con proxy)', async () => {
  const w = world();
  await write(w);
  const a = w.recs.find((r) => r.type === 'A');
  a.proxied = true; a.content = '1.1.1.1';
  await write(w);
  assert.deepEqual(mine(w), ['A ana.com 192.0.2.1 proxied=false', 'CNAME www.ana.com ana.com proxied=false']);
});

test('si falla el DNS a medias se deshace lo que Wyrd creó (y el ajeno queda igual)', async () => {
  const w = world({ records: [{ type: 'MX', name: 'ana.com', content: 'mail.ana.com' }], failDnsWriteAt: 2 });
  await assert.rejects(write(w), (e) => e.code === 'DNS_WRITE_FAILED');
  assert.deepEqual(w.recs.map((r) => r.type), ['MX']);
});

test('quitar borra SÓLO los registros con la marca de Wyrd', async () => {
  const w = world({ records: [{ type: 'MX', name: 'ana.com', content: 'mail.ana.com' }, { type: 'TXT', name: 'ana.com', content: 'v=spf1 x' }] });
  await write(w);
  assert.equal(await removeTagged({ token: 'cf', zoneId: 'z1', fqdns: ['ana.com', 'www.ana.com'], tag: SITE_TAG, fetchImpl: w.fetchImpl }), 2);
  assert.deepEqual(w.recs.map((r) => r.type).sort(), ['MX', 'TXT']);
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
