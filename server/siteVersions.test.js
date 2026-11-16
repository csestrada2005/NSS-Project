import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Readable } from 'node:stream';
import express from 'express';
import { makeFrozenSource, registerSiteVersions } from './siteVersions.js';
import { createSitePreview } from './sitePreview.js';

// CL-1 (2026-11-13): congelar el sitio «para el cliente». Repositorio y almacén EN MEMORIA; lo delicado: ruta exacta, manifest,
// que editar después no cambie la copia, que la anterior se retire solo cuando la nueva ya está lista, y que el dueño ajeno no pueda.
const VID = /^versions\/([0-9a-f-]{36})\/(.+)$/;

function world({ owner = 'u1', kind = 'static', failOn = null } = {}) {
  const s = {
    project: { id: 'p1', user_id: owner, kind },
    text: new Map([['index.html', '<html>v1</html>'], ['js/app.js', 'console.log(1)'], ['manifest.json', '{"name":"sitio"}']]),
    bucket: new Map([['p1/assets/m.glb', Buffer.from('GLB-BYTES')], ['p1/img/logo.png', Buffer.from('PNG')]]),   // llave completa → bytes
    site: [
      { path: 'index.html', size_bytes: 15, content_type: 'text/html', stored_in: 'files' },
      { path: 'js/app.js', size_bytes: 14, content_type: 'text/javascript', stored_in: 'files' },
      { path: 'manifest.json', size_bytes: 15, content_type: 'application/json', stored_in: 'files' },
      { path: 'assets/m.glb', size_bytes: 9, content_type: 'model/gltf-binary', stored_in: 'bucket' },
      { path: 'img/logo.png', size_bytes: 3, content_type: 'image/png', stored_in: 'bucket' },
    ],
    hosts: new Map(), events: [], failOn,
  };
  const repo = {
    async getProject(id) { return id === 'p1' ? s.project : null; },
    async listSiteFiles() { return s.site.map((f) => ({ ...f })); },
    async readText(_p, path) { return s.text.get(path) ?? null; },
    async copyBinary(pid, path, vid) {
      if (s.failOn === path) throw new Error('boom');
      s.bucket.set(`versions/${vid}/${path}`, s.bucket.get(`${pid}/${path}`));
      s.events.push(`copy ${path}`);
    },
    async putObject(vid, path, buf) { s.bucket.set(`versions/${vid}/${path}`, buf); s.events.push(`put ${path}`); },
    async putManifest(vid, m) { if (s.slow) await new Promise((r) => setTimeout(r, 80)); s.bucket.set(`versions/${vid}.json`, Buffer.from(JSON.stringify(m))); s.events.push('manifest'); },
    async getManifest(vid) { const b = s.bucket.get(`versions/${vid}.json`); return b ? JSON.parse(b.toString()) : null; },
    async removeVersion(vid, paths) {
      for (const p of paths) s.bucket.delete(`versions/${vid}/${p}`);
      s.bucket.delete(`versions/${vid}.json`);
      s.events.push(`remove ${vid.slice(0, 4)}`);
    },
    async liveClientHost(pid) { return [...s.hosts.values()].find((h) => h.project_id === pid && h.kind === 'client' && !h.revoked_at) ?? null; },
    async getHost(t) { return s.hosts.get(t) ?? null; },
    async revokeHost(t) { s.hosts.get(t).revoked_at = 'now'; s.events.push('revoke'); },
    async unrevokeHost(t) { s.hosts.get(t).revoked_at = null; },
    async insertHost(t, pid, vid) {
      if (s.failInsert) throw new Error('insert boom');
      s.hosts.set(t, { token: t, project_id: pid, kind: 'client', version_id: vid, revoked_at: null });
      s.events.push('insert');
    },
  };
  return { s, repo };
}

async function start({ enabled = true, ...opts } = {}) {
  const w = world(opts);
  const app = express();
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  registerSiteVersions(app, {
    repo: () => w.repo,
    enabled: () => enabled,
    previewHost: () => 'preview.test',
    requireOwner: async (req, res, id) => {
      if (id !== 'p1') { res.status(404).json({ error: 'Project not found' }); return false; }
      if (req.userId !== w.s.project.user_id) { res.status(403).json({ error: 'Forbidden' }); return false; }
      return true;
    },
  });
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const call = (method, path, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end();
  });
  return { ...w, call, freeze: (h) => call('POST', '/api/projects/p1/client-version', h), close: () => server.close() };
}

const versionKeys = (s) => [...s.bucket.keys()].filter((k) => k.startsWith('versions/'));

test('congela texto y binarios con la ruta exacta y un manifest correcto (un manifest.json del sitio no choca con el nuestro)', async () => {
  const w = await start();
  const r = await w.freeze();
  assert.equal(r.status, 200);
  assert.match(r.body.token, /^[a-z2-7]{26}$/);
  const host = w.s.hosts.get(r.body.token);
  assert.equal(host.kind, 'client');
  const vid = host.version_id;
  for (const p of ['index.html', 'js/app.js', 'manifest.json', 'assets/m.glb', 'img/logo.png']) assert.ok(w.s.bucket.has(`versions/${vid}/${p}`), p);
  assert.equal(w.s.bucket.get(`versions/${vid}/manifest.json`).toString(), '{"name":"sitio"}');   // el del sitio, intacto
  const m = JSON.parse(w.s.bucket.get(`versions/${vid}.json`).toString());
  assert.equal(m.files.length, 5);
  assert.deepEqual(m.files.find((f) => f.path === 'assets/m.glb'), { path: 'assets/m.glb', content_type: 'model/gltf-binary', size_bytes: 9 });
  w.close();
});

test('A5: la copia del cliente deja fuera los .md y conserva los .txt', async () => {
  const w = await start();
  w.s.text.set('NOTAS.md', 'interno'); w.s.text.set('robots.txt', 'User-agent: *');
  w.s.site.push({ path: 'NOTAS.md', size_bytes: 7, content_type: 'text/markdown', stored_in: 'files' }, { path: 'robots.txt', size_bytes: 13, content_type: 'text/plain', stored_in: 'files' });
  const vid = w.s.hosts.get((await w.freeze()).body.token).version_id;
  assert.equal(w.s.bucket.has(`versions/${vid}/NOTAS.md`), false);
  assert.ok(w.s.bucket.has(`versions/${vid}/robots.txt`));
  assert.equal(JSON.parse(w.s.bucket.get(`versions/${vid}.json`).toString()).files.some((f) => f.path === 'NOTAS.md'), false);
  w.close();
});

test('editar el sitio después NO cambia la copia congelada', async () => {
  const w = await start();
  const { body } = await w.freeze();
  w.s.text.set('index.html', '<html>v2 EDITADO</html>');
  const vid = w.s.hosts.get(body.token).version_id;
  assert.equal(w.s.bucket.get(`versions/${vid}/index.html`).toString(), '<html>v1</html>');
  w.close();
});

test('republicar: la nueva queda lista ANTES de revocar la anterior, y la vieja se borra al final', async () => {
  const w = await start();
  const a = (await w.freeze()).body.token;
  const vidA = w.s.hosts.get(a).version_id;
  w.s.events.length = 0;
  const b = (await w.freeze()).body.token;
  assert.notEqual(a, b);
  assert.ok(w.s.hosts.get(a).revoked_at);
  assert.equal(w.s.hosts.get(b).revoked_at, null);
  const ev = w.s.events;
  assert.ok(ev.indexOf('manifest') < ev.indexOf('revoke'), 'el manifest nuevo existe antes de revocar');
  assert.ok(ev.indexOf('insert') < ev.indexOf(`remove ${vidA.slice(0, 4)}`), 'la vieja se borra después de insertar la nueva');
  assert.equal(versionKeys(w.s).filter((k) => k.includes(vidA)).length, 0);
  assert.equal([...w.s.hosts.values()].filter((h) => !h.revoked_at).length, 1);
  w.close();
});

test('un fallo a media copia no deja fila viva ni archivos sueltos, y no toca la copia anterior', async () => {
  const w = await start();
  const a = (await w.freeze()).body.token;
  const before = versionKeys(w.s).length;
  w.s.failOn = 'img/logo.png';
  const r = await w.freeze();
  assert.equal(r.status, 502);
  assert.equal(w.s.hosts.get(a).revoked_at, null);
  assert.equal(w.s.hosts.size, 1);
  assert.equal(versionKeys(w.s).length, before);
  w.close();
});

test('si no se puede insertar la fila nueva, la anterior vuelve a vivir y la copia nueva se borra', async () => {
  const w = await start();
  const a = (await w.freeze()).body.token;
  const before = versionKeys(w.s).length;
  w.s.failInsert = true;
  assert.equal((await w.freeze()).status, 502);
  assert.equal(w.s.hosts.get(a).revoked_at, null);
  assert.equal(versionKeys(w.s).length, before);
  w.close();
});

test('un dueño ajeno no congela ni borra; la bandera apagada responde 404', async () => {
  const w = await start();
  const mine = (await w.freeze()).body.token;
  assert.equal((await w.freeze({ 'x-user': 'intruso' })).status, 403);
  assert.equal((await w.call('DELETE', `/api/projects/p1/client-version/${mine}`, { 'x-user': 'intruso' })).status, 403);
  assert.equal(w.s.hosts.get(mine).revoked_at, null);
  w.close();
  const off = await start({ enabled: false });
  assert.equal((await off.freeze()).status, 404);
  assert.equal((await off.call('DELETE', `/api/projects/p1/client-version/${'a'.repeat(26)}`)).status, 404);
  assert.equal(off.s.hosts.size, 0);
  off.close();
});

test('solo un proyecto static se congela', async () => {
  const w = await start({ kind: 'generated' });
  assert.equal((await w.freeze()).status, 409);
  assert.equal(w.s.hosts.size, 0);
  w.close();
});

test('DELETE revoca y borra los archivos de esa copia; es idempotente y no borra la de otro proyecto', async () => {
  const w = await start();
  const t = (await w.freeze()).body.token;
  assert.equal((await w.call('DELETE', `/api/projects/p1/client-version/${t}`)).status, 200);
  assert.ok(w.s.hosts.get(t).revoked_at);
  assert.equal(versionKeys(w.s).length, 0);
  assert.equal((await w.call('DELETE', `/api/projects/p1/client-version/${t}`)).status, 200);
  assert.equal((await w.call('DELETE', `/api/projects/p1/client-version/${'b'.repeat(26)}`)).status, 404);
  w.close();
});

test('una congelación a la vez por proyecto', async () => {
  const w = await start();
  w.s.slow = true;                                              // que la primera siga trabajando cuando llegue la segunda
  const [x, y] = await Promise.all([w.freeze(), w.freeze()]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  w.close();
});

test('la config avisa la bandera y el host de vista previa', async () => {
  const w = await start();
  assert.deepEqual((await w.call('GET', '/api/static-client-version/config')).body, { enabled: true, previewHost: 'preview.test' });
  w.close();
});

// ---- Servir la copia: sin sonda, con las cabeceras de aislamiento, revocado = 404 ----
async function serve(w, { probe = true } = {}) {
  const store = { openKey: async (key, range) => {
    const b = w.s.bucket.get(key);
    if (!b) return null;
    void range;
    return { status: 200, contentLength: String(b.length), stream: Readable.from([b]) };
  } };
  const frozen = makeFrozenSource(store);
  const sp = createSitePreview({
    env: { PREVIEW_HOST: 'preview.test', APP_URL: 'https://app.wyrd.test' }, log: () => {}, probe: () => probe,
    resolveTarget: async (token) => { const h = w.s.hosts.get(token); return h && !h.revoked_at ? { projectId: h.project_id, versionId: h.version_id, kind: h.kind } : null; },
    makeSource: (t) => frozen(t),
  });
  const app = express();
  app.use(sp.middleware);
  const server = http.createServer(app).listen(0);
  const get = (token, path = '/') => new Promise((resolve, reject) => {
    http.get({ port: server.address().port, path, headers: { host: `${token}.preview.test` } }, (res) => {
      const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c).toString() }));
    }).on('error', reject);
  });
  return { get, close: () => server.close() };
}

test('la copia del cliente se sirve sin sonda, con aislamiento y sin cookies; revocada responde 404', async () => {
  const w = await start();
  const token = (await w.freeze()).body.token;
  const s = await serve(w, { probe: true });                    // la bandera de la sonda ENCENDIDA: aun así no debe entrar
  const html = await s.get(token);
  assert.equal(html.status, 200);
  assert.equal(html.body, '<html>v1</html>');
  assert.ok(!html.body.includes('wyrd-probe'));
  assert.match(html.headers['content-security-policy'], /^sandbox /);
  assert.doesNotMatch(html.headers['content-security-policy'], /allow-same-origin/);
  assert.match(html.headers['x-robots-tag'], /noindex/);
  assert.equal(html.headers['x-content-type-options'], 'nosniff');
  assert.equal(html.headers['set-cookie'], undefined);
  assert.equal((await s.get(token, '/assets/m.glb')).body, 'GLB-BYTES');
  assert.equal((await s.get(token, '/js/app.js')).headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal((await s.get(token, '/no-existe.html')).status, 404);
  await w.call('DELETE', `/api/projects/p1/client-version/${token}`);
  assert.equal((await s.get(token)).status, 404);
  s.close(); w.close();
});
