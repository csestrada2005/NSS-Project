import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROTECTED_PREFIXES, classify, expectedPhrase, listWyrdProjects, runCleanup } from './vercelCleanup.js';

// Limpieza de Vercel (2026-11-11): lo que NUNCA debe borrarse y que borrar exige la frase exacta. Una Vercel falsa registra cada llamada.
const uuid = (p) => `${p}-1111-4222-8333-444455556666`;
const proj = (id, name) => ({ id, name, createdAt: 1_762_800_000_000, updatedAt: 1_762_800_000_000 });
const P = {
  a: proj('prj_a', `nebu-${uuid('aaaaaaaa')}`),
  b: proj('prj_b', `nebu-${uuid('bbbbbbbb')}`),
  c: proj('prj_c', `nebu-${uuid('cccccccc')}`),
  control: proj('prj_ctl', `nebu-${uuid('bf056358')}`),           // «intocable»
  fixture: proj('prj_fx', `nebu-${uuid('087ddaf3')}`),
  conDominio: proj('prj_dom', `nebu-${uuid('dddddddd')}`),
  landing: proj('prj_land', 'nebu-landing'),                         // del equipo, no de Wyrd
  otro: proj('prj_otro', 'mi-tienda'),
};
const DOMAINS = {
  prj_a: ['nebu-a.vercel.app'], prj_b: [], prj_c: ['nebu-c.vercel.app'], prj_ctl: ['nebu-ctl.vercel.app'], prj_fx: [],
  prj_dom: ['nebu-d.vercel.app', 'mi-sitio.com'], prj_land: ['landing.com'], prj_otro: [],
};

function world({ failDelete = [] } = {}) {
  const calls = [];
  const pages = [[P.a, P.landing, P.control, P.conDominio], [P.b, P.fixture, P.otro, P.c]];   // dos páginas: la paginación se sigue
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, team: u.searchParams.get('teamId'), auth: init.headers?.Authorization });
    if (u.pathname === '/v9/projects' && !init.method) {
      const from = u.searchParams.get('from');
      return { ok: true, status: 200, json: async () => ({ projects: from ? pages[1] : pages[0], pagination: { next: from ? null : 1234 } }) };
    }
    const m = /^\/v9\/projects\/([^/]+)(\/domains)?$/.exec(u.pathname);
    if (m && m[2]) return { ok: true, status: 200, json: async () => ({ domains: (DOMAINS[m[1]] ?? []).map((name) => ({ name })) }) };
    if (m && init.method === 'DELETE') return failDelete.includes(m[1]) ? { ok: false, status: 500 } : { ok: true, status: 204 };
    throw new Error(`llamada inesperada ${init.method ?? 'GET'} ${u.pathname}`);
  };
  return { calls, fetchImpl, deletes: () => calls.filter((c) => c.method === 'DELETE').map((c) => c.path.split('/').pop()) };
}
const run = (w, extra = {}) => { const log = []; return runCleanup({ token: 'T0K3N', teamId: 'team_x', fetchImpl: w.fetchImpl, log: (l) => log.push(l), ...extra }).then((r) => ({ r, log })); };

test('solo se consideran proyectos nebu-<uuid completo>; sigue la paginación', async () => {
  const w = world();
  const list = await listWyrdProjects({ token: 'T', teamId: 'team_x', fetchImpl: w.fetchImpl });
  assert.deepEqual(list.map((p) => p.id).sort(), ['prj_a', 'prj_b', 'prj_c', 'prj_ctl', 'prj_dom', 'prj_fx']);   // sin la landing ni mi-tienda
});

test('classify: fixtures (incluido el control), dominio propio y nombres ajenos se conservan', () => {
  assert.equal(classify(P.a, ['nebu-a.vercel.app']).action, 'delete');
  assert.equal(classify(P.b, []).action, 'delete');
  for (const prefix of PROTECTED_PREFIXES) assert.equal(classify(proj('x', `nebu-${uuid(prefix)}`), []).action, 'keep', prefix);
  assert.match(classify(P.control, []).reason, /fixture/);
  assert.match(classify(P.conDominio, ['nebu-d.vercel.app', 'mi-sitio.com']).reason, /mi-sitio\.com/);
  assert.equal(classify(P.landing, []).action, 'keep');
  assert.equal(classify(proj('x', `nebu-${uuid('AAAAAAAA')}`), []).action, 'keep');            // ni mayúsculas ni formas raras
});

test('sin --confirm SOLO LISTA: cero borrados y dice la frase exacta con el número', async () => {
  const w = world();
  const { r, log } = await run(w);
  assert.deepEqual([r.listed, r.deletable, r.deleted.length, r.blocked], [6, 3, 0, 'sin frase']);
  assert.deepEqual(w.deletes(), []);
  const text = log.join('\n');
  assert.match(text, /se borrarían: 3 · se conservan: 3/);
  assert.ok(text.includes(`--confirm "${expectedPhrase(3)}"`));
  assert.match(text, /CONSERVAR.*bf056358|CONSERVAR.*fixture protegido/);
  assert.equal(text.includes('T0K3N'), false);                                                // nunca imprime la llave
});

test('frase equivocada (otro número, minúsculas, vacía): no borra nada', async () => {
  for (const confirm of ['BORRAR 4 PROYECTOS', 'borrar 3 proyectos', 'BORRAR 3', '']) {
    const w = world();
    const { r } = await run(w, { confirm });
    assert.equal(r.blocked, 'frase distinta', JSON.stringify(confirm));
    assert.deepEqual(w.deletes(), []);
  }
});

test('con la frase exacta borra SOLO los 3 sin dominio y nunca fixtures, dominio propio ni ajenos', async () => {
  const w = world();
  const { r } = await run(w, { confirm: expectedPhrase(3) });
  assert.deepEqual(w.deletes().sort(), ['prj_a', 'prj_b', 'prj_c']);
  assert.deepEqual(r.deleted.length, 3);
  for (const id of ['prj_ctl', 'prj_fx', 'prj_dom', 'prj_land', 'prj_otro']) assert.equal(w.deletes().includes(id), false, id);
  assert.ok(w.calls.filter((c) => c.method === 'DELETE').every((c) => c.team === 'team_x' && c.auth === 'Bearer T0K3N'));
});

test('si un borrado falla sigue con los demás y lo reporta', async () => {
  const w = world({ failDelete: ['prj_b'] });
  const { r, log } = await run(w, { confirm: expectedPhrase(3) });
  assert.deepEqual(r.failed.length, 1);
  assert.equal(r.deleted.length, 2);
  assert.match(log.join('\n'), /FALLÓ nebu-bbbbbbbb.*500/);
});

test('sin nada que borrar no pide frase y no llama a DELETE', async () => {
  const w = world();
  const empty = { ...w, fetchImpl: async (url, init) => (new URL(url).pathname === '/v9/projects' ? { ok: true, status: 200, json: async () => ({ projects: [P.control, P.landing], pagination: { next: null } }) } : w.fetchImpl(url, init)) };
  const { r, log } = await run(empty, { confirm: expectedPhrase(0) });
  assert.deepEqual([r.deletable, r.deleted.length], [0, 0]);
  assert.match(log.join('\n'), /Nada que borrar/);
});
