// Vista previa de sitios importados en su propio subdominio — A2a (2026-11-10).
//
// <token>.<PREVIEW_HOST> entrega SOLO los archivos de un proyecto 'static'. Este middleware va PRIMERO en server.js y TERMINA ahí
// toda petición cuyo Host sea de vista previa: nunca llega a /api, a la app (dist) ni a /vendor.
//
// Aislamiento (PREVIEW_ISOLATE, encendido por defecto): TODA respuesta lleva Content-Security-Policy con `sandbox` SIN allow-same-origin.
// El sitio subido queda con origen anónimo: no puede escribir cookies ni guardar datos (ni abrir un .svg con script y hacerlo), aunque
// la dirección comparta dominio con la app. Por eso mismo estas respuestas mandan Access-Control-Allow-Origin: * (módulos, fuentes y
// fetch de un origen anónimo exigen CORS). Medido en Chrome el 2026-11-10 con tienda-juul: con la cabecera todo carga; sin ella, no.
//
// Copia congelada «para el cliente» (CL-1): qué copia se sirve lo decide la FILA del token (resolveTarget → { projectId, versionId, kind }),
// no el Host; de dónde se leen los bytes lo decide `source`. kind='client' con versionId lee de server/siteVersions.js (makeFrozen) y
// NUNCA lleva la sonda de pruebas (solo kind='preview').
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { normalizePath } from '../src/utils/staticSite.js';
import { injectProbe, PROBE_VERSION } from './sitePreviewProbe.js';
import { loggerFor } from './errorLog.js';
const logError = loggerFor('sitio');

export const SITE_BUCKET = 'site-files';
export const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';
const TOKEN_RE = /^[a-z2-7]{26}$/;
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
const TEXTUAL = /^(text\/|application\/(json|javascript))/;
const COMPRESSIBLE = /^(text\/|application\/(json|javascript|xml)|image\/svg\+xml)/;
const INDEX_TTL = 30_000;
const TEXT_CACHE_MAX = 32 * 1024 * 1024;   // B6: tope total de la caché de textos (la instancia tiene 512 MB)
const TEXT_FILE_MAX = 400 * 1024;          // y por archivo; uno más grande se sirve sin caché ni compresión

// B6: cada escritor del sitio (editar, importar, reemplazar, subir foto) avisa aquí; se borra el índice de ese proyecto en todas las instancias.
const invalidators = new Set();
export function invalidateSitePreview(projectId) { for (const f of invalidators) f(projectId); }

const pickEncoding = (h) => { const a = String(h ?? ''); return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : null; };
// shortcut: compresión síncrona (≤400 KB, una vez por archivo y codificación); pasar a async si algún día se sube el tope.
const compress = (enc, buf) => enc === 'br' ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.gzipSync(buf, { level: 6 });

/** 26 caracteres base32 minúsculas (130 bits) de bytes aleatorios del sistema. */
export function newToken() {
  const bytes = crypto.randomBytes(17);
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5 && out.length < 26) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return out;
}

const hostOnly = (h) => String(h ?? '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');

/** Dónde cae este Host: { kind: 'none' } (no es vista previa), o { kind: 'preview', token } con token = null si no tiene forma válida. */
export function parseHost(hostHeader, previewHost) {
  const host = hostOnly(hostHeader);
  if (!previewHost || !host) return { kind: 'none' };
  if (host === previewHost) return { kind: 'preview', token: null };
  if (!host.endsWith(`.${previewHost}`)) return { kind: 'none' };
  const label = host.slice(0, -(previewHost.length + 1));
  return { kind: 'preview', token: TOKEN_RE.test(label) ? label : null };
}

/** PREVIEW_HOST no puede ser (ni cubrir) el host de la app: si no, la app se serviría como vista previa. */
export function previewHostProblem(previewHost, appHosts) {
  if (!previewHost) return null;
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(previewHost) || !previewHost.includes('.')) return 'PREVIEW_HOST no es un nombre de dominio válido (sin https:// ni comodín)';
  for (const h of appHosts) if (h === previewHost || h.endsWith(`.${previewHost}`)) return `PREVIEW_HOST (${previewHost}) es igual o cubre el host de la app (${h})`;
  return null;
}

function originOf(u) { try { return new URL(u).origin; } catch { return null; } }
function hostOf(u) { try { return new URL(u).hostname.toLowerCase(); } catch { return null; } }

/** Lee la configuración del entorno. Un solo lugar; las pruebas pasan su propio `env`. */
export function readPreviewConfig(env = process.env) {
  const previewHost = hostOnly(env.PREVIEW_HOST);
  const appHosts = [hostOf(env.APP_URL), hostOf(env.RENDER_EXTERNAL_URL), env.RENDER_EXTERNAL_HOSTNAME ? hostOnly(env.RENDER_EXTERNAL_HOSTNAME) : null].filter(Boolean);
  const problem = previewHostProblem(previewHost, appHosts);
  const isolate = !/^(off|0|false|no)$/i.test(String(env.PREVIEW_ISOLATE ?? '').trim());
  const ancestors = [originOf(env.APP_URL), originOf(env.RENDER_EXTERNAL_URL), ...String(env.PREVIEW_FRAME_ANCESTORS ?? '').split(/\s+/)].filter(Boolean);
  // shortcut: si el host de la app comparte dominio registrable con PREVIEW_HOST y se apaga el aislamiento, vuelve el riesgo de cookies
  // (el JS de un sitio puede escribir cookies del dominio padre); se compara por las dos últimas etiquetas, sin lista de sufijos públicos.
  const reg = (h) => h.split('.').slice(-2).join('.');
  const sharedDomain = Boolean(previewHost) && appHosts.some((h) => reg(h) === reg(previewHost));
  return { previewHost, enabled: Boolean(previewHost) && !problem, problem, isolate, frameAncestors: [...new Set(ancestors)], sharedDomain, appHosts };
}

function etagOf(row, probed = false) {
  const t = row.created_at ? new Date(row.created_at).getTime() : 0;
  return `W/"${row.size_bytes}-${t.toString(36)}${probed ? `-p${PROBE_VERSION}` : ''}"`;
}

/**
 * @param {{
 *   env?: object,
 *   resolveTarget: (token: string) => Promise<{ projectId: string, versionId: string|null, kind: string }|null>,
 *   makeSource: (target: object) => { stat(path: string): Promise<{ size_bytes: number, content_type: string, stored_in: 'files'|'bucket', created_at?: string }|null>,
 *                                      openText(path: string): Promise<Buffer|null>,
 *                                      openObject(path: string, range?: string): Promise<{ status: number, contentLength?: string, contentRange?: string, stream: import('node:stream').Readable }|null> },
 *   log?: (line: string) => void,
 *   now?: () => number,
 * }} deps
 */
export function createSitePreview({ env = process.env, resolveTarget, makeSource, log = console.log, now = Date.now, probe = () => false }) {
  let cfg = null;
  const config = () => {
    if (!cfg) {
      cfg = readPreviewConfig(env);
      if (cfg.problem) logError(`[preview] vistas previas APAGADAS: ${cfg.problem}`);
      else if (cfg.enabled && !cfg.isolate && cfg.sharedDomain) console.warn('[preview] AVISO: PREVIEW_ISOLATE apagado y las vistas previas comparten dominio con la app; un sitio subido podría escribir cookies del dominio. Úsalo solo con un dominio aparte.');
      else if (cfg.enabled) console.log(`[preview] activas en *.${cfg.previewHost} (aislamiento ${cfg.isolate ? 'ENCENDIDO' : 'apagado'})`);
    }
    return cfg;
  };

  // B6: índice del sitio por proyecto (una consulta trae todas las filas; vive 30 s o hasta que un escritor avise) y caché de textos
  // (clave proyecto+copia+ruta+ETag, con la sonda y la compresión ya aplicadas; se desaloja lo menos usado).
  const indexes = new Map();
  invalidators.add((pid) => indexes.delete(pid));
  async function lookup(t, source, path) {
    if (!source.list) return source.stat(path);
    let e = indexes.get(t.projectId);
    if (!e || e.exp <= now()) {
      const mine = e = { exp: now() + INDEX_TTL, p: source.list() };
      indexes.set(t.projectId, mine);
      mine.p.catch(() => { if (indexes.get(t.projectId) === mine) indexes.delete(t.projectId); });
    }
    const map = await e.p;
    return map ? (map.get(path) ?? null) : source.stat(path);
  }
  const texts = new Map();
  let textBytes = 0;
  const trim = (keep) => { for (const [k, v] of texts) { if (textBytes <= TEXT_CACHE_MAX) break; if (k !== keep) { texts.delete(k); textBytes -= v.size; } } };
  const textGet = (k) => { const e = texts.get(k); if (e) { texts.delete(k); texts.set(k, e); } return e; };
  function textPut(k, e) {
    const old = texts.get(k);
    if (old) { textBytes -= old.size; texts.delete(k); }
    texts.set(k, e); textBytes += e.size; trim(k);
  }

  // Caché corta de token → destino: positiva 60 s, negativa 10 s.
  const memo = new Map();
  async function target(token) {
    const hit = memo.get(token);
    if (hit && hit.exp > now()) return hit.value;
    const value = await resolveTarget(token);
    memo.set(token, { value, exp: now() + (value ? 60_000 : 10_000) });
    if (memo.size > 500) for (const k of memo.keys()) { memo.delete(k); if (memo.size <= 250) break; }
    return value;
  }

  function baseHeaders(res, c) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.removeHeader('Set-Cookie');
    if (c.isolate) {
      const csp = [SANDBOX];
      if (c.frameAncestors.length) csp.push(`frame-ancestors ${c.frameAncestors.join(' ')}`);
      res.setHeader('Content-Security-Policy', csp.join('; '));
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
  }
  const plain = (res, c, status, text) => { baseHeaders(res, c); res.status(status).type('text/plain; charset=utf-8').send(text); };

  async function handle(req, res, c, token) {
    const started = now();
    const tag = `${String(token ?? '').slice(0, 6) || '------'}…`;
    let src = null;   // MEDICIÓN TEMPORAL B6 (se quita con el bloque real): consultas a la base de esta petición
    const done = (status, path) => log(`[preview] ${tag} ${req.method} ${path} ${status} ${now() - started}ms${src?.queries !== undefined ? ` q=${src.queries}` : ''}`);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); plain(res, c, 405, 'Método no permitido'); return done(405, req.path); }
    const t = token ? await target(token) : null;
    if (!t) { plain(res, c, 404, 'No encontrado'); return done(404, req.path); }

    let pathname;
    try { pathname = decodeURIComponent(new URL(req.originalUrl ?? req.url, 'http://x').pathname); } catch { plain(res, c, 404, 'No encontrado'); return done(404, '(ruta inválida)'); }
    let rel = pathname.replace(/^\/+/, '');
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const n = normalizePath(rel);
    if (n.error) { plain(res, c, 404, 'No encontrado'); return done(404, '(ruta rechazada)'); }

    const source = src = makeSource(t);
    const row = await lookup(t, source, n.path);
    if (!row) { plain(res, c, 404, 'No encontrado'); return done(404, n.path); }

    // B3: con STATIC_EDIT_CHECKS la sonda se inserta SOLO aquí (respuesta HTTP de la vista previa); Publicar lee los bytes por otro camino.
    // shortcut: un HTML grande guardado en el almacén (stored_in 'bucket') se transmite sin sonda; subir si hace falta.
    const probed = Boolean(probe()) && t.kind === 'preview' && row.stored_in === 'files' && /^text\/html/i.test(row.content_type ?? '');
    const etag = etagOf(row, probed);
    baseHeaders(res, c);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache');
    const type = row.content_type || 'application/octet-stream';
    res.setHeader('Content-Type', TEXTUAL.test(type) ? `${type}; charset=utf-8` : type);
    if (COMPRESSIBLE.test(type)) res.setHeader('Vary', 'Accept-Encoding');
    if (req.headers['if-none-match'] === etag) { res.status(304).end(); return done(304, n.path); }

    if (row.stored_in === 'files') {
      const ck = `${t.projectId}\0${t.versionId ?? ''}\0${n.path}\0${etag}`;
      let e = textGet(ck);
      if (!e) {
        let raw = await source.openText(n.path);
        if (raw && probed) raw = Buffer.from(injectProbe(raw.toString('utf8')), 'utf8');
        if (!raw) { plain(res, c, 404, 'No encontrado'); return done(404, n.path); }
        e = { body: raw, size: raw.length };
        if (raw.length <= TEXT_FILE_MAX) textPut(ck, e);
      }
      let body = e.body;
      const enc = COMPRESSIBLE.test(type) && body.length >= 512 && texts.get(ck) === e ? pickEncoding(req.headers['accept-encoding']) : null;
      if (enc) {
        if (!e[enc]) { e[enc] = compress(enc, e.body); e.size += e[enc].length; textBytes += e[enc].length; trim(ck); }
        body = e[enc];
        res.setHeader('Content-Encoding', enc);
      }
      res.setHeader('Content-Length', String(body.length));
      res.status(200).end(req.method === 'HEAD' ? undefined : body);
      return done(200, n.path);
    }
    const range = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const obj = await source.openObject(n.path, range);
    if (!obj) { plain(res, c, 404, 'No encontrado'); return done(404, n.path); }
    res.setHeader('Accept-Ranges', 'bytes');
    if (obj.contentLength) res.setHeader('Content-Length', obj.contentLength);
    if (obj.contentRange) res.setHeader('Content-Range', obj.contentRange);
    res.status(obj.status);
    if (req.method === 'HEAD') { obj.stream.destroy(); res.end(); return done(obj.status, n.path); }
    obj.stream.on('error', () => res.destroy());
    obj.stream.pipe(res);
    res.on('close', () => obj.stream.destroy());
    return done(obj.status, n.path);
  }

  function middleware(req, res, next) {
    const c = config();
    if (!c.enabled) return next();
    const where = parseHost(req.headers.host, c.previewHost);
    if (where.kind === 'none') return next();
    // De aquí en adelante la petición NUNCA sale de este middleware (ni a /api, ni a dist, ni a /vendor).
    if (req.headers['x-forwarded-proto'] === 'http' && (req.method === 'GET' || req.method === 'HEAD')) {
      return res.redirect(301, `https://${hostOnly(req.headers.host)}${req.originalUrl ?? req.url}`);
    }
    handle(req, res, c, where.token).catch((err) => {
      logError('[preview] error:', err?.message ?? err);
      if (!res.headersSent) plain(res, c, 502, 'No disponible');
      else res.destroy();
    });
  }

  /**
   * GET /api/projects/:projectId/static-preview → la dirección que el estudio pone en su marco (crea el token la primera vez).
   * `ensureHost(projectId)` devuelve { kind } del proyecto y el token vivo (lo crea si falta).
   */
  function registerApi(app, { requireOwner, ensureHost, listFiles = null }) {
    app.get('/api/projects/:projectId/static-preview', async (req, res) => {
      try {
        const c = config();
        if (!c.enabled) return res.json({ available: false, reason: c.problem ? 'PREVIEW_HOST_INVALID' : 'NO_PREVIEW_HOST' });
        const { projectId } = req.params;
        if (!(await requireOwner(req, res, projectId))) return;
        const r = await ensureHost(projectId);
        if (!r) return res.status(404).json({ error: 'Proyecto no encontrado.', code: 'NOT_FOUND' });
        if (r.projectKind !== 'static') return res.status(409).json({ error: 'Este proyecto no es un sitio importado.', code: 'NOT_STATIC' });
        res.json({ available: true, url: `https://${r.token}.${c.previewHost}/`, isolated: c.isolate });
      } catch (err) {
        logError('[preview] static-preview failed:', err?.message ?? err);
        res.status(502).json({ error: 'No se pudo preparar la vista previa.', code: 'PREVIEW_FAILED' });
      }
    });

    // Las páginas (.html) del sitio, para el menú de la vista previa. Solo el dueño; nada de archivos de apoyo (vendor/, wyrd/) ni de otros tipos.
    app.get('/api/projects/:projectId/static-pages', async (req, res) => {
      try {
        const { projectId } = req.params;
        if (!listFiles) return res.json({ pages: [] });
        if (!(await requireOwner(req, res, projectId))) return;
        const r = await ensureHost(projectId);
        if (!r) return res.status(404).json({ error: 'Proyecto no encontrado.', code: 'NOT_FOUND' });
        if (r.projectKind !== 'static') return res.status(409).json({ error: 'Este proyecto no es un sitio importado.', code: 'NOT_STATIC' });
        const pages = (await listFiles(projectId)).map((f) => String(f.path)).filter((p) => /\.html?$/i.test(p) && !/^(vendor|wyrd)\//.test(p)).sort((x, y) => x.length - y.length || x.localeCompare(y)).slice(0, 200);
        res.json({ pages });
      } catch (err) {
        logError('[preview] static-pages failed:', err?.message ?? err);
        res.status(502).json({ error: 'No se pudo leer la lista de páginas.', code: 'PAGES_FAILED' });
      }
    });
  }

  return { middleware, registerApi, config };
}

// ---------------------------------------------------------------------------
// Acceso real: Supabase con llave de servicio. Los binarios se TRANSMITEN (stream) desde Storage; nunca se cargan enteros en memoria.
// ---------------------------------------------------------------------------
export function supabasePreviewStore({ getDb, getSupabaseUrl, getServiceKey, fetchImpl = fetch, makeFrozen = null }) {
  const db = () => { const d = getDb(); if (!d) throw new Error('Supabase no configurado'); return d; };
  const must = ({ error }) => { if (error) throw new Error(error.message); };

  async function resolveTarget(token) {
    const h = await db().from('forge_site_hosts').select('project_id, kind, version_id, revoked_at').eq('token', token).maybeSingle();
    must(h);
    if (!h.data || h.data.revoked_at) return null;
    const p = await db().from('forge_projects').select('kind').eq('id', h.data.project_id).maybeSingle();
    must(p);
    if (p.data?.kind !== 'static') return null;                       // un proyecto que no es 'static' no se sirve nunca
    if (h.data.kind === 'client' && (!h.data.version_id || !makeFrozen)) return null;   // una copia de cliente sin versión (o sin fuente) no se sirve: jamás cae al sitio vivo
    return { projectId: h.data.project_id, versionId: h.data.version_id ?? null, kind: h.data.kind };
  }

  /** El índice completo del sitio (lo usa Publicar, A3): ruta, tamaño, tipo y dónde vive cada archivo. */
  async function listSiteFiles(projectId) {
    const r = await db().from('forge_site_files').select('path, size_bytes, content_type, stored_in').eq('project_id', projectId);
    must(r);
    return r.data ?? [];
  }

  /** Abre un objeto del bucket por su llave completa (se transmite, nunca se carga entero). */
  async function openKey(key, range) {
    const url = `${getSupabaseUrl()}/storage/v1/object/authenticated/${SITE_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
    const k = getServiceKey();
    const up = await fetchImpl(url, { headers: { Authorization: `Bearer ${k}`, apikey: k, ...(range ? { Range: range } : {}) } });
    if (up.status === 404 || !up.body) return null;
    if (up.status !== 200 && up.status !== 206 && up.status !== 416) throw new Error(`Storage respondió ${up.status}`);
    return { status: up.status, contentLength: up.headers.get('content-length') ?? undefined, contentRange: up.headers.get('content-range') ?? undefined, stream: Readable.fromWeb(up.body) };
  }
  const frozen = makeFrozen ? makeFrozen({ openKey }) : null;

  // Sin versionId = el sitio vivo. Con versionId (kind 'client') = la copia congelada, que nunca lee forge_files.
  function makeSource(t) {
    if (t.kind === 'client' && t.versionId && frozen) return frozen(t);
    const pid = t.projectId;
    let queries = 0;
    return {
      get queries() { return queries; },
      /** B6: todo el índice del sitio en una consulta; null si pudo quedar truncado (tope de filas de la API) y se vuelve a stat por archivo. */
      async list() {
        queries++;
        const r = await db().from('forge_site_files').select('path, size_bytes, content_type, stored_in, created_at').eq('project_id', pid);
        must(r);
        const rows = r.data ?? [];
        return rows.length >= 1000 ? null : new Map(rows.map((x) => [x.path, x]));
      },
      async stat(path) {
        queries++;
        const r = await db().from('forge_site_files').select('size_bytes, content_type, stored_in, created_at').eq('project_id', pid).eq('path', path).maybeSingle();
        must(r);
        return r.data ?? null;
      },
      async openText(path) {
        queries++;
        const r = await db().from('forge_files').select('content').eq('project_id', pid).eq('path', path).maybeSingle();
        must(r);
        return r.data ? Buffer.from(r.data.content ?? '', 'utf8') : null;
      },
      async openObject(path, range) { return openKey(`${pid}/${path}`, range); },
    };
  }

  /** Token vivo de la dirección de estudio del proyecto; lo crea si falta. null si el proyecto no existe. */
  async function ensureHost(projectId) {
    const p = await db().from('forge_projects').select('id, kind').eq('id', projectId).maybeSingle();
    must(p);
    if (!p.data) return null;
    const find = async () => {
      const r = await db().from('forge_site_hosts').select('token').eq('project_id', projectId).eq('kind', 'preview').is('revoked_at', null).maybeSingle();
      must(r);
      return r.data?.token ?? null;
    };
    if (p.data.kind !== 'static') return { projectKind: p.data.kind, token: null };
    let token = await find();
    for (let i = 0; !token && i < 3; i++) {
      const ins = await db().from('forge_site_hosts').insert({ token: newToken(), project_id: projectId, kind: 'preview' });
      if (ins.error && ins.error.code !== '23505') throw new Error(ins.error.message);   // 23505 = otra petición ganó la carrera: se relee
      token = await find();
    }
    if (!token) throw new Error('No se pudo crear la dirección de vista previa');
    return { projectKind: 'static', token };
  }

  return { resolveTarget, makeSource, ensureHost, listSiteFiles };
}
