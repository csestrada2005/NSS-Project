import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDomain, suffixesOf, grantCovering, decideConnect, connectDomain } from './domainGrants.js';

// F1 de dominios: un proyecto sólo conecta lo que se le asignó; los dominios de otros clientes no se tocan.

test('normaliza dominios y rechaza basura', () => {
  assert.equal(normalizeDomain(' HTTPS://Tienda.Ana.com.mx/ruta?x=1 '), 'tienda.ana.com.mx');
  assert.equal(normalizeDomain('ana.com.'), 'ana.com');
  for (const bad of ['', 'ana', 'ana..com', '-ana.com', 'ana.c', 'a b.com', 'ana.com:8080', '*.ana.com', null]) assert.equal(normalizeDomain(bad), null, String(bad));
});

test('padres de un dominio, del más largo al más corto', () => {
  assert.deepEqual(suffixesOf('tienda.ana.com.mx'), ['tienda.ana.com.mx', 'ana.com.mx', 'com.mx']);
  assert.deepEqual(suffixesOf('ana.com'), ['ana.com']);
});

const G = [{ domain: 'rawpaw.mx', project_id: 'P-raw', zone_id: 'z1' }, { domain: 'nebustudio.com', project_id: 'P-neb', zone_id: 'z2' }];

test('la asignación cubre el dominio y sus subdominios, nunca a un vecino que sólo comparte el final', () => {
  assert.equal(grantCovering(G, 'rawpaw.mx').project_id, 'P-raw');
  assert.equal(grantCovering(G, 'www.rawpaw.mx').project_id, 'P-raw');
  assert.equal(grantCovering(G, 'xrawpaw.mx'), null);
  assert.equal(grantCovering(G, 'rawpaw.mx.evil.com'), null);
});

test('decidir: asignado a mí = sí; asignado a otro o de la cuenta sin asignar = no; de afuera = zona nueva', () => {
  const zone = { id: 'z1', name: 'rawpaw.mx', status: 'active' };
  assert.deepEqual(decideConnect({ projectId: 'P-raw', domain: 'www.rawpaw.mx', grants: G, zone }), { kind: 'granted', zoneId: 'z1', zoneName: 'rawpaw.mx' });
  assert.deepEqual(decideConnect({ projectId: 'P-otro', domain: 'rawpaw.mx', grants: G, zone }), { kind: 'not_granted' });
  assert.deepEqual(decideConnect({ projectId: 'P-otro', domain: 'papachoa.mx', grants: G, zone: { id: 'z9', name: 'papachoa.mx' } }), { kind: 'not_granted' });
  assert.deepEqual(decideConnect({ projectId: 'P-otro', domain: 'midominio.com', grants: G, zone: null }), { kind: 'external' });
});

// Mundo falso: Cloudflare (zonas de la cuenta) + base (asignaciones y dominios conectados).
function world({ zones = [], grants = [] } = {}) {
  const writes = { cf: [], grants: [], domains: [] };
  const zs = [...zones];
  const j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const m = init.method ?? 'GET';
    if (m !== 'GET') writes.cf.push(`${m} ${url}`);
    if (url.includes('/zones?name=')) {
      const name = decodeURIComponent(url.match(/name=([^&]+)/)[1]);
      return j(200, { result: zs.filter((z) => z.name === name) });
    }
    if (url.endsWith('/zones') && m === 'POST') {
      const { name } = JSON.parse(init.body);
      const z = { id: `new-${name}`, name, status: 'pending', name_servers: ['hera.ns.cloudflare.com', 'olof.ns.cloudflare.com'] };
      zs.push(z);
      return j(200, { result: z });
    }
    throw new Error(`url inesperada ${url}`);
  };
  const deps = {
    token: 'tok', accountId: 'acc', fetchImpl,
    grantsFor: async (names) => grants.filter((g) => names.includes(g.domain)),
    insertGrant: async (row) => { writes.grants.push(row); grants.push(row); },
    assignGrant: async (row) => { writes.grants.push(row); grants.splice(0, grants.length, ...grants.filter((g) => g.domain !== row.domain), row); },
    insertDomain: async (row) => { writes.domains.push(row); },
  };
  return { deps, writes };
}
const ZONES = [{ id: 'z1', name: 'rawpaw.mx', status: 'active', name_servers: [] }, { id: 'z2', name: 'nebustudio.com', status: 'active', name_servers: [] }];

test('un dominio de otro cliente (en la cuenta, sin asignar) se rechaza y NO se escribe nada', async () => {
  const { deps, writes } = world({ zones: ZONES, grants: [] });
  await assert.rejects(connectDomain({ ...deps, projectId: 'P-intruso', rawDomain: 'rawpaw.mx' }), (e) => e.code === 'NOT_GRANTED');
  await assert.rejects(connectDomain({ ...deps, projectId: 'P-intruso', rawDomain: 'tienda.rawpaw.mx' }), (e) => e.code === 'NOT_GRANTED');
  assert.deepEqual(writes, { cf: [], grants: [], domains: [] });
});

test('asignado a OTRO proyecto: rechazo sin escrituras', async () => {
  const { deps, writes } = world({ zones: ZONES, grants: [{ domain: 'rawpaw.mx', project_id: 'P-raw', zone_id: 'z1' }] });
  await assert.rejects(connectDomain({ ...deps, projectId: 'P-otro', rawDomain: 'www.rawpaw.mx' }), (e) => e.code === 'NOT_GRANTED');
  assert.deepEqual(writes, { cf: [], grants: [], domains: [] });
});

test('asignado a ESTE proyecto: se registra como pendiente (el DNS y Vercel los hace connectSite, F2)', async () => {
  const { deps, writes } = world({ zones: ZONES, grants: [{ domain: 'nebustudio.com', project_id: 'P-neb', zone_id: 'z2' }] });
  const r = await connectDomain({ ...deps, projectId: 'P-neb', rawDomain: 'NebuStudio.com' });
  assert.deepEqual(r, { domain: 'nebustudio.com', status: 'pending', zone: { id: 'z2', name: 'nebustudio.com' }, external: false });
  assert.deepEqual(writes.cf, []);
  assert.deepEqual(writes.domains, [{ project_id: 'P-neb', domain: 'nebustudio.com', status: 'pending' }]);
});

test('de afuera: zona nueva (sin www), queda asignada a quien la trajo y devuelve los nameservers; otro proyecto ya no la toma', async () => {
  const { deps, writes } = world({ zones: ZONES });
  const r = await connectDomain({ ...deps, projectId: 'P-ana', rawDomain: 'www.ana-pilates.com' });
  assert.equal(r.external, true);
  assert.deepEqual(r.nameServers, ['hera.ns.cloudflare.com', 'olof.ns.cloudflare.com']);
  assert.deepEqual(writes.grants, [{ domain: 'ana-pilates.com', project_id: 'P-ana', zone_id: 'new-ana-pilates.com', source: 'external' }]);
  assert.equal(writes.cf.length, 1);
  await assert.rejects(connectDomain({ ...deps, projectId: 'P-otro', rawDomain: 'ana-pilates.com' }), (e) => e.code === 'NOT_GRANTED');
});

test('el equipo conecta un dominio de la cuenta sin asignar: queda asignado a su proyecto, sin zona nueva', async () => {
  const { deps, writes } = world({ zones: ZONES, grants: [] });
  const r = await connectDomain({ ...deps, team: true, projectId: 'P-neb', rawDomain: 'www.rawpaw.mx' });
  assert.deepEqual(r, { domain: 'www.rawpaw.mx', status: 'pending', zone: { id: 'z1', name: 'rawpaw.mx' }, external: false });
  assert.deepEqual(writes.cf, []);
  assert.deepEqual(writes.grants, [{ domain: 'rawpaw.mx', project_id: 'P-neb', zone_id: 'z1', source: 'assigned' }]);
  // y alguien de fuera ya no lo toma
  await assert.rejects(connectDomain({ ...deps, projectId: 'P-otro', rawDomain: 'rawpaw.mx' }), (e) => e.code === 'NOT_GRANTED');
});

test('el equipo mueve un dominio asignado a OTRO proyecto al suyo', async () => {
  const { deps, writes } = world({ zones: ZONES, grants: [{ domain: 'rawpaw.mx', project_id: 'P-raw', zone_id: 'z1' }] });
  await connectDomain({ ...deps, team: true, projectId: 'P-neb', rawDomain: 'rawpaw.mx' });
  assert.deepEqual(writes.grants, [{ domain: 'rawpaw.mx', project_id: 'P-neb', zone_id: 'z1', source: 'assigned' }]);
  assert.deepEqual(writes.domains, [{ project_id: 'P-neb', domain: 'rawpaw.mx', status: 'pending' }]);
});

test('dominio inválido: rechazo antes de preguntar a Cloudflare', async () => {
  const { deps, writes } = world({ zones: ZONES });
  await assert.rejects(connectDomain({ ...deps, projectId: 'P', rawDomain: 'no es dominio' }), (e) => e.code === 'BAD_DOMAIN');
  assert.deepEqual(writes, { cf: [], grants: [], domains: [] });
});
