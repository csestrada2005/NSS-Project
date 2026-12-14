import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { eachLimit, registerStaticReplace, scanConnections } from './staticReplace.js';

// «Reemplazar diseño» (C1): el endpoint con un repositorio EN MEMORIA que imita el almacén real:
// sitio vivo = forge_files (texto) + bucket (binarios) + forge_site_files (filas); zonas incoming/backup = carpetas con manifest.
const CFG = 'window.WYRD_DB = {"url":"https://x.supabase.co","key":"anon"};\n';
const UMD = Buffer.from('/* umd */');

function world({ kind = 'static', owner = 'u1', live = {}, bin = {} } = {}) {
  const s = {
    project: { id: 'p1', user_id: owner, kind },
    text: new Map(Object.entries(live)), bin: new Map(Object.entries(bin).map(([k, v]) => [k, Buffer.from(v)])),
    rows: new Map(), zones: new Map(), failOn: null, putCalls: 0,
  };
  for (const [p, t] of s.text) s.rows.set(p, { path: p, size_bytes: t.length, content_type: 'text/plain', stored_in: 'files' });
  for (const [p, b] of s.bin) s.rows.set(p, { path: p, size_bytes: b.length, content_type: 'image/png', stored_in: 'bucket' });
  const zk = (z, id) => `${z}/${id}`;
  const repo = {
    async getProject(id) { return id === 'p1' ? s.project : null; },
    async listSiteFilesFull() { return [...s.rows.values()]; },
    async listSiteFiles() { return [...s.rows.values()]; },
    async readTexts(_p, paths) { return new Map(paths.filter((p) => s.text.has(p)).map((p) => [p, s.text.get(p)])); },
    async writeTexts(_p, map) { for (const [k, v] of map) s.text.set(k, v); },
    async setSizes(_p, list) { for (const { path, size } of list) s.rows.get(path).size_bytes = size; },
    async readBinary(_p, path) { return s.bin.get(path) ?? null; },
    async putText(_p, path, c) { s.putCalls += 1; if (s.failOn && path === s.failOn) throw new Error('boom'); s.text.set(path, c); },
    async removeText(_p, paths) { paths.forEach((p) => s.text.delete(p)); },
    async putBinary(_p, path, buf) { s.bin.set(path, buf); },
    async removeBinary(_p, paths) { paths.forEach((p) => s.bin.delete(p)); },
    async addSiteFile(row) { s.rows.set(row.path, row); },
    async removeSiteFiles() { s.rows.clear(); },
    async removeSiteFilesByPath(_p, paths) { paths.forEach((p) => s.rows.delete(p)); },
    async getZone(z, id) { return s.zones.get(zk(z, id))?.manifest ?? null; },
    async putZoneManifest(z, id, m) { const e = s.zones.get(zk(z, id)) ?? { files: new Map() }; e.manifest = JSON.parse(JSON.stringify(m)); s.zones.set(zk(z, id), e); },
    async putZoneFile(z, id, path, buf) { const e = s.zones.get(zk(z, id)) ?? { files: new Map() }; e.files.set(path, Buffer.from(buf)); s.zones.set(zk(z, id), e); },
    async readZoneFile(z, id, path) { return s.zones.get(zk(z, id))?.files.get(path) ?? null; },
    async removeZoneFile(z, id, path) { s.zones.get(zk(z, id))?.files.delete(path); },
    async clearZone(z, id) { s.zones.delete(zk(z, id)); },
  };
  return { s, repo };
}

async function start({ enabled = true, kept, busy = new Set(), ...opts } = {}) {
  const w = world(opts);
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use((req, _res, next) => { req.userId = req.headers['x-user'] ?? 'u1'; next(); });
  const logs = [];
  registerStaticReplace(app, {
    repo: () => w.repo, enabled: () => enabled, busy, keptInfo: kept, readUmd: async () => UMD, log: (l) => logs.push(l),
    requireOwner: async (req, res, id) => {
      if (id !== 'p1') { res.status(404).json({ error: 'Project not found' }); return false; }
      if (req.userId !== w.s.project.user_id) { res.status(403).json({ error: 'Forbidden' }); return false; }
      return true;
    },
  });
  const server = http.createServer(app).listen(0);
  const port = server.address().port;
  const call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ port, method, path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const base = '/api/projects/p1/static-replace';
  const api = {
    start: () => call('POST', `${base}/start`),
    put: (path, content, h) => call('POST', `${base}/files`, { path, data: Buffer.from(content).toString('base64') }, h),
    analyze: () => call('POST', `${base}/analyze`),
    apply: () => call('POST', `${base}/apply`),
    restore: () => call('POST', `${base}/restore`),
    status: () => call('GET', `${base}/status`),
    abort: () => call('POST', `${base}/abort`),
  };
  // Aplicar/restaurar corren en segundo plano: se manda el paso y se pregunta por /status hasta que el trabajo deja de estar «running».
  const settle = async (r) => {
    if (r.status !== 202) return { ...r, job: null };
    for (;;) {
      const job = (await api.status()).body.job;
      if (job.state !== 'running') return { ...r, job };
      await new Promise((ok) => setTimeout(ok, 2));
    }
  };
  api.settle = settle;
  api.applied = async () => settle(await api.apply());
  api.restored = async () => settle(await api.restore());
  return { ...w, call, api, logs, busy, close: () => server.close() };
}

const upload = async (w, files) => { await w.api.start(); for (const [p, c] of Object.entries(files)) assert.equal((await w.api.put(p, c)).status, 200, p); };

// Un sitio con residuos reales: base conectada, formulario, IA y una tabla; una foto en el almacén.
const OLD = {
  'index.html': '<html><head></head><body><script>wyrdDb.from("mensajes").insert({a:1}); wyrdAi.call("dudas",{input:"x"});</script></body></html>',
  'sobre.html': '<html><head></head><body>sobre</body></html>',
  'README.md': '# nota',
  'wyrd/config.js': CFG, 'wyrd/db.js': '// helper viejo',
};
const connectedSite = () => ({ live: OLD, bin: { 'img/a.png': 'PNG', 'vendor/supabase.js': 'viejo' } });

test('scanConnections cuenta archivos, tablas y funciones de IA', () => {
  const m = scanConnections(new Map([['a.html', 'wyrdDb.from("t1"); wyrdAuth.google(); fetch("/api/public/site/x/ai/bot")'], ['b.html', "wyrdAi.call('bot'); fetch('/api/public/form/x')"]]));
  assert.equal(m.get('db').files, 1);
  assert.equal(m.get('table:t1').files, 1);
  assert.equal(m.get('auth').files, 1);
  assert.equal(m.get('ai:bot').files, 2);
  assert.equal(m.get('form').files, 1);
});

test('WN7b: un diseño nuevo sin wyrdPay avisa que se pierde el cobro con tarjeta', async () => {
  const w = await start({ live: { 'index.html': '<button>Pagar</button><script>wyrdPay.start({})</script>' } });
  try {
    await upload(w, { 'index.html': '<h1>nuevo</h1>' });
    const rep = (await w.api.analyze()).body;
    assert.deepEqual(rep.lost.map((l) => [l.key, l.label]), [['pay', 'El cobro con tarjeta (wyrdPay)']]);
  } finally { w.close(); }
});

test('informe SIN conexiones: páginas que cambian y nada que perder', async () => {
  const w = await start({ live: { 'index.html': '<h1>a</h1>', 'viejo.html': 'v' } });
  try {
    await upload(w, { 'index.html': '<h1>b</h1>', 'nuevo.html': 'n' });
    const rep = (await w.api.analyze()).body;
    assert.deepEqual(rep.pages, { removed: ['viejo.html'], added: ['nuevo.html'], kept: ['index.html'] });
    assert.deepEqual(rep.lost, []);
    assert.deepEqual(rep.markers, { envio: 0, cuentas: 0, pedido: 0 });
    assert.equal(rep.kept.db, false);
    assert.equal(w.s.text.get('index.html'), '<h1>a</h1>');   // analizar no cambia nada
  } finally { w.close(); }
});

test('informe CON conexiones: lo que se pierde lleva nombre; lo que se conserva viene del servidor; marcas y descartados', async () => {
  const w = await start({ ...connectedSite(), kept: async () => ({ tables: ['mensajes'], ai: ['dudas'], google: true, domain: 'a.com' }) });
  try {
    await upload(w, { 'index.html': '<form></form>\n// WYRD: conectar envío\n// WYRD: conectar cuentas\n// WYRD: conectar pedido', });
    assert.equal((await w.api.put('wyrd/config.js', 'x')).body.code, 'BAD_TYPE');   // reservado: ni entra a la zona de espera
    assert.equal((await w.api.put('vendor/supabase.js', 'y')).body.code, 'BAD_TYPE');
    const rep = (await w.api.analyze()).body;
    assert.deepEqual(rep.lost.map((l) => l.key).sort(), ['ai:dudas', 'db', 'table:mensajes']);
    assert.equal(rep.lost.find((l) => l.key === 'table:mensajes').filesNow, 1);
    assert.deepEqual(rep.kept, { db: true, tables: ['mensajes'], ai: ['dudas'], google: true, domain: 'a.com', preview: true, clientCopy: true });
    assert.deepEqual(rep.markers, { envio: 1, cuentas: 1, pedido: 1 });
    assert.equal(rep.files, 1);
  } finally { w.close(); }
});

test('cambio correcto: todo reemplazado, wyrd/ y vendor/ son los de Wyrd, la base se vuelve a enchufar, respaldo disponible', async () => {
  const w = await start(connectedSite());
  try {
    await upload(w, { 'index.html': '<html><head></head><body>NUEVO</body></html>', 'css/a.css': 'a{}' });
    const r = await w.api.applied();
    assert.deepEqual([r.status, r.job.state, r.job.files], [202, 'ok', 2]);
    assert.ok(!w.s.text.has('sobre.html') && !w.s.text.has('README.md'));                 // nada de lo viejo sobrevive
    assert.ok(!w.s.bin.has('img/a.png'));
    assert.equal(w.s.text.get('wyrd/config.js'), CFG);                                    // la config de Wyrd, no la del ZIP
    assert.ok(w.s.text.get('wyrd/db.js').includes('wyrdDb'));
    assert.deepEqual(w.s.bin.get('vendor/supabase.js'), UMD);                             // la librería de Wyrd
    assert.ok(w.s.text.get('index.html').includes('data-wyrd-db'));                       // etiquetas puestas
    assert.ok(w.s.text.get('index.html').includes('NUEVO'));
    assert.equal(w.s.zones.has('incoming/p1'), false);                                    // zona de espera limpia
    assert.equal((await w.api.status()).body.backup.files, 7);                            // respaldo del sitio viejo (con .md y binarios)
    assert.match(w.logs[0], /^\[static-replace\] project=p1 files_old=7 files_new=2 ms=\d+ result=ok$/);
  } finally { w.close(); }
});

test('sin base conectada el cambio no agrega archivos de Wyrd', async () => {
  const w = await start({ live: { 'index.html': 'a' } });
  try {
    await upload(w, { 'index.html': 'b' });
    assert.equal((await w.api.applied()).job.state, 'ok');
    assert.deepEqual([...w.s.text.keys()], ['index.html']);
    assert.equal(w.s.text.get('index.html'), 'b');
  } finally { w.close(); }
});

test('FALLO a medias: se restaura desde el respaldo y el sitio queda igual que antes', async () => {
  const w = await start(connectedSite());
  try {
    await upload(w, { 'index.html': 'NUEVO', 'otra.html': 'otra' });
    const before = JSON.stringify([...w.s.text].sort());
    w.s.failOn = 'otra.html';                                                             // falla al poner el segundo archivo nuevo
    const r = await w.api.applied();
    w.s.failOn = null;
    assert.deepEqual([r.job.state, r.job.code], ['restored', 'APPLY_FAILED']);
    assert.equal(JSON.stringify([...w.s.text].sort()), before);
    assert.deepEqual(w.s.bin.get('img/a.png'), Buffer.from('PNG'));
    assert.equal(w.s.rows.size, 7);
    assert.match(w.logs[0], /result=restored$/);
    assert.equal(w.busy.size, 0);                                                         // el candado se suelta
  } finally { w.close(); }
});

test('restaurar vuelve al sitio viejo y consume el respaldo', async () => {
  const w = await start(connectedSite());
  try {
    await upload(w, { 'index.html': 'NUEVO' });
    await w.api.applied();
    assert.equal(w.s.text.get('index.html').includes('NUEVO'), true);
    const r = await w.api.restored();
    assert.deepEqual([r.status, r.job.state], [202, 'ok']);
    assert.ok(w.s.text.get('index.html').includes('wyrdDb.from("mensajes")') && !w.s.text.get('index.html').includes('NUEVO'));
    assert.ok(w.s.text.get('sobre.html') && w.s.text.get('README.md') && w.s.bin.has('img/a.png'));
    assert.equal((await w.api.status()).body.backup, null);
    assert.equal((await w.api.restore()).body.code, 'NO_BACKUP');
  } finally { w.close(); }
});

test('rechazos: ZIP sin index.html, con package.json, sin subida; proyecto generated; no dueño; función apagada', async () => {
  const w = await start({ live: { 'index.html': 'a' } });
  try {
    await w.api.start();
    assert.equal((await w.api.put('package.json', '{}')).body.code, 'PACKAGE_JSON');
    assert.equal((await w.api.put('../x.js', 'a')).body.code, 'BAD_PATH');
    assert.equal((await w.api.put('a.css', 'a')).status, 200);
    assert.equal((await w.api.put('a.css', 'b')).body.code, 'DUPLICATE');
    assert.equal((await w.api.apply()).body.code, 'NO_INDEX');
    assert.equal(w.s.text.get('index.html'), 'a');                                        // el sitio vivo no cambió
    await w.api.abort();
    assert.equal((await w.api.apply()).body.code, 'NO_UPLOAD');
    assert.equal(w.s.zones.size, 0);
  } finally { w.close(); }
  const gen = await start({ kind: 'generated' });
  try { assert.equal((await gen.api.start()).body.code, 'NOT_STATIC'); } finally { gen.close(); }
  const other = await start({ live: { 'index.html': 'a' } });
  try { assert.equal((await other.call('POST', '/api/projects/p1/static-replace/start', undefined, { 'x-user': 'u2' })).status, 403); } finally { other.close(); }
  const off = await start({ enabled: false });
  try { assert.equal((await off.api.start()).status, 404); } finally { off.close(); }
});

test('una edición del chat en curso rechaza el cambio sin tocar nada; el reemplazo en curso rechaza a un segundo', async () => {
  const w = await start({ live: { 'index.html': 'a' } });
  try {
    await upload(w, { 'index.html': 'b' });
    w.busy.add('p1');                                                                     // el chat está editando
    const r = await w.api.apply();
    assert.deepEqual([r.status, r.body.code], [409, 'EDIT_IN_PROGRESS']);
    assert.equal(w.s.text.get('index.html'), 'a');
    w.busy.delete('p1');
    const [a, b] = await Promise.all([w.api.apply(), w.api.apply()]);
    assert.deepEqual([a.status, b.status].sort(), [202, 409]);
    assert.equal((await w.api.settle(a.status === 202 ? a : b)).job.state, 'ok');
    assert.equal(w.s.text.get('index.html'), 'b');
  } finally { w.close(); }
});

test('una subida a medias se descarta al empezar otra, sin tocar el sitio vivo', async () => {
  const w = await start({ live: { 'index.html': 'a' } });
  try {
    await upload(w, { 'index.html': 'viejo-zip', 'x.css': 'x' });
    await upload(w, { 'index.html': 'segundo-zip' });
    assert.equal((await w.api.analyze()).body.files, 1);
    assert.equal(w.s.text.get('index.html'), 'a');
  } finally { w.close(); }
});

// E3: las «Notas de Wyrd» sobreviven al cambio de diseño.
const NOTES_OLD = '# Del viejo\nregla vieja del diseñador\n\n## Notas de Wyrd\n- 2026-11-01: precios con MXN\n';
test('E3: las Notas de Wyrd pasan al NOTAS.md nuevo (con o sin NOTAS.md en el ZIP); el respaldo conserva el viejo', async () => {
  const w = await start({ live: { 'index.html': 'a', 'NOTAS.md': NOTES_OLD } });
  try {
    await upload(w, { 'index.html': 'b', 'NOTAS.md': '# Del nuevo\n' });
    assert.equal((await w.api.applied()).job.state, 'ok');
    assert.equal(w.s.text.get('NOTAS.md'), '# Del nuevo\n\n## Notas de Wyrd\n- 2026-11-01: precios con MXN\n');
    assert.equal(w.s.rows.get('NOTAS.md').size_bytes, Buffer.byteLength(w.s.text.get('NOTAS.md')));
    assert.equal((await w.api.restored()).job.state, 'ok');
    assert.equal(w.s.text.get('NOTAS.md'), NOTES_OLD);
  } finally { w.close(); }
  const w2 = await start({ live: { 'index.html': 'a', 'NOTAS.md': NOTES_OLD } });
  try {
    await upload(w2, { 'index.html': 'b' });
    assert.equal((await w2.api.applied()).job.state, 'ok');
    assert.equal(w2.s.text.get('NOTAS.md'), '## Notas de Wyrd\n- 2026-11-01: precios con MXN\n');
    assert.equal(w2.s.rows.get('NOTAS.md').stored_in, 'files');
  } finally { w2.close(); }
});

test('E3: un sitio viejo sin Notas de Wyrd no agrega ningún NOTAS.md', async () => {
  const w = await start({ live: { 'index.html': 'a', 'NOTAS.md': '# solo del diseñador\n' } });
  try {
    await upload(w, { 'index.html': 'b' });
    assert.equal((await w.api.applied()).job.state, 'ok');
    assert.equal(w.s.text.has('NOTAS.md'), false);
  } finally { w.close(); }
});

test('SUBIDA: 12 archivos a la vez quedan todos en la lista; el mismo archivo dos veces a la vez entra una sola vez', async () => {
  const w = await start({ live: { 'index.html': 'a' } });
  const { getZone, putZoneManifest } = w.repo;
  const nap = () => new Promise((ok) => setTimeout(ok, 5));
  w.repo.getZone = async (...a) => { await nap(); return getZone(...a); };                        // almacén lento: así dos anotaciones se cruzarían
  w.repo.putZoneManifest = async (...a) => { await nap(); return putZoneManifest(...a); };
  try {
    await w.api.start();
    const names = ['index.html', ...Array.from({ length: 11 }, (_, i) => `f${i}.css`)];
    const res = await Promise.all(names.map((p) => w.api.put(p, `/* ${p} */`)));
    assert.deepEqual(res.map((r) => r.status), names.map(() => 200));
    assert.equal((await getZone('incoming', 'p1')).files.length, 12);
    const dup = await Promise.all([w.api.put('otra.css', 'x'), w.api.put('otra.css', 'x')]);
    assert.deepEqual(dup.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await getZone('incoming', 'p1')).files.filter((f) => f.path === 'otra.css').length, 1);
    assert.equal(w.s.zones.get('incoming/p1').files.has('otra.css'), true);               // el DUPLICATE no borra el archivo bueno
    assert.equal((await w.api.analyze()).body.files, 13);
  } finally { w.close(); }
});

// 2026-12-15: aplicar un sitio de 1 651 archivos tardó >10 min, el navegador cortó y el servidor se cayó a la mitad (sitio sin CSS).
test('SEGUNDO PLANO: aplicar contesta 202 de inmediato, /status da el avance y el sitio no cambia hasta que se escribe', async () => {
  const w = await start({ live: { 'index.html': 'a' } });
  let open;
  const gate = new Promise((ok) => { open = ok; });
  const { putText } = w.repo;
  w.repo.putText = async (...a) => { await gate; return putText(...a); };
  try {
    await upload(w, { 'index.html': 'b', 'x.css': 'x' });
    const r = await w.api.apply();
    assert.deepEqual([r.status, r.body], [202, { started: true, total: 2 }]);
    const mid = (await w.api.status()).body;
    assert.deepEqual([mid.job.state, mid.job.done, mid.job.total, mid.backup.pending], ['running', 0, 2, true]);
    assert.equal((await w.api.start()).body.code, 'BUSY');                                // la zona de espera no se toca mientras corre
    open();
    const end = await w.api.settle(r);
    assert.deepEqual([end.job.state, end.job.done], ['ok', 2]);
    assert.equal((await w.api.status()).body.backup.pending, false);
    assert.equal(w.s.text.get('index.html'), 'b');
    assert.equal(w.busy.size, 0);
  } finally { open(); w.close(); }
});

test('CAMBIO A MEDIAS (servidor caído): aplicar otro ZIP conserva el respaldo bueno y lee de él la base y las notas', async () => {
  const w = await start({ ...connectedSite(), live: { ...OLD, 'NOTAS.md': NOTES_OLD } });
  try {
    await upload(w, { 'index.html': '<html><head></head><body>PRIMERO</body></html>' });
    await w.api.applied();
    // Simula la caída: el respaldo (diseño viejo) quedó «pending» y el sitio vivo a medias, sin config ni notas.
    const b = await w.repo.getZone('backup', 'p1');
    await w.repo.putZoneManifest('backup', 'p1', { ...b, pending: true });
    for (const p of ['wyrd/config.js', 'NOTAS.md']) { w.s.text.delete(p); w.s.rows.delete(p); }
    await upload(w, { 'index.html': '<html><head></head><body>SEGUNDO</body></html>' });
    const r = await w.api.applied();
    assert.equal(r.job.state, 'ok');
    assert.ok(w.s.text.get('index.html').includes('SEGUNDO'));
    assert.equal(w.s.text.get('wyrd/config.js'), CFG);                                    // la base, leída del respaldo
    assert.ok(w.s.text.get('NOTAS.md').includes('precios con MXN'));                      // las notas, leídas del respaldo
    const st = (await w.api.status()).body.backup;
    assert.deepEqual([st.files, st.pending], [8, false]);                                 // el respaldo sigue siendo el viejo
    assert.ok((await w.repo.readZoneFile('backup', 'p1', 'index.html')).toString().includes('wyrdDb.from("mensajes")'));
    assert.match(w.logs.at(-1), /result=ok backup=kept$/);
  } finally { w.close(); }
});

test('restaurar que falla conserva el respaldo y lo deja «pending»: un aplicar después no lo pisa', async () => {
  const w = await start(connectedSite());
  try {
    await upload(w, { 'index.html': 'NUEVO' });
    await w.api.applied();
    w.s.failOn = 'sobre.html';
    const r = await w.api.restored();
    w.s.failOn = null;
    assert.deepEqual([r.job.state, r.job.code], ['failed', 'RESTORE_FAILED']);
    assert.deepEqual([(await w.api.status()).body.backup.files, (await w.api.status()).body.backup.pending], [7, true]);
    assert.equal(w.busy.size, 0);
  } finally { w.close(); }
});

test('eachLimit: N a la vez; si uno falla no empieza más, espera a los que iban y lanza', async () => {
  let live = 0, peak = 0;
  const seen = [];
  await assert.rejects(eachLimit([1, 2, 3, 4, 5, 6, 7, 8], async (n) => {
    live += 1; peak = Math.max(peak, live);
    await new Promise((ok) => setTimeout(ok, n === 2 ? 1 : 10));
    seen.push(n); live -= 1;
    if (n === 2) throw new Error('x');
  }, 3), /x/);
  assert.equal(peak, 3);
  assert.equal(live, 0);                                                                  // nadie sigue escribiendo después del error
  assert.deepEqual(seen.sort(), [1, 2, 3]);
});
