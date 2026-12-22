// CF1: publicar y conectar dominios en el servidor de sitios, con un Cloudflare de mentira (R2, Workers, DNS).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cfSites, SITES_WORKER } from './sitesCf.js';
import { SITE_TAG } from './domainSite.js';

function cloud({ dns = {}, attachStatus = 200, busy = 0, sleep } = {}) {
  const objects = new Map();
  const domains = [];
  const calls = [];
  const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const m = init.method ?? 'GET';
    const p = decodeURIComponent(u.pathname);
    calls.push(`${m} ${p}`);
    assert.equal(init.headers?.Authorization, 'Bearer T');
    const obj = /\/r2\/buckets\/wyrd-sitios\/objects\/(.+)$/.exec(p)?.[1];
    if (obj) {
      if (m === 'PUT' && busy > 0 && obj.includes('/f/')) { busy--; return { ...json(429, {}), headers: new Headers(busy % 2 ? { 'retry-after': '3' } : {}) }; }
      if (m === 'PUT') { objects.set(obj, Buffer.from(init.body).toString('utf8')); return json(200, {}); }
      if (m === 'DELETE') { objects.delete(obj); return json(200, {}); }
      return objects.has(obj) ? json(200, JSON.parse(objects.get(obj))) : json(404, {});
    }
    if (p.endsWith('/r2/buckets')) return json(409, {});
    if (p.endsWith(`/workers/scripts/${SITES_WORKER}`)) return json(200, {});
    if (p.endsWith('/workers/domains') && m === 'PUT') {
      if (attachStatus !== 200) return json(attachStatus, { errors: [{ code: 100117 }] });
      const b = JSON.parse(init.body);
      domains.push({ id: `d${domains.length}`, hostname: b.hostname, service: b.service });
      return json(200, {});
    }
    if (p.endsWith('/workers/domains')) return json(200, { result: domains.filter((d) => d.hostname === u.searchParams.get('hostname')) });
    const del = /\/workers\/domains\/(.+)$/.exec(p)?.[1];
    if (del) { domains.splice(domains.findIndex((d) => d.id === del), 1); return json(200, {}); }
    if (p.endsWith('/dns_records') && m === 'GET') return json(200, { result: dns[u.searchParams.get('name')] ?? [] });
    const rec = /\/dns_records\/(.+)$/.exec(p)?.[1];
    if (rec && m === 'DELETE') { for (const k of Object.keys(dns)) dns[k] = dns[k].filter((r) => r.id !== rec); return json(200, {}); }
    throw new Error(`llamada inesperada ${m} ${p}`);
  };
  return { objects, domains, calls, dns, sites: cfSites({ token: 'T', accountId: 'A', fetchImpl, log: () => {}, ...(sleep ? { sleep } : {}) }) };
}
const zone = { id: 'z1', name: 'uno.com' };
const f = (path, text, type = 'text/html') => ({ path, bytes: Buffer.from(text), type });
const manifest = (c, id = 'p1', name = 'manifest.json') => JSON.parse(c.objects.get(`sites/${id}/${name}`));
const blobs = (c) => [...c.objects.keys()].filter((k) => k.includes('/f/')).length;

test('publicar: sube solo lo nuevo, el manifiesto va al final, guarda el anterior y borra lo que ya nadie usa', async () => {
  const c = cloud();
  await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v1'), f('a.css', 'css', 'text/css')], fallback404: Buffer.from('404') });
  assert.deepEqual(Object.keys(manifest(c).files).sort(), ['404.html', 'a.css', 'index.html']);
  assert.equal(manifest(c).files['a.css'].t, 'text/css');
  const puts = c.calls.filter((x) => x.startsWith('PUT') && x.includes('/objects/'));
  assert.ok(puts.at(-1).endsWith('sites/p1/manifest.json'), 'el manifiesto es lo último');
  assert.equal(blobs(c), 3);

  const r2 = await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v2'), f('a.css', 'css', 'text/css')], fallback404: Buffer.from('404') });
  assert.equal(r2.uploaded, 1, 'solo index.html cambió');
  assert.notEqual(manifest(c, 'p1', 'manifest.prev.json').files['index.html'].h, manifest(c).files['index.html'].h, 'el anterior es v1');
  assert.equal(blobs(c), 4, 'v1 se queda como versión anterior');

  await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v3'), f('a.css', 'css', 'text/css')], fallback404: Buffer.from('404') });
  assert.equal(blobs(c), 4, 'v1 se borró; quedan v2 (anterior), v3, css y 404');
  await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v3'), f('404.html', 'mio')], fallback404: Buffer.from('404') });
  assert.notEqual(manifest(c).files['404.html'].h, manifest(c, 'p1', 'manifest.prev.json').files['404.html'].h, 'el 404 del sitio gana al genérico');
});

test('P3: con 429 de Cloudflare espera (Retry-After o 2, 4… s) y reintenta; un error que no es 429/5xx no se reintenta', async () => {
  const waits = [];
  const c = cloud({ busy: 3, sleep: async (ms) => { waits.push(ms); } });
  const r = await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v1')], fallback404: Buffer.from('404') });
  assert.equal(r.uploaded, 2);
  assert.equal(blobs(c), 2);
  assert.equal(waits.length, 3);
  assert.ok(waits.every((ms) => ms >= 2000 && ms <= 60000));
  assert.ok(waits.includes(3000), 'respeta Retry-After');
  const never = cloud({ busy: 99, sleep: async () => {} });
  await assert.rejects(never.sites.publish({ projectId: 'p1', files: [f('index.html', 'v1')], fallback404: Buffer.from('404') }), /r2 put 429/);
});
test('conectar: raíz + www al servidor de sitios, www redirige; quita registros viejos de Wyrd; un registro ajeno = choque y nada escrito', async () => {
  const c = cloud({ dns: { 'uno.com': [{ id: 'r1', type: 'A', name: 'uno.com', content: '76.76.21.21', comment: SITE_TAG }], 'www.uno.com': [{ id: 'r2', type: 'TXT', name: 'www.uno.com', content: 'x' }] } });
  assert.deepEqual(await c.sites.attachDomain({ projectId: 'p1', domain: 'uno.com', zone }), { primary: 'uno.com' });
  assert.deepEqual(c.domains.map((d) => d.hostname).sort(), ['uno.com', 'www.uno.com']);
  assert.deepEqual(JSON.parse(c.objects.get('hosts/uno.com.json')), { projectId: 'p1' });
  assert.deepEqual(JSON.parse(c.objects.get('hosts/www.uno.com.json')), { redirect: 'https://uno.com' });
  assert.equal(c.dns['uno.com'].length, 0, 'el A de Vercel que puso Wyrd se quitó');
  assert.equal(c.dns['www.uno.com'].length, 1, 'el TXT ajeno no se toca');

  const other = cloud({ dns: { 'www.uno.com': [{ id: 'x', type: 'CNAME', name: 'www.uno.com', content: 'algo.com' }] } });
  await assert.rejects(other.sites.attachDomain({ projectId: 'p1', domain: 'uno.com', zone }), (e) => e.code === 'DNS_CONFLICT' && e.conflicts.length === 1);
  assert.equal(other.domains.length, 0);
  assert.equal([...other.objects.keys()].length, 0);
  assert.equal(other.dns['www.uno.com'].length, 1);
});

test('conectar falla en Cloudflare → se deshace; quitar el dominio deja todo limpio', async () => {
  const bad = cloud({ attachStatus: 403 });
  await assert.rejects(bad.sites.attachDomain({ projectId: 'p1', domain: 'shop.uno.com', zone }), (e) => e.code === 'CF_DOMAIN_ATTACH_FAILED' && !/Bearer|T\b/.test(e.message));
  assert.equal([...bad.objects.keys()].length, 0);

  const c = cloud();
  await c.sites.attachDomain({ projectId: 'p1', domain: 'shop.uno.com', zone });
  assert.deepEqual(c.domains.map((d) => d.hostname), ['shop.uno.com'], 'un subdominio va solo, sin www');
  await c.sites.detachDomain({ domain: 'shop.uno.com', zone });
  assert.equal(c.domains.length, 0);
  assert.equal([...c.objects.keys()].length, 0);
});

test('CF3 borrar el proyecto: suelta sus dominios y borra archivos y manifiestos; otro sitio no se toca', async () => {
  const c = cloud();
  await c.sites.attachDomain({ projectId: 'p1', domain: 'uno.com', zone });
  await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v1')], fallback404: Buffer.from('404') });
  await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v2')], fallback404: Buffer.from('404') });
  await c.sites.publish({ projectId: 'p2', files: [f('index.html', 'otro')], fallback404: Buffer.from('404') });
  await c.sites.removeSite({ projectId: 'p1', domains: [{ domain: 'uno.com', zone }] });
  assert.equal(c.domains.length, 0);
  assert.deepEqual([...c.objects.keys()].filter((k) => !k.startsWith('sites/p2/')), []);
  assert.ok(c.objects.has('sites/p2/manifest.json'));
  await c.sites.removeSite({ projectId: 'nunca-publicado' });   // sin nada que borrar: no lanza
});

test('B-4 volver a la publicación anterior: intercambia manifiestos (se puede regresar); sin anterior no toca nada', async () => {
  const c = cloud();
  await assert.rejects(c.sites.rollback({ projectId: 'p1' }), (e) => e.code === 'NO_PREVIOUS');
  await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v1')], fallback404: Buffer.from('404') });
  await assert.rejects(c.sites.rollback({ projectId: 'p1' }), (e) => e.code === 'NO_PREVIOUS');   // solo una publicación
  await c.sites.publish({ projectId: 'p1', files: [f('index.html', 'v2')], fallback404: Buffer.from('404') });
  const v2 = manifest(c).files['index.html'].h;
  const v1 = manifest(c, 'p1', 'manifest.prev.json').files['index.html'].h;
  await c.sites.rollback({ projectId: 'p1' });
  assert.equal(manifest(c).files['index.html'].h, v1);
  assert.equal(manifest(c, 'p1', 'manifest.prev.json').files['index.html'].h, v2);
  assert.ok(c.objects.has(`sites/p1/f/${v1}`) && c.objects.has(`sites/p1/f/${v2}`), 'los archivos de las dos siguen ahí');
  await c.sites.rollback({ projectId: 'p1' });
  assert.equal(manifest(c).files['index.html'].h, v2, 'y se puede regresar');
});
