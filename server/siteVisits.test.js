import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visitTag, injectVisitTag, parseVisit, sourceOf } from './siteVisits.js';
import { deployStaticSite } from './staticPublish.js';

// B7a (2026-11-27): contador de visitas. Lo que importa: el script es chico y apunta a Wyrd, entra SOLO en los .html publicados,
// y el aviso solo cuenta lo que debe (sin robots ni páginas raras).
const ID = '11111111-2222-3333-4444-555555555555';
const MOBILE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Safari/604.1';
const DESK = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36';

test('el script pesa menos de 1 KB, no usa cookies y va antes del último </body>', () => {
  const tag = visitTag(ID, 'https://nebustudio.app/');
  assert.ok(tag.length < 1024);
  assert.ok(tag.includes(`"https://nebustudio.app/api/public/site/${ID}/visit"`));
  assert.equal(/cookie/i.test(tag), false);
  assert.equal(injectVisitTag('<html><body><p>a</p></body></html>', 'X'), '<html><body><p>a</p>X</body></html>');
  assert.equal(injectVisitTag('<p>sin body</p>', 'X'), '<p>sin body</p>X');
});

test('parseVisit: página, origen y dispositivo; robots y avisos malos no cuentan', () => {
  assert.deepEqual(parseVisit(JSON.stringify({ p: '/menu/index.html', r: 'www.google.com', n: 1 }), MOBILE), { path: '/menu/', source: 'search', device: 'mobile', isNew: true });
  assert.deepEqual(parseVisit({ p: '/', r: '@', n: 0 }, DESK), { path: '/', source: 'internal', device: 'desktop', isNew: false });
  assert.equal(parseVisit('{"p":"/"}', 'Googlebot/2.1'), null);
  assert.equal(parseVisit('no es json', DESK), null);
  assert.equal(parseVisit({ p: 'https://otro.com/' }, DESK), null);
  assert.equal(parseVisit({ p: `/${'a'.repeat(250)}` }, DESK), null);
  assert.deepEqual(['', 'l.instagram.com', 't.co', 'blog.amigo.mx', 'bing.com'].map(sourceOf), ['direct', 'social', 'social', 'other', 'search']);
});

test('publicar con contador: entra en cada .html y en nada más; sin contador el sitio va tal cual', async () => {
  const site = { 'index.html': Buffer.from('<body>i</body>'), 'b/p.html': Buffer.from('<body>p</body>'), 'app.js': Buffer.from('1') };
  const rows = Object.keys(site).map((path) => ({ path, content_type: path.endsWith('.js') ? 'text/javascript' : 'text/html', stored_in: 'files' }));
  const publish = async (visitTag) => {
    const sent = {};
    const fetchImpl = async (url, init = {}) => {
      const p = new URL(url).pathname;
      if (p === '/v2/files') { sent[init.headers['x-vercel-digest']] = init.body.toString('utf8'); return { ok: true, json: async () => ({}) }; }
      if (p === '/v13/deployments') return { ok: true, json: async () => ({ id: 'd' }) };
      return { ok: true, json: async () => ({ readyState: 'READY', url: 'x.vercel.app' }) };
    };
    const r = await deployStaticSite({ projectId: ID, rows, readBytes: async (x) => site[x.path], vercel: { token: 'T', apiUrl: (p) => `https://v.test${p}`, fetchImpl }, sleep: async () => {}, visitTag });
    assert.equal(r.ok, true);
    return Object.values(sent);
  };
  const on = await publish('<i>V</i>');
  assert.ok(on.includes('<body>i<i>V</i></body>') && on.includes('<body>p<i>V</i></body>') && on.includes('1'));
  assert.equal(site['index.html'].toString(), '<body>i</body>');   // lo guardado no cambia
  const off = await publish(null);
  assert.ok(off.includes('<body>i</body>') && !off.some((t) => t.includes('<i>V</i>')));
});
