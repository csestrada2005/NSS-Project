// WN6 M3: escritura de Wyrd desde el conector. Las rutas /api del estudio son falsas (fetchSelf): aquí se mide QUÉ llama el conector y en
// qué orden, y que nunca aplique un reemplazo sin la segunda llamada. Las rutas reales ya tienen sus pruebas (staticImport, staticReplace…).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { fakeDb } from './fakeDb.js';
import { createWyrdWrite, readZip } from './mcpWyrdWrite.js';
import { toolResult, fitResult } from './routes/mcp.js';

const SITE = '11111111-1111-4111-8111-111111111111';
const zipOf = async (files) => { const z = new JSZip(); for (const [p, t] of Object.entries(files)) z.file(p, t); return z.generateAsync({ type: 'nodebuffer' }); };

function setup({ routes = {} } = {}) {
  const calls = [];
  const fetchSelf = async (token, method, path, body) => {
    calls.push([method, path.replace(SITE, 'SITE').replace(/new-\d+/, 'NEW'), body?.path ?? body?.message ?? (body?.text !== undefined ? 'text' : undefined)].filter((x) => x !== undefined));
    const key = Object.keys(routes).find((k) => `${method} ${path}`.includes(k));
    const r = key ? (typeof routes[key] === 'function' ? await routes[key](body) : routes[key]) : { status: 200, body: { ok: true } };
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  };
  const w = createWyrdWrite({ base: 'https://w.test', fetchSelf, userToken: async () => 'tok' });
  const db = fakeDb({ forge_projects: [] });
  const tools = {};
  const toolError = (m) => ({ isError: true, content: [{ type: 'text', text: m }] });
  const extra = w.registerTools({
    tool: (name, _c, scope, run) => { tools[name] = { scope, run }; },
    userId: 'u1', connectionId: 'c1', owned: async (id) => (id === SITE ? { id: SITE, name: 'Testing W1' } : null),
    userDb: async () => db, toolResult, fitResult, toolError,
  });
  const call = async (name, args = {}) => {
    const r = await tools[name].run(args);
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text).datos;
  };
  // Sube un ZIP como lo haría Claude (sin HTTP: llena la ranura directo).
  const upload = async (buf) => { const u = await call('wyrd_upload_zip'); w._state.uploads.get(u.upload_id).buffer = buf; return u.upload_id; };
  return { w, db, calls, call, tools, upload, extra };
}

test('readZip: quita la carpeta raíz, rechaza código por compilar y lo que no es ZIP', async () => {
  const ok = await readZip(await zipOf({ 'mi-sitio/index.html': '<h1>Hola</h1>', 'mi-sitio/css/a.css': 'h1{}' }));
  assert.deepEqual(ok.files.map((f) => f.path).sort(), ['css/a.css', 'index.html']);
  assert.equal(Buffer.from(ok.files.find((f) => f.path === 'index.html').data, 'base64').toString(), '<h1>Hola</h1>');
  assert.match((await readZip(await zipOf({ 'index.html': 'x', 'package.json': '{}' }))).error, /código por compilar/);
  assert.equal((await readZip(Buffer.from('no soy zip'))).error, 'El archivo subido no es un ZIP válido.');
});

test('permisos: escribir pide wyrd:write; descargar solo wyrd:read', () => {
  const { tools } = setup();
  for (const n of ['wyrd_upload_zip', 'wyrd_create_site', 'wyrd_replace_design', 'wyrd_add_note', 'wyrd_edit_site']) assert.equal(tools[n].scope, 'wyrd:write', n);
  assert.equal(tools.wyrd_download_site.scope, 'wyrd:read');
});

test('wyrd_create_site: crea el proyecto con la sesión, sube archivo por archivo y termina', async () => {
  const s = setup();
  const id = await s.upload(await zipOf({ 'index.html': '<h1>x</h1>', 'a.css': 'b{}' }));
  const r = await s.call('wyrd_create_site', { nombre: 'Prueba M3', upload_id: id });
  assert.equal(r.archivos, 2);
  assert.equal(s.db._store.forge_projects[0].name, 'Prueba M3');
  assert.equal(s.db._store.forge_projects[0].user_id, 'u1');
  assert.deepEqual(s.calls.map((c) => c.slice(0, 2)), [['POST', '/api/projects/NEW/static-import/files'], ['POST', '/api/projects/NEW/static-import/files'], ['POST', '/api/projects/NEW/static-import/finish']]);
  assert.match((await s.call('wyrd_create_site', { nombre: 'Otra', upload_id: id })).error, /no encontrada o vencida/);   // la subida se usa una vez
});

test('wyrd_create_site: si un archivo falla, limpia y borra el proyecto', async () => {
  const s = setup({ routes: { 'static-import/files': { status: 429, body: { error: 'Llegaste al límite de 10 sitios importados por día.' } } } });
  const r = await s.call('wyrd_create_site', { nombre: 'X', upload_id: await s.upload(await zipOf({ 'index.html': 'x' })) });
  assert.match(r.error, /límite de 10 sitios.*No se creó nada/);
  assert.deepEqual(s.db._store.forge_projects, []);
  assert.deepEqual(s.calls.at(-1).slice(0, 2), ['POST', '/api/projects/NEW/static-import/abort']);
});

test('wyrd_replace_design: paso 1 solo informa; paso 2 con confirm aplica; informe de otro sitio o vencido no aplica', async () => {
  const s = setup({ routes: { 'static-replace/analyze': { body: { pages: { removed: ['viejo.html'] }, lost: [], files: 1 } } } });
  const id = await s.upload(await zipOf({ 'index.html': 'nuevo' }));
  const r1 = await s.call('wyrd_replace_design', { project_id: SITE, upload_id: id });
  assert.deepEqual(r1.informe.pages.removed, ['viejo.html']);
  assert.deepEqual(s.calls.map((c) => c[1].split('/').pop()), ['start', 'files', 'analyze']);
  assert.ok(!s.calls.some((c) => c[1].endsWith('/apply')));
  assert.match((await s.call('wyrd_replace_design', { project_id: SITE, report_id: 'otro', confirm: true })).error, /Informe no encontrado/);
  const r2 = await s.call('wyrd_replace_design', { project_id: SITE, report_id: r1.report_id, confirm: true });
  assert.equal(r2.ok, true);
  assert.equal(s.calls.at(-1)[1], '/api/projects/SITE/static-replace/apply');
  assert.match((await s.call('wyrd_replace_design', { project_id: SITE, report_id: r1.report_id, confirm: true })).error, /Informe no encontrado/);   // un solo uso
  assert.equal((await s.call('wyrd_replace_design', { project_id: '22222222-2222-4222-8222-222222222222', upload_id: 'x' })).error, 'Sitio no encontrado.');
});

test('wyrd_add_note: lee NOTAS.md y agrega la línea bajo «Notas de Wyrd»', async () => {
  let saved = null;
  const s = setup({ routes: { 'GET /api/projects': { body: { text: '# Notas\n' } }, 'PUT /api/projects': (b) => { saved = b.text; return { body: { ok: true } }; } } });
  const r = await s.call('wyrd_add_note', { project_id: SITE, regla: '  - No cambiar el logo  ' });
  assert.equal(r.agregada, 'No cambiar el logo');
  assert.match(saved, /## Notas de Wyrd\n- \d{4}-\d{2}-\d{2}: No cambiar el logo\n$/);
});

test('wyrd_edit_site: un retoque que tarda devuelve id y el estado lo sigue; uno rechazado al instante da el error', async () => {
  let finish;
  const s = setup({ routes: {
    '/static-edit/progress/': { body: { steps: ['Leyendo tu sitio'] } },
    'POST /api/projects': () => new Promise((r) => { finish = r; }),
  } });
  const r = await s.call('wyrd_edit_site', { project_id: SITE, mensaje: 'Cambia el título' });
  assert.equal(r.estado, 'en_curso');
  const st1 = await s.extra.editStatus(r.edit_id);
  assert.deepEqual([st1.estado, st1.pasos], ['en_curso', ['Leyendo tu sitio']]);
  finish({ body: { summary: 'Listo.', changed: ['index.html'] } });
  await new Promise((x) => setTimeout(x, 10));
  const st2 = await s.extra.editStatus(r.edit_id);
  assert.deepEqual([st2.estado, st2.resultado.archivos], ['terminado', ['index.html']]);
  assert.equal(await s.extra.editStatus('inventado'), null);

  const busy = setup({ routes: { 'POST /api/projects': { status: 409, body: { error: 'Ya hay un retoque en curso en este sitio.' } } } });
  assert.equal((await busy.call('wyrd_edit_site', { project_id: SITE, mensaje: 'Otro' })).error, 'Ya hay un retoque en curso en este sitio.');
  assert.equal(busy.w._state.edits.size, 0);
});

test('B-1: archivos sin la IA de Wyrd — permisos, rutas, errores con su lista y foto subida que se usa una vez', async () => {
  const s = setup({ routes: {
    'static-files/write': { status: 400, body: { error: 'Ningún cambio se guardó.', errors: ['cambio 1: Not found in index.html.'] } },
    'static-files/add': { status: 200, body: { path: 'assets/foto.webp', bytes: 10 } },
  } });
  for (const n of ['wyrd_write_files', 'wyrd_upload_file', 'wyrd_add_file']) assert.equal(s.tools[n].scope, 'wyrd:write', n);
  for (const n of ['wyrd_list_files', 'wyrd_read_file', 'wyrd_search_files']) assert.equal(s.tools[n].scope, 'wyrd:read', n);
  const w = await s.call('wyrd_write_files', { project_id: SITE, changes: [{ path: 'index.html', old: 'a', new: 'b' }] });
  assert.match(w.error, /Ningún cambio se guardó\.\n- cambio 1: Not found/);
  const u = await s.call('wyrd_upload_file');
  s.w._state.uploads.get(u.upload_id).buffer = Buffer.from('png');
  const a = await s.call('wyrd_add_file', { project_id: SITE, upload_id: u.upload_id, nombre: 'foto.png' });
  assert.equal(a.path, 'assets/foto.webp');
  assert.match((await s.call('wyrd_add_file', { project_id: SITE, upload_id: u.upload_id, nombre: 'foto.png' })).error, /vencida/);   // un solo uso
  assert.equal((await s.call('wyrd_write_files', { project_id: '22222222-2222-4222-8222-222222222222', changes: [{ path: 'x', old: 'a', new: 'b' }] })).error, 'Sitio no encontrado.');
  assert.deepEqual(s.calls.map((c) => c.slice(0, 2)), [['POST', '/api/projects/SITE/static-files/write'], ['POST', '/api/projects/SITE/static-files/add']]);
});

test('B-2: datos y cuentas — permisos, la cuenta nunca trae correos de visitantes, errores con su lista', async () => {
  const s = setup({ routes: {
    'static-auth/status': { status: 200, body: { enabled: true, signupOpen: true, confirmEmail: false, email: { available: true, active: true, sender: 'x' } } },
    'static-auth/users': { status: 200, body: { total: 2, users: [{ id: 'a', email: 'visitante@x.test', admin: true }, { id: 'b', email: 'otra@x.test', admin: false }] } },
    'rows/update': { status: 400, body: { error: 'Ningún cambio se guardó.', errors: ['changes[0]: the row id is not valid.'] } },
  } });
  for (const n of ['wyrd_update_rows', 'wyrd_insert_rows', 'wyrd_set_accounts', 'wyrd_set_admin']) assert.equal(s.tools[n].scope, 'wyrd:write', n);
  for (const n of ['wyrd_db_tables', 'wyrd_read_rows', 'wyrd_accounts']) assert.equal(s.tools[n].scope, 'wyrd:read', n);
  const acc = await s.call('wyrd_accounts', { project_id: SITE });
  assert.equal(acc.cuentas, 2);
  assert.equal(acc.administradores_en_la_1a_pagina, 1);
  assert.ok(!JSON.stringify(acc).includes('@'));
  const up = await s.call('wyrd_update_rows', { project_id: SITE, table: 'productos', changes: [{ id: '123e4567-e89b-12d3-a456-426614174000', set: { precio: 1 } }] });
  assert.match(up.error, /Ningún cambio se guardó\.\n- changes\[0\]/);
  assert.match((await s.call('wyrd_set_accounts', { project_id: SITE })).error, /Manda/);
  await s.call('wyrd_set_admin', { project_id: SITE, email: 'a@x.test', on: true });
  assert.deepEqual(s.calls.at(-1).slice(0, 2), ['POST', '/api/projects/SITE/static-auth/admin-by-email']);
});

test('B-3: ajustes y analíticas — permisos, rutas y lo que manda cada una', async () => {
  const s = setup({ routes: {
    'form-destination': { status: 200, body: { email: 'dueno@x.test', cc: [], googleEmail: null } },
    whatsapp: { status: 200, body: { number: '5215512345678' } },
    'site-icon': { status: 200, body: { icon: { path: 'favicon.ico' } } },
    'site-mail': { status: 200, body: { on: true, uses: { form_ack: true }, templates: {}, defaults: {}, ownerPreview: { html: '<html>…</html>' } } },
  } });
  for (const n of ['wyrd_set_form_destination', 'wyrd_set_whatsapp', 'wyrd_set_site_icon', 'wyrd_set_site_mail', 'wyrd_set_account_mail']) assert.equal(s.tools[n].scope, 'wyrd:write', n);
  for (const n of ['wyrd_settings', 'wyrd_account_mail', 'wyrd_visits', 'wyrd_site_scores']) assert.equal(s.tools[n].scope, 'wyrd:read', n);
  const st = await s.call('wyrd_settings', { project_id: SITE });
  assert.equal(st.formulario.correo, 'dueno@x.test');
  assert.equal(st.whatsapp, '5215512345678');
  assert.equal(st.correos_al_comprador.usa.form_ack, true);
  assert.ok(!JSON.stringify(st).includes('ownerPreview'));   // la vista previa en HTML no viaja
  assert.equal((await s.call('wyrd_set_site_icon', { project_id: SITE, upload_id: 'x', nombre: 'icono.gif' })).error, 'Usa PNG, JPG, WebP, SVG o ICO.');
  assert.match((await s.call('wyrd_set_account_mail', { project_id: SITE, kind: 'confirmation', subject: 'Hola' })).error, /design o html/);
  const before = s.calls.length;
  await s.call('wyrd_set_site_mail', { project_id: SITE, evento: 'form_ack', asunto: 'Gracias', cuerpo: 'Hola {{nombre}}' });
  await s.call('wyrd_visits', { project_id: SITE, desde: '2026-12-01' });
  assert.deepEqual(s.calls.slice(before).map((c) => c.slice(0, 2)), [['PUT', '/api/projects/SITE/site-mail/form_ack'], ['GET', '/api/projects/SITE/visits?from=2026-12-01']]);
});

test('B-4: publicar, volver a la anterior e IA del sitio solo con el informe del MISMO tipo, de un solo uso', async () => {
  const s = setup({ routes: {
    '/status': { status: 200, body: { url: 'https://uno.com', lastDeployedAt: '2026-12-20T00:00:00Z', needsDomain: false } },
    '/audit': { status: 200, body: { findings: [{ tipo: 'pendiente', gravedad: 'antes', donde: 'index.html' }, { tipo: 'sin_alt', gravedad: 'espera', donde: 'a.html' }] } },
    'POST /api/deploy/': { status: 200, body: { url: 'https://uno.com' } },
    'GET /api/projects/': { status: 200, body: { functions: [{ name: 'chat', kind: 'chat' }], max: 10 } },
  } });
  for (const n of ['wyrd_publish', 'wyrd_rollback_publish', 'wyrd_set_site_ai', 'wyrd_delete_site_ai']) assert.equal(s.tools[n].scope, 'wyrd:write', n);
  assert.equal(s.tools.wyrd_site_ai.scope, 'wyrd:read');
  const rep = await s.call('wyrd_publish', { project_id: SITE });
  assert.equal(rep.revision.arreglar_antes.length, 1);
  assert.equal(rep.revision.puede_esperar, 1);
  assert.ok(!s.calls.some((c) => c[0] === 'POST'), 'el paso 1 no publica');
  // Un informe de otro tipo no sirve para publicar (ni uno de publicar para volver a la anterior).
  const rb = await s.call('wyrd_rollback_publish', { project_id: SITE });
  assert.match((await s.call('wyrd_publish', { project_id: SITE, report_id: rb.report_id, confirm: true })).error, /Informe no encontrado/);
  assert.match((await s.call('wyrd_rollback_publish', { project_id: SITE, report_id: rep.report_id, confirm: true })).error, /Informe no encontrado/);
  const pub = await s.call('wyrd_publish', { project_id: SITE, report_id: rep.report_id, confirm: true });
  assert.equal(pub.estado, 'terminado');
  assert.equal((await s.extra.editStatus(pub.edit_id)).resultado.publicado_en, 'https://uno.com');
  assert.match((await s.call('wyrd_publish', { project_id: SITE, report_id: rep.report_id, confirm: true })).error, /Informe no encontrado/);   // un solo uso
  assert.equal(s.calls.filter((c) => c[0] === 'POST' && c[1] === '/api/deploy/SITE').length, 1);
  // IA del sitio: el paso 1 enseña cómo está hoy; el paso 2 guarda exactamente lo del informe.
  const ai = await s.call('wyrd_set_site_ai', { project_id: SITE, name: 'chat', funcion: { kind: 'chat', instructions: 'Hola' } });
  assert.equal(ai.hoy.name, 'chat');
  assert.ok(!s.calls.some((c) => c[0] === 'PUT'));
  assert.match((await s.call('wyrd_set_site_ai', { project_id: SITE, name: 'otra', report_id: ai.report_id, confirm: true })).error, /Informe no encontrado/);   // otro nombre
  const ai2 = await s.call('wyrd_set_site_ai', { project_id: SITE, name: 'chat', funcion: { kind: 'chat', instructions: 'Hola' } });
  await s.call('wyrd_set_site_ai', { project_id: SITE, name: 'chat', report_id: ai2.report_id, confirm: true });
  assert.deepEqual(s.calls.filter((c) => c[0] === 'PUT').map((c) => c[1]), ['/api/projects/SITE/site-ai/chat']);
});
