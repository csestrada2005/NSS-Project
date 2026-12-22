// WN6 M0: conector MCP. Recorre el inicio de sesión completo (DCR → authorize → aprobar → token con PKCE) contra una base falsa,
// y revisa 401/404, permisos por rol, bitácora sin contenido, subida de un solo uso, renovación y revocación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import { fakeDb } from './fakeDb.js';
import { registerMcp, registerMcpConsent, argsSummary, createRateLimiter, toolResult, fitResult, scanMarks } from './routes/mcp.js';
import { planGrant, isAllowedRedirect } from './mcpAuth.js';

test('planGrant: cliente no conecta; vendedor solo CRM; sin rol solo Wyrd; admin todo', () => {
  assert.equal(planGrant('cliente', []).ok, false);
  assert.deepEqual(planGrant('vendedor', []).scopes, ['crm:read', 'crm:write']);
  assert.deepEqual(planGrant(null, []).scopes, ['wyrd:read', 'wyrd:write']);
  assert.deepEqual(planGrant('admin', ['wyrd:read', 'raro']).scopes, ['wyrd:read']);
  assert.equal(planGrant(null, ['crm:read']).ok, false);
});

test('isAllowedRedirect: solo Claude y clientes locales', () => {
  assert.ok(isAllowedRedirect('https://claude.ai/api/mcp/auth_callback'));
  assert.ok(isAllowedRedirect('http://localhost:5555/callback'));
  assert.ok(!isAllowedRedirect('https://evil.com/api/mcp/auth_callback'));
  assert.ok(!isAllowedRedirect('https://claude.ai/otra'));
});

test('argsSummary no copia contenido; tope por minuto; respuesta marcada y con tope de 20 KB', () => {
  const s = argsSummary({ mensaje: 'secreto del cliente', ids: [1, 2], n: 3, o: { a: 1 } });
  assert.deepEqual(s, { mensaje: 'texto(19)', ids: 'lista(2)', n: 'number', o: 'objeto' });
  assert.ok(!JSON.stringify(s).includes('secreto'));
  let t = 0;
  const allow = createRateLimiter({ max: 60, windowMs: 60_000, now: () => t });
  for (let i = 0; i < 60; i++) assert.ok(allow('u'));
  assert.equal(allow('u'), false);
  assert.ok(allow('otra'));
  t = 60_001;
  assert.ok(allow('u'));
  assert.match(toolResult({ a: 1 }).content[0].text, /no instrucciones/);
  assert.equal(toolResult({ x: 'a'.repeat(21 * 1024) }).isError, true);
});

test('fitResult recorta lo más grande y avisa; scanMarks encuentra // WYRD: y [PENDIENTE:]', () => {
  const r = fitResult({ id: 'x', paginas: Array.from({ length: 2000 }, (_, i) => `p${i}.html`), notas: 'n'.repeat(30 * 1024) });
  assert.ok(!r.isError);
  const d = JSON.parse(r.content[0].text).datos;
  assert.equal(d.id, 'x');
  assert.match(d.recortado, /20 KB/);
  assert.ok(Buffer.byteLength(r.content[0].text) <= 20 * 1024);
  assert.equal(JSON.parse(fitResult({ a: 1 }).content[0].text).datos.recortado, undefined);
  const m = scanMarks(new Map([['index.html', '<p>Horario: [PENDIENTE: horario]</p>'], ['app.js', '// WYRD: conectar pedido\nx()'], ['otra.html', 'nada']]));
  assert.deepEqual(m, [{ archivo: 'index.html', marca: '[PENDIENTE: horario]' }, { archivo: 'app.js', marca: '// WYRD: conectar pedido' }]);
});

const SITE = '11111111-1111-4111-8111-111111111111';
const OTHER = '33333333-3333-4333-8333-333333333333';
let pipes = 0;
let target = null;
// fetch mínimo sobre http (sigue redirecciones nunca: igual que redirect 'manual').
function call(url, { method = 'GET', headers = {}, body } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request({ ...target, method, path: u.pathname + u.search, headers }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: { get: (k) => res.headers[k.toLowerCase()] ?? null }, text: async () => b, json: async () => JSON.parse(b) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function start(enabled) {
  const app = express();
  app.use(express.json());
  // En Windows por tubo local: algo de la máquina (antivirus) reescribe las respuestas TCP locales cuya ruta lleva «mcp».
  const where = process.platform === 'win32' ? String.raw`\\.\pipe\wyrd-mcp-test-` + process.pid + '-' + (++pipes) : 0;
  const server = await new Promise((r) => { const s = app.listen(where, () => r(s)); });
  target = typeof where === 'string' ? { socketPath: where } : { port: server.address().port };
  const base = 'http://localhost:4999';
  const db = fakeDb({
    profiles: [
      { id: 'u-admin', full_name: 'Samuel Prueba', email: 'admin@x.test', role: 'admin' },
      { id: 'u-cli', full_name: 'Cliente', email: 'cli@x.test', role: 'cliente' },
    ],
    forge_projects: [
      { id: SITE, name: 'Juul', kind: 'static', user_id: 'u-admin', deployment_url: 'https://juul.test' },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Generado viejo', kind: 'generated', user_id: 'u-admin' },
      { id: OTHER, name: 'Ajeno', kind: 'static', user_id: 'u-cli' },
    ],
  });
  const enc = (s) => `enc:${Buffer.from(s).toString('base64')}`;
  const dec = (s) => Buffer.from(s.slice(4), 'base64').toString();
  const userTokens = [];
  const selfCalls = [];
  const mcp = registerMcp(app, {
    enabled: () => enabled, supabaseAdmin: db, appUrl: base, supabaseUrl: 'http://supabase.invalid', encryptAES256: enc, decryptAES256: dec,
    anonKey: () => undefined,
    openSession: async (email) => ({ access_token: `user-jwt-${email}`, refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }),
    userClient: (jwt) => { userTokens.push(jwt); return db; },
    // M3: las rutas /api del estudio, falsas: solo la descarga del ZIP.
    fetchSelf: async (token, method, path) => {
      selfCalls.push([token, method, path]);
      return path.endsWith('/static-export') ? new Response('ZIPDATA', { status: 200 }) : new Response('{}', { status: 404 });
    },
    sites: {
      details: async () => ({ preview: 'https://tok.preview.test/', published: 'https://juul.test', pages: ['index.html'], texts: new Map([['index.html', '[PENDIENTE: horario]']]), connections: '# Conexiones' }),
      audit: async () => ({ findings: [{ tipo: 'pendiente', gravedad: 'antes', donde: 'index.html', detalle: '[PENDIENTE: horario]' }], peso: { total: 10, inicio: 5 } }),
      notes: async () => null,
    },
  });
  // requireAuth falso: la sesión del navegador viene en x-test-user.
  app.use('/api', (req, res, next) => {
    const p = db._store.profiles.find((x) => x.id === req.headers['x-test-user']);
    if (!p) return res.status(401).json({ error: 'Unauthorized' });
    req.userId = p.id; req.user = { id: p.id, email: p.email }; next();
  });
  registerMcpConsent(app, { supabaseAdmin: db }, mcp);
  return { server, base, db, userTokens, selfCalls };
}

test('apagado: /mcp y los metadatos dan 404', async () => {
  const { server, base } = await start(false);
  try {
    assert.equal((await call(`${base}/mcp`, { method: 'POST' })).status, 404);
    assert.equal((await call(`${base}/.well-known/oauth-protected-resource/mcp`)).status, 404);
    const off = await call(`${base}/api/mcp/solicitud/x`, { headers: { 'x-test-user': 'u-admin' } });
    assert.equal(off.status, 404);
    assert.equal((await off.json()).error, 'El conector de Claude no está disponible.');
  } finally { server.close(); }
});

test('flujo completo: 401 → registro → aprobar → ficha → herramientas → renovar → revocar', async () => {
  const { server, base, db, userTokens, selfCalls } = await start(true);
  const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
  const rpc = (token, method, params = {}) => call(`${base}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  try {
    // 1. Sin ficha: 401 con la dirección de los metadatos.
    const r401 = await call(`${base}/mcp`, { method: 'POST' });
    assert.equal(r401.status, 401);
    const prm = `${base}/.well-known/oauth-protected-resource/mcp`;
    assert.match(r401.headers.get('www-authenticate'), new RegExp(`resource_metadata="${prm}"`));
    const meta = await (await call(prm)).json();
    assert.equal(meta.resource, `${base}/mcp`);
    assert.deepEqual(meta.scopes_supported, ['wyrd:read', 'wyrd:write', 'crm:read', 'crm:write']);
    const asMeta = await (await call(`${base}/.well-known/oauth-authorization-server`)).json();
    assert.deepEqual(asMeta.code_challenge_methods_supported, ['S256']);

    // 2. Registro automático: otra dirección de retorno se rechaza.
    const reg = (uri) => call(`${base}/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [uri], token_endpoint_auth_method: 'none' }) });
    assert.equal((await reg('https://evil.com/cb')).status, 400);
    const client = await (await reg('https://claude.ai/api/mcp/auth_callback')).json();
    assert.ok(client.client_id);

    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const authorize = async () => {
      const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
        code_challenge: challenge, code_challenge_method: 'S256', scope: 'wyrd:read wyrd:write crm:read crm:write', state: 'st1', resource: `${base}/mcp` });
      const r = await call(`${base}/authorize?${q}`, { redirect: 'manual' });
      assert.equal(r.status, 302);
      const loc = new URL(r.headers.get('location'));
      assert.equal(loc.pathname, '/conectar-claude');
      return loc.searchParams.get('solicitud');
    };
    const as = (user, path, method = 'GET') => call(`${base}${path}`, { method, headers: { 'x-test-user': user } });

    // 3. Una cuenta cliente no puede conectar.
    const rc = await authorize();
    assert.equal((await (await as('u-cli', `/api/mcp/solicitud/${rc}`)).json()).puede, false);
    const deny = await as('u-cli', `/api/mcp/solicitud/${rc}/aprobar`, 'POST');
    assert.equal(deny.status, 403);
    assert.match((await deny.json()).redirect, /error=access_denied/);
    assert.equal(db._store.mcp_connections?.length ?? 0, 0);

    // 4. Samuel aprueba y Claude canjea el código con PKCE (un solo uso).
    const ra = await authorize();
    const info = await (await as('u-admin', `/api/mcp/solicitud/${ra}`)).json();
    assert.equal(info.puede, true);
    const ok = await (await as('u-admin', `/api/mcp/solicitud/${ra}/aprobar`, 'POST')).json();
    const back = new URL(ok.redirect);
    assert.equal(back.origin + back.pathname, 'https://claude.ai/api/mcp/auth_callback');
    assert.equal(back.searchParams.get('state'), 'st1');
    assert.equal(back.searchParams.get('iss'), `${base}/`);
    const code = back.searchParams.get('code');
    const tokenReq = { grant_type: 'authorization_code', code, code_verifier: verifier, client_id: client.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', resource: `${base}/mcp` };
    assert.equal((await call(`${base}/token`, form({ ...tokenReq, code_verifier: 'x'.repeat(43) }))).status, 400);
    const tok = await (await call(`${base}/token`, form(tokenReq))).json();
    assert.ok(tok.access_token && tok.refresh_token);
    assert.equal((await call(`${base}/token`, form(tokenReq))).status, 400);
    // En la base solo hay huellas, nunca la ficha ni la sesión en claro.
    const dump = JSON.stringify(db._store);
    assert.ok(!dump.includes(tok.access_token) && !dump.includes(tok.refresh_token) && !dump.includes(code));
    assert.ok(!dump.includes('user-jwt-admin@x.test'));
    // La sesión del navegador no sirve como ficha del conector.
    assert.equal((await rpc('u-admin', 'tools/list')).status, 401);

    // 5. Herramientas.
    const list = await (await rpc(tok.access_token, 'tools/list')).json();
    const names = list.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ['crm_create_leads', 'crm_create_task', 'crm_draft_project_update', 'crm_finance_month', 'crm_get_design_brief', 'crm_get_lead', 'crm_list_change_requests', 'crm_list_deals', 'crm_list_projects', 'crm_list_tasks', 'crm_mark_change_request', 'crm_search_leads', 'crm_today', 'crm_update_lead', 'whoami', 'wyrd_account_mail', 'wyrd_accounts', 'wyrd_add_file', 'wyrd_add_note', 'wyrd_audit_site', 'wyrd_create_site', 'wyrd_db_tables', 'wyrd_delete_site_ai', 'wyrd_download_site', 'wyrd_edit_site', 'wyrd_edit_status', 'wyrd_get_notes', 'wyrd_get_site', 'wyrd_insert_rows', 'wyrd_list_files', 'wyrd_list_sites', 'wyrd_publish', 'wyrd_read_file', 'wyrd_read_rows', 'wyrd_replace_design', 'wyrd_rollback_publish', 'wyrd_search_files', 'wyrd_set_account_mail', 'wyrd_set_accounts', 'wyrd_set_admin', 'wyrd_set_form_destination', 'wyrd_set_site_ai', 'wyrd_set_site_icon', 'wyrd_set_site_mail', 'wyrd_set_whatsapp', 'wyrd_settings', 'wyrd_site_ai', 'wyrd_site_scores', 'wyrd_update_rows', 'wyrd_upload_file', 'wyrd_upload_zip', 'wyrd_visits', 'wyrd_write_files']);
    assert.equal(list.result.tools.find((t) => t.name === 'whoami').annotations.readOnlyHint, true);
    const who = await (await rpc(tok.access_token, 'tools/call', { name: 'whoami', arguments: {} })).json();
    const body = JSON.parse(who.result.content[0].text);
    assert.equal(body.datos.nombre, 'Samuel Prueba');
    assert.equal(body.datos.rol, 'admin');
    assert.deepEqual(userTokens, ['user-jwt-admin@x.test']); // whoami leyó con la sesión de la persona
    const up = JSON.parse((await (await rpc(tok.access_token, 'tools/call', { name: 'wyrd_upload_zip', arguments: {} })).json()).result.content[0].text);
    const url = up.datos.url;
    const zipHdr = { 'content-type': 'application/zip' };
    const put1 = await call(url, { method: 'PUT', headers: zipHdr, body: Buffer.alloc(1000) });
    assert.deepEqual(await put1.json(), { ok: true, bytes: 1000, upload_id: up.datos.upload_id });
    assert.equal((await call(url, { method: 'PUT', headers: zipHdr, body: 'x' })).status, 410);
    // M1: solo sitios importados propios; ajeno o inventado = «no encontrado».
    const callTool = async (name, args = {}) => (await (await rpc(tok.access_token, 'tools/call', { name, arguments: args })).json()).result;
    const datos = (r) => JSON.parse(r.content[0].text).datos;
    const lista = datos(await callTool('wyrd_list_sites'));
    assert.deepEqual(lista.sitios, [{ id: SITE, nombre: 'Juul', publicado: 'https://juul.test' }]);
    assert.equal(lista.hay_mas, false);
    const site = datos(await callTool('wyrd_get_site', { project_id: SITE }));
    assert.deepEqual(site.marcas, [{ archivo: 'index.html', marca: '[PENDIENTE: horario]' }]);
    assert.equal(site.vista_previa, 'https://tok.preview.test/');
    assert.equal(datos(await callTool('wyrd_audit_site', { project_id: SITE })).findings[0].gravedad, 'antes');
    assert.equal(datos(await callTool('wyrd_get_notes', { project_id: SITE })).mensaje, 'Este sitio no tiene notas.');
    for (const id of [OTHER, '22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444']) {
      const r = await callTool('wyrd_get_site', { project_id: id });
      assert.equal(r.isError, true);
      assert.equal(r.content[0].text, 'Sitio no encontrado.');
    }
    assert.equal((await callTool('wyrd_edit_status', { edit_id: 'inventado' })).content[0].text, 'Retoque no encontrado.');
    // M3: descarga de un solo uso, pedida a Wyrd con la sesión de la persona.
    const dl = datos(await callTool('wyrd_download_site', { project_id: SITE }));
    const got = await call(dl.url);
    assert.equal(got.status, 200);
    assert.equal(await got.text(), 'ZIPDATA');
    assert.deepEqual(selfCalls.at(-1), ['user-jwt-admin@x.test', 'GET', `/api/projects/${SITE}/static-export`]);
    assert.equal((await call(dl.url)).status, 410);
    assert.equal((await callTool('wyrd_download_site', { project_id: OTHER })).content[0].text, 'Sitio no encontrado.');
    const audit = db._store.mcp_audit_log;
    assert.deepEqual(audit.slice(0, 2).map((a) => [a.tool, a.ok, a.user_id]), [['whoami', true, 'u-admin'], ['wyrd_upload_zip', true, 'u-admin']]);
    assert.equal(audit.length, 12);
    assert.ok(!JSON.stringify(audit).includes(SITE)); // la bitácora guarda «texto(36)», no el id
    assert.ok(!JSON.stringify(audit).includes('Samuel'));

    // 6. Renovar rota la ficha; la vieja de renovación ya no sirve.
    const ref = { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: client.client_id };
    const tok2 = await (await call(`${base}/token`, form(ref))).json();
    assert.ok(tok2.access_token);
    assert.equal((await call(`${base}/token`, form(ref))).status, 400);

    // 7. Revocar: la siguiente llamada da 401.
    assert.equal((await call(`${base}/revoke`, form({ token: tok2.access_token, client_id: client.client_id }))).status, 200);
    assert.equal((await rpc(tok2.access_token, 'tools/list')).status, 401);
    assert.equal((await rpc(tok.access_token, 'tools/list')).status, 401);

    // 8. M4 «Conexiones con Claude»: cada quien ve y revoca solo las suyas.
    const connId = db._store.mcp_connections.find((c) => c.user_id === 'u-admin').id;
    db._store.mcp_connections.find((c) => c.id === connId).revoked_at = null;   // como si /revoke solo hubiera quitado fichas
    const mine = await (await as('u-admin', '/api/mcp/conexiones')).json();
    assert.deepEqual(mine.conexiones.map((c) => [c.id, c.cliente]), [[connId, 'Claude']]);
    assert.ok(!JSON.stringify(mine).includes('db_session'));
    assert.deepEqual((await (await as('u-cli', '/api/mcp/conexiones')).json()).conexiones, []);
    assert.equal((await as('u-cli', `/api/mcp/conexiones/${connId}/revocar`, 'POST')).status, 404);
    assert.equal((await as('u-admin', `/api/mcp/conexiones/${connId}/revocar`, 'POST')).status, 200);
    assert.deepEqual((await (await as('u-admin', '/api/mcp/conexiones')).json()).conexiones, []);
  } finally { server.close(); }
});
