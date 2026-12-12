import test from 'node:test';
import assert from 'node:assert/strict';
import { healthOrigins, pagesToCheck, usedServices, checkSite, shouldNotify, runOne } from './siteHealth.js';

const res = (status, location) => ({ status, headers: { get: (h) => (h === 'location' ? location ?? null : null) }, body: null });
const io = (map = {}, extra = {}) => {
  const asked = [];
  return { asked, fetchImpl: async (url) => { asked.push(url); const r = map[url]; if (r instanceof Error) throw r; return r ?? res(200); }, certDays: async () => 60, dbStatus: async () => 'ACTIVE_HEALTHY', ...extra };
};
const site = ({ project, ...over } = {}) => ({ project: { id: 'p1', user_id: 'u1', name: 'Prueba', deployment_url: 'https://nebu-p1.vercel.app', supabase_project_ref: null, ...project },
  domains: [], paths: ['index.html'], code: '', hasDest: false, googleOn: false, aiNames: [], ...over });

test('orígenes: dominio activo sin www primero, dirección guardada sin repetir, solo https', () => {
  assert.deepEqual(healthOrigins('https://ejemplo.com', ['www.ejemplo.com']), ['https://ejemplo.com']);
  assert.deepEqual(healthOrigins('nebu-x.vercel.app', []), ['https://nebu-x.vercel.app']);
  assert.deepEqual(healthOrigins('http://a.com', []), []);
});

test('páginas: sin inicio ni 404, máximo 20', () => {
  const paths = ['index.html', '404.html', 'a.css', ...Array.from({ length: 25 }, (_, i) => `p${String(i).padStart(2, '0')}.html`)];
  const out = pagesToCheck(paths);
  assert.equal(out.length, 20);
  assert.ok(!out.includes('index.html') && !out.includes('404.html'));
});

test('servicios: detecta formulario, agenda y nombres de IA', () => {
  const u = usedServices("fetch(`${base}/api/public/form/${id}`); fetch('/api/public/site/abc/booking'); fetch('/api/public/site/abc/ai/asistente-juul')");
  assert.deepEqual(u, { form: true, agenda: true, ai: ['asistente-juul'] });
  assert.deepEqual(usedServices('<html></html>'), { form: false, agenda: false, ai: [] });
});

test('sitio sano: todo ok y solo pide direcciones del sitio', async () => {
  const x = io();
  const r = await checkSite(site({ paths: ['index.html', 'contacto.html'] }), x);
  assert.equal(r.status, 'ok');
  assert.deepEqual(x.asked, ['https://nebu-p1.vercel.app/', 'https://nebu-p1.vercel.app/contacto.html']);
});

test('fallas: 404, caído, certificado por vencer, base pausada, formulario sin destino, IA inexistente', async () => {
  const x = io({ 'https://ejemplo.com/': res(404), 'https://ejemplo.com/b.html': new Error('x') }, { certDays: async () => 5, dbStatus: async () => 'INACTIVE' });
  const r = await checkSite(site({ project: { deployment_url: 'https://ejemplo.com', supabase_project_ref: 'ref1' }, domains: ['ejemplo.com'], paths: ['b.html'],
    code: "'/api/public/form/p1' '/api/public/site/p1/ai/otra'", aiNames: ['asistente'] }), x);
  assert.equal(r.status, 'fail');
  const by = Object.fromEntries(r.checks.map((c) => [c.id.split(':')[0], c]));
  assert.equal(by.home.detail, 'respondió 404');
  assert.match(by.pages.detail, /b\.html \(no se pudo conectar\)/);
  assert.equal(by.cert.detail, 'vence en 5 día(s)');
  assert.equal(by.db.detail, 'estado INACTIVE');
  assert.equal(by.form.ok, false);
  assert.equal(by.ai.detail, 'no existe: otra');
});

test('base borrada en Supabase cuenta como sin base; otro código se muestra', async () => {
  const gone = await checkSite(site({ project: { supabase_project_ref: 'ref1' } }), io({}, { dbStatus: async () => 'GONE' }));
  assert.equal(gone.status, 'ok');
  assert.equal(gone.checks.some((c) => c.id === 'db'), false);
  const denied = await checkSite(site({ project: { supabase_project_ref: 'ref1' } }), io({}, { dbStatus: async () => 'HTTP 403' }));
  assert.equal(denied.checks.find((c) => c.id === 'db').detail, 'Supabase respondió 403');
});

test('formulario con Google conectado (sin destino) y agenda sin Google', async () => {
  const r = await checkSite(site({ googleOn: true, code: '/api/public/form/p1 /api/public/site/p1/availability' }), io());
  assert.equal(r.status, 'ok');
  const r2 = await checkSite(site({ code: '/api/public/site/p1/booking' }), io());
  assert.equal(r2.checks.find((c) => c.id === 'agenda').ok, false);
});

test('redirecciones: dentro del sitio se siguen; fuera del sitio no se piden', async () => {
  const x = io({ 'https://nebu-p1.vercel.app/': res(308, 'https://www.nebu-p1.vercel.app/') });
  assert.equal((await checkSite(site(), x)).status, 'ok');
  const y = io({ 'https://nebu-p1.vercel.app/': res(302, 'http://169.254.169.254/') });
  const r = await checkSite(site(), y);
  assert.equal(r.checks[0].detail, 'redirige fuera del sitio');
  assert.equal(y.asked.length, 1);
});

test('aviso solo al cambiar; la primera revisión avisa si sale con falla', () => {
  assert.equal(shouldNotify(null, 'fail'), true);
  assert.equal(shouldNotify(null, 'ok'), false);
  assert.equal(shouldNotify('ok', 'fail'), true);
  assert.equal(shouldNotify('fail', 'fail'), false);
  assert.equal(shouldNotify('fail', 'ok'), true);
});

// Base falsa mínima: guarda lo escrito en forge_site_health y notifications.
function fakeDb(state) {
  return {
    from(table) {
      const q = { table, filters: [] };
      const result = () => {
        if (table === 'forge_site_health') return { data: state.health, error: null };
        if (table === 'profiles') return { data: [{ id: 'admin1' }, { id: 'u1' }], error: null };
        if (table === 'forge_files') return { data: [{ path: 'index.html', content: '/api/public/form/p1' }], error: null };
        if (table === 'forge_form_destinations') return { data: state.dest ? { email: 'a@b.c' } : null, error: null };
        return { data: table === 'forge_domains' || table === 'forge_site_ai' ? [] : null, error: null };
      };
      const chain = {
        select: () => chain, eq: () => chain, order: () => chain, not: () => chain, range: () => chain,
        maybeSingle: () => Promise.resolve(result()),
        then: (ok, ko) => Promise.resolve(result()).then(ok, ko),
        upsert: (row) => { state.health = { ...state.health, ...row }; return Promise.resolve({ error: null }); },
        insert: (rows) => { state.notes.push(...rows); return Promise.resolve({ error: null }); },
      };
      return chain;
    },
  };
}

test('runOne: falla avisa al dueño y al admin una vez; repetir no avisa; arreglar avisa que volvió', async () => {
  const state = { health: null, notes: [], dest: false };
  const db = fakeDb(state);
  const p = site().project;
  assert.equal((await runOne(db, p, io())).notified, true);
  assert.deepEqual(state.notes.map((n) => n.user_id).sort(), ['admin1', 'u1']);
  assert.match(state.notes[0].title, /dejó de responder bien/);
  assert.equal((await runOne(db, p, io())).notified, false);
  assert.equal(state.notes.length, 2);
  state.dest = true;
  const r = await runOne(db, p, io());
  assert.equal(r.status, 'ok');
  assert.equal(r.notified, true);
  assert.match(state.notes.at(-1).title, /volvió a funcionar/);
});
