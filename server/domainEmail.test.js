import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOf, fqdnOf, sendingRecords, emailDomainStates, prepareEmailDomain, checkEmailDomain, removeEmailRecords } from './domainEmail.js';
import { EMAIL_TAG } from './domainSite.js';

const RESEND_RECORDS = [
  { record: 'DKIM', name: 'resend._domainkey', type: 'TXT', value: 'p=MIGfMA0', status: 'not_started', ttl: 'Auto' },
  { record: 'SPF', name: 'send', type: 'MX', value: 'feedback-smtp.us-east-1.amazonses.com', priority: 10, status: 'not_started' },
  { record: 'SPF', name: 'send', type: 'TXT', value: 'v=spf1 include:amazonses.com ~all', status: 'not_started' },
  { record: 'Receiving', name: '@', type: 'MX', value: 'inbound-smtp.us-east-1.amazonaws.com', priority: 10, status: 'not_started' },
];

test('estados y nombres completos', () => {
  assert.deepEqual(['verified', 'failed', 'pending', 'not_started', undefined].map(stateOf), ['verified', 'failed', 'pending', 'pending', 'none']);
  assert.equal(fqdnOf('@', 'ana.com'), 'ana.com');
  assert.equal(fqdnOf('send', 'ana.com'), 'send.ana.com');
  assert.equal(fqdnOf('send.ana.com', 'ana.com'), 'send.ana.com');
  assert.equal(fqdnOf('resend._domainkey.', 'ana.com'), 'resend._domainkey.ana.com');
});

test('sólo registros de ENVÍO: el MX de recepción y cualquier MX en la raíz no se escriben jamás', () => {
  const w = sendingRecords(RESEND_RECORDS, 'ana.com');
  assert.deepEqual(w.map((r) => `${r.type} ${r.fqdn}`), ['TXT resend._domainkey.ana.com', 'MX send.ana.com', 'TXT send.ana.com']);
  assert.equal(w[1].priority, 10);
  assert.deepEqual(sendingRecords([{ record: 'X', name: '@', type: 'MX', value: 'm.example.com' }, { type: 'A', name: 'x', value: '1.1.1.1' }, { type: 'TXT', name: 'a', value: '' }], 'ana.com'), []);
});

// Mundo falso: Resend (dominios) + Cloudflare DNS (una zona).
function world({ resendDomains = [], dnsRecords = [], verifyBecomes = 'pending' } = {}) {
  const domains = resendDomains.map((d) => ({ ...d }));
  const recs = dnsRecords.map((r, i) => ({ id: `r${i}`, ...r }));
  const log = [];
  const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const m = init.method ?? 'GET';
    const u = new URL(url);
    log.push(`${m} ${u.hostname} ${u.pathname}`);
    if (u.hostname === 'api.resend.com') {
      if (u.pathname === '/domains' && m === 'GET') return j(200, { data: domains.map(({ records, ...d }) => d) });
      if (u.pathname === '/domains' && m === 'POST') { const d = { id: 'rd1', name: JSON.parse(init.body).name, status: 'not_started', records: RESEND_RECORDS }; domains.push(d); return j(201, d); }
      const id = u.pathname.split('/')[2];
      const d = domains.find((x) => x.id === id);
      if (u.pathname.endsWith('/verify')) { d.status = verifyBecomes; return j(200, {}); }
      return j(200, d);
    }
    if (m === 'GET') return j(200, { result: recs.filter((r) => r.name === u.searchParams.get('name')) });
    if (m === 'POST') { const b = JSON.parse(init.body); const r = { id: `n${recs.length}`, ...b }; recs.push(r); return j(200, { result: r }); }
    if (m === 'DELETE') { const i = recs.findIndex((x) => x.id === u.pathname.split('/').pop()); if (i >= 0) recs.splice(i, 1); return j(200, {}); }
    throw new Error(`url inesperada ${m} ${url}`);
  };
  return { fetchImpl, domains, recs, log };
}
const base = (w) => ({ resendKey: 'rk', cfToken: 'cf', zone: { id: 'z1', name: 'ana.com' }, fetchImpl: w.fetchImpl });

test('preparar: registra el dominio en Resend, escribe sus registros con la marca y pide verificar; sin el MX de recepción', async () => {
  const w = world();
  const r = await prepareEmailDomain(base(w));
  assert.deepEqual([r.state, r.wrote], ['pending', 3]);
  assert.deepEqual(w.recs.map((x) => `${x.type} ${x.name}`).sort(), ['MX send.ana.com', 'TXT resend._domainkey.ana.com', 'TXT send.ana.com']);
  assert.ok(w.recs.every((x) => x.comment === EMAIL_TAG));
  assert.ok(!w.recs.some((x) => x.name === 'ana.com'), 'nada en la raíz');
});

test('preparar dos veces no duplica registros ni dominios; y no toca los registros ajenos de la zona', async () => {
  const w = world({ dnsRecords: [{ type: 'MX', name: 'ana.com', content: 'mail.ana.com', priority: 5 }, { type: 'TXT', name: 'send.ana.com', content: 'otro' }] });
  await prepareEmailDomain(base(w));
  const again = await prepareEmailDomain(base(w));
  assert.equal(again.wrote, 0);
  assert.equal(w.domains.length, 1);
  assert.equal(w.recs.filter((x) => x.comment !== EMAIL_TAG).length, 2);
});

test('si hay un CNAME ajeno en un nombre que Resend necesita, no se escribe nada (y se informa)', async () => {
  const w = world({ dnsRecords: [{ type: 'CNAME', name: 'resend._domainkey.ana.com', content: 'otro.com' }] });
  await assert.rejects(prepareEmailDomain(base(w)), (e) => e.code === 'DNS_CONFLICT');
  assert.ok(!w.log.some((l) => l.startsWith('POST api.cloudflare')));
});

test('revisar: verifica de nuevo y devuelve el estado; sin dominio en Resend, «none»', async () => {
  const w = world({ resendDomains: [{ id: 'rd1', name: 'ana.com', status: 'pending' }], verifyBecomes: 'verified' });
  assert.deepEqual(await checkEmailDomain({ resendKey: 'rk', name: 'ana.com', fetchImpl: w.fetchImpl }), { state: 'verified' });
  assert.deepEqual(await checkEmailDomain({ resendKey: 'rk', name: 'otro.com', fetchImpl: w.fetchImpl }), { state: 'none' });
  const done = world({ resendDomains: [{ id: 'rd1', name: 'ana.com', status: 'verified' }] });
  await checkEmailDomain({ resendKey: 'rk', name: 'ana.com', fetchImpl: done.fetchImpl });
  assert.ok(!done.log.some((l) => l.includes('/verify')), 'ya verificado: no se vuelve a pedir');
});

test('estados de varios dominios con una sola lectura', async () => {
  const w = world({ resendDomains: [{ id: 'a', name: 'a.com', status: 'verified' }, { id: 'b', name: 'b.com', status: 'not_started' }] });
  assert.deepEqual(await emailDomainStates({ resendKey: 'rk', names: ['a.com', 'b.com', 'c.com'], fetchImpl: w.fetchImpl }), { 'a.com': 'verified', 'b.com': 'pending', 'c.com': 'none' });
  assert.equal(w.log.length, 1);
});

test('quitar: sólo los registros de correo con la marca de Wyrd', async () => {
  const w = world({ dnsRecords: [{ type: 'TXT', name: 'send.ana.com', content: 'ajeno' }] });
  await prepareEmailDomain(base(w));
  assert.equal(await removeEmailRecords(base(w)), 3);
  assert.deepEqual(w.recs.map((x) => x.content), ['ajeno']);
});
