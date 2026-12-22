// Base de datos para un sitio importado: crearla y «enchufar» el sitio — D1 (2026-11-13).
//
// Wyrd ya sabe darle a cada proyecto su propio proyecto de Supabase (runEnsure). Aquí solo se reutiliza ese aprovisionamiento y,
// cuando la base está lista, el servidor agrega al sitio tres archivos y los referencia en cada .html:
//   vendor/supabase.js  la versión para navegador de @supabase/supabase-js (la del propio repo, no un CDN) → almacén (bucket)
//   wyrd/config.js      window.WYRD_DB = { url, key } con la llave PÚBLICA (anon). Jamás la de servicio.
//   wyrd/db.js          window.wyrdDb = supabase.createClient(url, key). Sin localStorage usa memoria. No hace nada más.
// Todavía no crea tablas ni cambia lo que el sitio muestra (eso es D2).
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { STATIC_LIMITS } from '../src/utils/staticSite.js';
import { supabaseEditRepo } from './staticEdit.js';
import { SITE_BUCKET } from './staticImport.js';
import { planCellUpdate, planRowsRead, planRowUpdates, planDbChange, adminSql, ADMIN_LEVELS, ROLES_SQL } from './staticDbChange.js';
import { loggerFor } from './errorLog.js';
import { mayEditProject } from './projectAccess.js';
const logError = loggerFor('sitio');

export const DB_VENDOR_PATH = 'vendor/supabase.js';
export const DB_CONFIG_PATH = 'wyrd/config.js';
export const DB_HELPER_PATH = 'wyrd/db.js';
export const DB_TAG_ATTR = 'data-wyrd-db';
const JS = 'text/javascript';
const fail = (res, status, code, error, extra = {}) => res.status(status).json({ error, code, ...extra });

/** El ayudante: crea window.wyrdDb. Sin localStorage (vista previa aislada) guarda la sesión en memoria en vez de fallar. */
export const DB_HELPER_JS = `// Generado por Wyrd. No lo edites: "Reconectar el sitio" lo vuelve a escribir.
(function () {
  var c = window.WYRD_DB;
  if (!c || !window.supabase) return;
  var storage;
  var sandboxed = false;
  try {
    window.localStorage.setItem('__wyrd', '1');
    window.localStorage.removeItem('__wyrd');
    storage = window.localStorage;
  } catch (e) {
    sandboxed = true;
    var mem = {};
    storage = {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = String(v); },
      removeItem: function (k) { delete mem[k]; },
    };
  }
  // En un marco aislado (la vista previa) el navegador niega Web Locks y CADA consulta fallaba antes de salir a la red: candado sin bloqueo.
  var lock = function (name, timeout, fn) { return fn(); };
  window.wyrdDb = window.supabase.createClient(c.url, c.key, { auth: { storage: storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, lock: lock } });
  // D3b: Entrar con Google vía Wyrd, por REDIRECCIÓN (una ventana emergente no sirve: Google corta el window.opener). Solo desde un clic y solo
  // en el sitio publicado (nunca en un marco: vista previa o copia del cliente). Al volver, el pase viene en el # (ningún servidor lo recibe).
  window.wyrdAuth = {
    google: function () {
      if (sandboxed || window.self !== window.top || !c.app || !c.project) return Promise.reject(new Error('Entrar con Google funciona en el sitio publicado'));
      var wyrd = new URL(c.app).origin;
      var here = window.location.origin + window.location.pathname + window.location.search;
      // Camino según el estado real del Auth del sitio: 'wyrd' (Google de Wyrd), 'own' (Google del negocio, lo hace Supabase) u 'off'.
      return window.fetch(wyrd + '/api/public/site/' + encodeURIComponent(c.project) + '/google/mode').then(function (r) { return r.json(); }).then(function (m) {
        if (m && m.mode === 'own') return window.wyrdDb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here } }).then(function (r) { if (r && r.error) throw r.error; return new Promise(function () {}); });
        if (m && m.mode === 'wyrd') {
          window.location.assign(wyrd + '/api/public/site/' + encodeURIComponent(c.project) + '/google/start?origin=' + encodeURIComponent(window.location.origin) + '&ret=' + encodeURIComponent(window.location.pathname + window.location.search));
          return new Promise(function () {});
        }
        throw new Error('Entrar con Google no está activado');
      }, function () { throw new Error('No se pudo conectar con Google. Inténtalo de nuevo.'); });
    },
    // D4: ¿quien tiene la sesión es administrador? Lee SU fila de wyrd_roles (la única que la base le deja ver). Sin sesión o ante cualquier fallo: false.
    // No guarda nada: cada llamada vuelve a preguntar, así quitar la placa se nota en la siguiente consulta.
    isAdmin: function () {
      return window.wyrdDb.auth.getSession().then(function (r) {
        var s = r && r.data && r.data.session;
        if (!s || !s.user) return false;
        return window.wyrdDb.from('wyrd_roles').select('role').eq('user_id', s.user.id).maybeSingle().then(function (q) { return Boolean(q && !q.error && q.data && q.data.role === 'admin'); });
      }).then(function (v) { return v === true; }, function () { return false; });
    },
  };
  // IA-3: llama a una función de IA de Wyrd con la sesión de quien está en el sitio (si la hay). Devuelve { text } o { data }; rechaza con el mensaje del servidor.
  window.wyrdAi = {
    call: function (name, opts) {
      opts = opts || {};
      if (!c.app || !c.project) return Promise.reject(new Error('La IA no está conectada a este sitio'));
      var body = { input: opts.input };
      if (opts.history) body.history = opts.history;
      if (opts.image) body.image = opts.image;
      if (opts.rowIds) body.row_ids = opts.rowIds;
      return window.wyrdDb.auth.getSession().then(function (r) { return r && r.data && r.data.session ? r.data.session.access_token : null; }, function () { return null; }).then(function (token) {
        var headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        return window.fetch(new URL(c.app).origin + '/api/public/site/' + encodeURIComponent(c.project) + '/ai/' + encodeURIComponent(name), { method: 'POST', headers: headers, body: JSON.stringify(body) });
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          if (!res.ok || j.error) throw new Error(j.error || 'No se pudo completar la consulta');
          return j.data !== undefined ? { data: j.data } : { text: j.text };
        });
      });
    },
  };
  // WN2: cobro con la función fija wyrd-pago del sitio (la sesión del comprador viaja sola). Precios y total los pone el servidor.
  var payErr = function (r) {
    var ctx = r && r.error && r.error.context;
    if (ctx && typeof ctx.json === 'function') return ctx.json().then(function (j) { throw new Error((j && j.error) || 'No se pudo iniciar el pago'); }, function () { throw new Error('No se pudo iniciar el pago'); });
    throw new Error('No se pudo iniciar el pago');
  };
  var payQuery = new URLSearchParams(String((window.location || {}).search || ''));
  var payOrder = payQuery.get('wyrd_pago');
  // «Atrás» desde la página de pago: el navegador devuelve esta página congelada (botón en gris, «yendo a pagar»). Se recarga limpia.
  var payLeft = false;
  if (window.addEventListener) window.addEventListener('pageshow', function (e) { if (e && e.persisted && payLeft) window.location.reload(); });
  window.wyrdPay = {
    checkout: function (items, opts) {
      opts = opts || {};
      var here = window.location.pathname;
      // Con sesión la función ve al comprador; sin sesión decide ella (invitado con correo o «Inicia sesión para pagar»).
      var body = { action: 'checkout', items: items, ok: opts.ok || here, cancel: opts.cancel || opts.ok || here };
      if (opts.email) body.email = String(opts.email);
      return window.wyrdDb.functions.invoke('wyrd-pago', { body: body }).then(function (r) {
        if (r.error || !r.data || !r.data.url) return payErr(r);
        payLeft = true;
        window.location.assign(r.data.url);
        return new Promise(function () {});
      });
    },
    // Al volver del pago: { order_id, paid } (o null si esta página no es un regreso). Se pregunta al servidor, nunca a la dirección.
    returned: !payOrder ? Promise.resolve(null) : new Promise(function (ok) {
      try { payQuery.delete('wyrd_pago'); var qs = payQuery.toString(); window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash); } catch (e) { /* sin historial */ }
      window.wyrdDb.functions.invoke('wyrd-pago', { body: { action: 'confirm', order_id: payOrder } }).then(function (r) {
        ok({ order_id: payOrder, paid: Boolean(!r.error && r.data && r.data.paid) });
      }, function () { ok({ order_id: payOrder, paid: false }); });
    }),
  };
  var back = new URLSearchParams(String((window.location || {}).hash || '').replace(/^#/, ''));
  var pass = back.get('wyrd_pass');
  if (pass || back.get('wyrd_error')) {
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) { /* sin historial */ }
    var failed = function () { try { window.dispatchEvent(new CustomEvent('wyrd:google-error')); } catch (e) { /* sin eventos */ } };
    if (pass) window.wyrdDb.auth.verifyOtp({ token_hash: pass, type: 'magiclink' }).then(function (r) { if (r && r.error) failed(); }, failed);
    else failed();
  }
})();
`;

function jwtRole(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1] ?? '', 'base64url').toString('utf8'))?.role ?? null; } catch { return null; }
}

/** Contenido de wyrd/config.js. Lanza si la llave no es la pública (anon): es la última red antes de escribir un secreto en el sitio. */
export function configJs({ url, key, app, project }) {
  let u;
  try { u = new URL(url); } catch { throw new Error('config: dirección inválida'); }
  if (u.protocol !== 'https:') throw new Error('config: la dirección debe ser https');
  const role = jwtRole(key);
  if (role !== 'anon') throw new Error(`config: solo se escribe la llave pública (anon); esta trae rol "${role ?? 'desconocido'}"`);
  return `// Generado por Wyrd. Llave PÚBLICA (anon): es seguro que viaje con el sitio.\nwindow.WYRD_DB = ${JSON.stringify({ url: u.origin, key, ...(app && project ? { app, project } : {}) })};\n`;
}

/** «../» por cada carpeta del .html: desde about/team/index.html los archivos están en ../../vendor/… */
const prefixFor = (htmlPath) => '../'.repeat(Math.max(0, String(htmlPath).split('/').length - 1));

export function dbTags(htmlPath) {
  const p = prefixFor(htmlPath);
  return [DB_VENDOR_PATH, DB_CONFIG_PATH, DB_HELPER_PATH].map((f) => `<script src="${p}${f}" ${DB_TAG_ATTR}></script>`).join('\n');
}

/**
 * Inserta las tres etiquetas UNA sola vez, justo antes de </head>. Sin </head>: tras <head …>; sin head: tras <html …>; sin nada: al principio
 * (después del doctype si lo hay). Devuelve { html, changed }.
 */
export function injectDbTags(html, htmlPath) {
  const src = String(html ?? '');
  if (src.includes(DB_TAG_ATTR)) return { html: src, changed: false };
  const tags = dbTags(htmlPath);
  let m = /<\/head\s*>/i.exec(src);
  if (m) return { html: `${src.slice(0, m.index)}${tags}\n${src.slice(m.index)}`, changed: true };
  m = /<head(\s[^>]*)?>/i.exec(src);
  if (m) { const at = m.index + m[0].length; return { html: `${src.slice(0, at)}\n${tags}${src.slice(at)}`, changed: true }; }
  m = /<html(\s[^>]*)?>/i.exec(src) ?? /<!doctype[^>]*>/i.exec(src);
  if (m) { const at = m.index + m[0].length; return { html: `${src.slice(0, at)}\n${tags}${src.slice(at)}`, changed: true }; }
  return { html: `${tags}\n${src}`, changed: true };
}

/** El archivo para navegador de @supabase/supabase-js que ya está en node_modules (no se baja de ningún CDN). */
export async function readSupabaseUmd() {
  const pkg = createRequire(import.meta.url).resolve('@supabase/supabase-js/package.json');
  return fs.readFile(path.join(path.dirname(pkg), 'dist', 'umd', 'supabase.js'));
}

/**
 * A5: vendor/supabase.js es SIEMPRE la librería de Wyrd, aunque el sitio traiga un archivo con ese nombre. Compara el contenido guardado
 * con el vigente y, si difiere o falta, lo reemplaza (en el almacén). dryRun solo dice si haría falta. → true si hizo (o haría) falta.
 */
export async function syncVendor(r, projectId, site, readUmd, { dryRun = false } = {}) {
  const umd = await readUmd();
  const row = site.find((s) => s.path === DB_VENDOR_PATH);
  if (row?.stored_in === 'bucket') {
    const cur = await r.readBinary(projectId, DB_VENDOR_PATH);
    if (cur && cur.equals(umd)) return false;
  }
  if (dryRun) return true;
  if (umd.length > 10 * 1024 * 1024) throw new Error('la librería de la base pesa demasiado');
  if (row) {
    if (row.stored_in === 'bucket') await r.removeBinary(projectId, [DB_VENDOR_PATH]);
    else await r.removeText(projectId, [DB_VENDOR_PATH]);
    await r.removeSiteFilesByPath(projectId, [DB_VENDOR_PATH]);
  }
  await r.putBinary(projectId, DB_VENDOR_PATH, umd, JS);
  await r.addSiteFile({ project_id: projectId, path: DB_VENDOR_PATH, size_bytes: umd.length, content_type: JS, stored_in: 'bucket' });
  return true;
}

/** Al publicar: si el sitio ya está conectado a su base, la librería vigente se reescribe antes de subir. */
export async function refreshVendorIfConnected(r, projectId, readUmd = readSupabaseUmd) {
  const site = await r.listSiteFiles(projectId);
  if (!site.some((s) => s.path === DB_CONFIG_PATH)) return false;
  return syncVendor(r, projectId, site, readUmd);
}

const isHtml = (p) => /\.html?$/i.test(p);

/**
 * Enchufa el sitio a su base: 1) librería de Wyrd (siempre la vigente, en el almacén) 2) config y ayudante (texto, se reescriben)
 * 3) etiquetas en cada .html editable. `site` = lo que hay ahora en forge_site_files. Lo usan «conectar» y «Reemplazar diseño».
 * → { tagged, skipped } (skipped = .html grandes del almacén, que no se pueden editar).
 */
export async function plugDb(r, projectId, site, config, readUmd = readSupabaseUmd) {
  const have = new Map(site.map((f) => [f.path, f]));
  await syncVendor(r, projectId, site, readUmd);
  await r.writeTexts(projectId, new Map([[DB_CONFIG_PATH, config], [DB_HELPER_PATH, DB_HELPER_JS]]));
  for (const [p, text] of [[DB_CONFIG_PATH, config], [DB_HELPER_PATH, DB_HELPER_JS]]) {
    const size = Buffer.byteLength(text, 'utf8');
    if (have.has(p)) await r.setSizes(projectId, [{ path: p, size }]);
    else await r.addSiteFile({ project_id: projectId, path: p, size_bytes: size, content_type: JS, stored_in: 'files' });
  }
  const htmlRows = site.filter((f) => isHtml(f.path));
  const editable = htmlRows.filter((f) => f.stored_in === 'files').map((f) => f.path);
  const texts = await r.readTexts(projectId, editable);
  const changed = new Map();
  for (const p of editable) {
    const out = injectDbTags(texts.get(p) ?? '', p);
    if (out.changed) changed.set(p, out.html);
  }
  await r.writeTexts(projectId, changed);
  await r.setSizes(projectId, [...changed].map(([p, h]) => ({ path: p, size: Buffer.byteLength(h, 'utf8') })));
  return { tagged: changed.size, skipped: htmlRows.length - editable.length };
}

/**
 * @param {{
 *   repo: () => object|null,
 *   requireOwner: Function,
 *   runEnsure: (projectId: string, opts?: { create?: boolean }) => Promise<{ state: string, url?: string, anonKey?: string, status?: number, error?: string }>,
 *   inFlight?: (projectId: string) => boolean,
 *   configured?: () => boolean,
 *   readUmd?: () => Promise<Buffer>,
 * }} deps
 */
export function registerStaticDb(app, { repo, requireOwner, runEnsure, appUrl = () => '', inFlight = () => false, configured = () => true, readUmd = readSupabaseUmd, readTables = async () => [], readSchema = async () => [], runSql = async () => [] }) {
  const busy = new Set();                                               // un «conectar» a la vez por proyecto

  async function ownedStatic(req, res, projectId) {
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const project = await r.getProject(projectId);
    if (!mayEditProject(req, project)) { fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.'); return null; }
    if (project.kind !== 'static') { fail(res, 409, 'NOT_STATIC', 'Este proyecto no es un sitio importado.'); return null; }
    return r;
  }

  /** { state: 'none'|'preparing'|'ready', connected } */
  app.get('/api/projects/:projectId/static-db/status', async (req, res) => {
    try {
      const { projectId } = req.params;
      const r = await ownedStatic(req, res, projectId);
      if (!r) return;
      const [row, site] = await Promise.all([r.getDbRow(projectId), r.listSiteFiles(projectId)]);
      const state = row?.supabase_project_ref && row?.supabase_anon_key ? 'ready' : (row?.supabase_project_ref || inFlight(projectId) ? 'preparing' : 'none');
      let current = false;
      if (state === 'ready' && site.some((f) => f.path === DB_CONFIG_PATH)) {
        const t = await r.readTexts(projectId, [DB_HELPER_PATH, DB_CONFIG_PATH]);
        // D3b: el ayudante vigente Y la config con la dirección de Wyrd y el id del proyecto (Entrar con Google). Si no, el panel reconecta al abrirse.
        current = t.get(DB_HELPER_PATH) === DB_HELPER_JS && (!appUrl() || (t.get(DB_CONFIG_PATH) ?? '').includes('"project"')) && !(await syncVendor(r, projectId, site, readUmd, { dryRun: true }));
      }
      res.json({ state, connected: state === 'ready' && current });
    } catch (err) {
      logError('[static-db] status failed:', err?.message ?? err);
      fail(res, 502, 'STATUS_FAILED', 'No se pudo leer el estado de la base.');
    }
  });

  /** D2: las tablas del sitio con su modo de acceso (Catálogo / Buzón / Privada), para Ajustes → Base de datos → Tablas. */
  app.get('/api/projects/:projectId/static-db/tables', async (req, res) => {
    try {
      const { projectId } = req.params;
      const r = await ownedStatic(req, res, projectId);
      if (!r) return;
      const row = await r.getDbRow(projectId);
      if (!row?.supabase_project_ref || !row?.supabase_anon_key) return res.json({ tables: [] });
      res.json({ tables: await readTables(projectId) });
    } catch (err) {
      logError('[static-db] tables failed:', err?.message ?? err);
      fail(res, 502, 'TABLES_FAILED', 'No se pudieron leer las tablas.');
    }
  });

  /** D4: el dueño cambia lo que los administradores pueden hacer en UNA tabla (subir o bajar). Si los roles no estaban encendidos, se encienden. */
  app.put('/api/projects/:projectId/static-db/tables/:table/admin', async (req, res) => {
    try {
      const { projectId, table } = req.params;
      const r = await ownedStatic(req, res, projectId);
      if (!r) return;
      const row = await r.getDbRow(projectId);
      if (!row?.supabase_project_ref || !row?.supabase_anon_key) return fail(res, 409, 'NO_DB', 'Este sitio todavía no tiene base de datos.');
      const level = req.body?.level;
      if (!ADMIN_LEVELS.includes(level)) return fail(res, 400, 'BAD_LEVEL', 'El nivel debe ser none, read o manage.');
      const schema = await readSchema(projectId);   // sin tablas wyrd_*: wyrd_roles no se puede elegir aquí
      if (!schema.some((t) => t.name === table)) return fail(res, 404, 'NO_TABLE', 'Esa tabla no existe.');
      await runSql(projectId, [level !== 'none' && !schema.rolesOn ? ROLES_SQL : '', adminSql(table, level)].filter(Boolean).join('\n'));
      res.json({ ok: true, admin: level });
    } catch (err) {
      logError('[static-db] admin level failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'ADMIN_LEVEL_FAILED', 'No se pudo cambiar el acceso de los administradores.');
    }
  });

  /** B: el dueño cambia UNA celda (tabla, fila por id, columna, valor). Solo sitios importados con base activa; los Buzones no se tocan. */
  app.patch('/api/projects/:projectId/static-db/rows', async (req, res) => {
    try {
      const { projectId } = req.params;
      const r = await ownedStatic(req, res, projectId);
      if (!r) return;
      const row = await r.getDbRow(projectId);
      if (!row?.supabase_project_ref || !row?.supabase_anon_key) return fail(res, 409, 'NO_DB', 'Este sitio todavía no tiene base de datos.');
      const { table, id, column, value } = req.body ?? {};
      if (value === undefined) return fail(res, 400, 'INVALID_VALUE', 'Falta el valor.');
      const plan = planCellUpdate({ table, id, column, value }, await readSchema(projectId));
      if (plan.error) {
        const status = plan.code === 'READ_ONLY' ? 403 : plan.code === 'NO_TABLE' || plan.code === 'NO_COLUMN' ? 404 : 400;
        return res.status(status).json({ error: plan.error, code: plan.code, ...(plan.type ? { type: plan.type } : {}) });
      }
      // La fila debe existir: un id inventado no debe parecer un cambio hecho.
      const found = await runSql(projectId, plan.existsSql);
      if (!Array.isArray(found) || found.length === 0) return fail(res, 404, 'NO_ROW', 'Esa fila ya no existe. Recarga la tabla.');
      await runSql(projectId, plan.sql);
      res.json({ ok: true });
    } catch (err) {
      logError('[static-db] cell update failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'UPDATE_FAILED', 'No se pudo guardar el cambio.');
    }
  });

  // ---- B-2 (2026-12-22): filas desde el MCP, con las MISMAS reglas del chat (staticDbChange.js). Sin SQL libre y sin cambiar la forma de la
  // base: no se crean tablas ni columnas, ni se encienden cuentas. Las tablas con datos de visitantes (Buzón, de cada usuario) solo dan su cuenta.
  const withDb = async (req, res) => {
    const r = await ownedStatic(req, res, req.params.projectId);
    if (!r) return null;
    const row = await r.getDbRow(req.params.projectId);
    if (!row?.supabase_project_ref || !row?.supabase_anon_key) { fail(res, 409, 'NO_DB', 'Este sitio no tiene base de datos.'); return null; }
    return readSchema(req.params.projectId);
  };
  const dbRoute = (label, handler) => async (req, res) => {
    try {
      const schema = await withDb(req, res);
      if (schema) await handler(req, res, schema);
    } catch (err) {
      logError(`[static-db] ${label}:`, err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'DB_FAILED', 'La base rechazó el pedido; no cambió nada.');
    }
  };

  app.get('/api/projects/:projectId/static-db/schema', dbRoute('schema', async (_req, res, schema) => {
    res.json({ tables: schema.map((t) => ({ name: t.name, access: t.access, columns: t.columns.map((c) => ({ name: c.name, type: c.type, ...(c.required ? { required: true } : {}) })) })) });
  }));

  app.get('/api/projects/:projectId/static-db/rows', dbRoute('leer filas', async (req, res, schema) => {
    const plan = planRowsRead({ table: req.query.table, limit: Number.parseInt(String(req.query.limit ?? ''), 10) || undefined }, schema);
    if (plan.error) return fail(res, 404, 'NO_TABLE', plan.error);
    const projectId = req.params.projectId;
    if (!plan.readable) {
      const n = (await runSql(projectId, plan.countSql))?.[0]?.n ?? 0;
      return res.json({ table: plan.table, columns: plan.columns, rows_count: n, note: 'Esta tabla guarda datos de visitantes: solo se dice cuántas filas hay. El dueño las ve en Wyrd.' });
    }
    res.json({ table: plan.table, columns: plan.columns, rows: (await runSql(projectId, plan.sql)) ?? [] });
  }));

  // Devuelve cómo estaban las celdas antes: la base no tiene «Historial», así un cambio se puede deshacer con otro.
  app.post('/api/projects/:projectId/static-db/rows/update', dbRoute('cambiar filas', async (req, res, schema) => {
    const plan = planRowUpdates({ table: req.body?.table, changes: req.body?.changes }, schema);
    if (plan.errors.length) return fail(res, 400, 'CHANGE_REJECTED', 'Ningún cambio se guardó.', { errors: plan.errors });
    const projectId = req.params.projectId;
    const before = (await runSql(projectId, plan.beforeSql)) ?? [];
    const found = new Set(before.map((x) => String(x.id)));
    const missing = plan.ids.filter((id) => !found.has(id));
    if (missing.length) return fail(res, 404, 'NO_ROW', `Estas filas no existen: ${missing.join(', ')}. Nada cambió.`);
    await runSql(projectId, plan.sql);
    const cols = new Set((req.body.changes ?? []).flatMap((c) => Object.keys(c.set ?? {})));
    res.json({ ok: true, rows: plan.ids.length, antes: before.map((x) => Object.fromEntries([['id', String(x.id)], ...[...cols].map((c) => [c, x[c]])])) });
  }));

  app.post('/api/projects/:projectId/static-db/rows/insert', dbRoute('agregar filas', async (req, res, schema) => {
    const plan = planDbChange({ insert_rows: [{ table: req.body?.table, rows: req.body?.rows }] }, schema);
    if (plan.errors.length) return fail(res, 400, 'CHANGE_REJECTED', 'Ninguna fila se agregó.', { errors: plan.errors });
    await runSql(req.params.projectId, plan.sql);
    res.json({ ok: true, rows: req.body.rows.length });
  }));

  /** Activa (crea la base si falta) y conecta el sitio. Idempotente. 202 mientras la base se prepara. */
  app.post('/api/projects/:projectId/static-db/connect', async (req, res) => {
    const { projectId } = req.params;
    let locked = false;
    try {
      if (!configured()) return fail(res, 503, 'NOT_CONFIGURED', 'La creación de bases de datos no está configurada.');
      const r = await ownedStatic(req, res, projectId);
      if (!r) return;
      if (busy.has(projectId)) return fail(res, 409, 'BUSY', 'Ya se está conectando este sitio. Espera un momento.');
      busy.add(projectId); locked = true;

      const row = await r.getDbRow(projectId);
      // Con una base ya registrada solo se termina (create:false): repetir este botón jamás crea una segunda.
      const ensured = await runEnsure(projectId, { create: !row?.supabase_project_ref });
      if (ensured.state === 'preparing') return res.status(202).json({ state: 'preparing', connected: false });
      if (ensured.state !== 'ready') {
        logError(`[static-db] ${projectId} no quedó lista: ${ensured.state} ${ensured.error ?? ''}`);
        return fail(res, ensured.status ?? 502, 'DB_FAILED', 'No se pudo crear la base de datos.');
      }

      const site = await r.listSiteFiles(projectId);
      const have = new Map(site.map((f) => [f.path, f]));
      const adding = [DB_VENDOR_PATH, DB_CONFIG_PATH, DB_HELPER_PATH].filter((p) => !have.has(p)).length;   // el vendor, si existe, se reemplaza: no suma
      if (site.length + adding > STATIC_LIMITS.files) return fail(res, 413, 'TOO_MANY_FILES', 'El sitio ya tiene el máximo de archivos; no caben los de la base.');

      const config = configJs({ url: ensured.url, key: ensured.anonKey, app: appUrl() || undefined, project: projectId });
      if ((await readUmd()).length > 10 * 1024 * 1024) return fail(res, 500, 'VENDOR_TOO_BIG', 'La librería de la base pesa demasiado.');
      const { tagged, skipped } = await plugDb(r, projectId, site, config, readUmd);
      console.log(`[static-db] ${projectId} conectado · etiquetas en ${tagged} .html${skipped ? `, ${skipped} sin tocar (almacén)` : ''}`);
      res.json({ state: 'ready', connected: true, tagged, skipped });
    } catch (err) {
      logError('[static-db] connect failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'CONNECT_FAILED', 'No se pudo conectar el sitio a la base.');
    } finally {
      if (locked) busy.delete(projectId);
    }
  });
}

/** El acceso real: el mismo de la edición por chat más la fila de la base del proyecto. */
export function supabaseStaticDbRepo(db) {
  if (!db) return null;
  return {
    ...supabaseEditRepo(db),
    async readBinary(projectId, path) {
      const { data, error } = await db.storage.from(SITE_BUCKET).download(`${projectId}/${path}`);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    },
    async getDbRow(projectId) {
      const r = await db.from('forge_projects').select('supabase_project_ref, supabase_anon_key').eq('id', projectId).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return r.data ?? null;
    },
  };
}
