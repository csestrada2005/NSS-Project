// Publicar a producción un proyecto 'static' (sitio importado de un zip) — A3 (2026-11-10).
//
// Publicar un proyecto Vite reescribe package.json, mete Tailwind y el cliente de Supabase y corre `vite build`. Un sitio importado no tiene
// nada de eso: se publica TAL CUAL, sin compilar. Este archivo NO toca el camino de los proyectos generados: el middleware se registra
// ANTES del endpoint de siempre y solo atiende proyectos con kind = 'static'; para cualquier otro llama a next().
//
// Seguridad del paquete (decisión D1): TODO el sitio va bajo `public/` con outputDirectory = public. Vercel lee `vercel.json`, `package.json`
// y la carpeta `api/` de la RAÍZ del despliegue; un zip con esos nombres queda como un archivo suelto más (public/vercel.json, public/api/x.js)
// y no se ejecuta ni cambia la configuración. En la raíz solo van los archivos que arma este módulo (ninguno).
//
// Los archivos se suben UNO POR UNO por huella (POST /v2/files) y el despliegue solo lleva referencias: un sitio de 25 MB no cabe seguro
// en el cuerpo de una sola petición.
import crypto from 'node:crypto';
import { pickProjectUrl } from './vercelDeployUrl.js';
import { isPublishable } from '../src/utils/staticSite.js';
import { loggerFor } from './errorLog.js';
import { injectVisitTag } from './siteVisits.js';
import { injectHeadTag } from './searchConsole.js';
const logError = loggerFor('sitio');

export const PUBLISH_DIR = 'public';

// ---------------------------------------------------------------------------
// Revisión de secretos filtrados (decisión A1). El revisor de seguridad de Wyrd solo mira archivos bajo src/, así que en un sitio importado
// no miraba NADA; esta revisión busca llaves secretas de formato conocido en todo el texto del sitio. Nunca devuelve el valor encontrado.
// Los patrones se arman por partes a propósito: este archivo no debe contener prefijos de llaves completos (regla de CLAUDE.md).
// ---------------------------------------------------------------------------
const re = (...parts) => new RegExp(parts.join(''));
const SECRET_PATTERNS = [
  { id: 'stripe_secret', re: re('\\b[sr]k', '_li', 've_[0-9A-Za-z]{16,}') },
  { id: 'anthropic_key', re: re('\\bsk', '-ant-[A-Za-z0-9_-]{20,}') },
  { id: 'openai_key', re: re('\\bsk', '-proj-[A-Za-z0-9_-]{20,}') },
  { id: 'aws_access_key', re: re('\\bAK', 'IA[0-9A-Z]{16}\\b') },
  { id: 'github_token', re: re('\\bgh[pousr]', '_[A-Za-z0-9]{36,}\\b') },
  { id: 'github_token', re: re('\\bgithub', '_pat_[A-Za-z0-9_]{50,}') },
  { id: 'slack_token', re: re('\\bxo', 'x[baprs]-[0-9A-Za-z-]{10,}') },
  { id: 'private_key', re: re('-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIV', 'ATE KEY-----') },
];
const JWT_RE = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;
const TEXTUAL = /^(text\/|application\/(json|javascript|xml|manifest\+json)|image\/svg\+xml)/;
export const isTextual = (contentType) => TEXTUAL.test(String(contentType ?? ''));

function jwtRole(payloadB64) {
  try { return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))?.role ?? null; } catch { return null; }
}

/** @param {{ path: string, text: string }[]} files → hallazgos graves { severity, kind: 'static_secret', path, identifier } (uno por archivo y tipo). */
export function scanSecrets(files) {
  const out = [];
  const seen = new Set();
  const add = (path, identifier) => { const k = `${path}\u0000${identifier}`; if (!seen.has(k)) { seen.add(k); out.push({ severity: 'grave', kind: 'static_secret', path, identifier }); } };
  for (const f of files) {
    const text = String(f.text ?? '');
    for (const p of SECRET_PATTERNS) if (p.re.test(text)) add(f.path, p.id);
    // La llave pública (anon) de Supabase es un JWT normal y NO se marca; la de rol de servicio sí.
    for (const m of text.matchAll(JWT_RE)) if (jwtRole(m[1]) === 'service_role') { add(f.path, 'service_role'); break; }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Paquete para Vercel
// ---------------------------------------------------------------------------
export const GENERIC_404 = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>404</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;color:#222;background:#fafafa;text-align:center}a{color:inherit}</style></head>
<body><main><h1>404</h1><p>Página no encontrada · Page not found</p><p><a href="/">Volver al inicio · Back to home</a></p></main></body></html>
`;

const sha1 = (bytes) => crypto.createHash('sha1').update(bytes).digest('hex');

/** @param {{ path: string, bytes: Buffer }[]} files → [{ file: 'public/<ruta>', bytes, size, sha }]. Agrega un 404.html de Wyrd solo si el sitio no trae el suyo. */
export function planStaticFiles(files) {
  const list = files.map((f) => ({ path: f.path, bytes: f.bytes }));
  if (!list.some((f) => f.path === '404.html')) list.push({ path: '404.html', bytes: Buffer.from(GENERIC_404, 'utf8') });
  return list.map((f) => ({ file: `${PUBLISH_DIR}/${f.path}`, bytes: f.bytes, size: f.bytes.length, sha: sha1(f.bytes) }));
}

const POLL_MS = 3000;
const POLL_TRIES = 20;
const fail = (status, body) => ({ ok: false, status, body });

/**
 * @param {{
 *   projectId: string,
 *   rows: { path: string, content_type: string, stored_in: string }[],
 *   readBytes: (row: object) => Promise<Buffer|null>,
 *   vercel: { token: string, apiUrl: (path: string) => string, fetchImpl?: typeof fetch },
 *   sleep?: (ms: number) => Promise<void>,
 *   now?: () => number,
 *   visitTag?: string | null,   // B7a: contador de visitas; va en cada .html publicado (null = apagado)
 *   homeHeadTag?: string | null,   // B9c: etiqueta de verificación de Google; solo en el <head> de index.html
 *   ownOrigin?: string | null,   // W5: dominio propio activo (https://dominio); null = sin dominio
 * }} a
 * @returns {Promise<{ ok: true, deploymentUrl: string, deploymentId: string, files: number } | { ok: false, status: number, body: object }>}
 */
/**
 * Paso 1 de publicar, igual para Vercel y para Cloudflare (CF1): leer todo, revisar secretos y poner contador, etiqueta de Google y dominio.
 * @returns {Promise<{ ok: true, files: { path: string, bytes: Buffer, textual: boolean, type: string }[] } | { ok: false, status: number, body: object }>}
 */
export async function prepareStaticFiles({ projectId, rows: allRows, readBytes, now = Date.now, visitTag = null, homeHeadTag = null, ownOrigin = null }) {
  const rows = allRows.filter((r) => isPublishable(r.path));
  if (!rows.some((r) => r.path === 'index.html')) return fail(400, { error: 'El sitio importado no tiene index.html.', code: 'NO_INDEX' });

  // 1. Leer todo (≤ 25 MB por las reglas de la importación) y revisar secretos ANTES de hablar con Vercel.
  const files = [];
  for (const row of rows) {
    const bytes = await readBytes(row);
    if (!bytes) return fail(502, { error: `Falta el archivo «${row.path}» en el almacén del proyecto.`, code: 'MISSING_FILE' });
    files.push({ path: row.path, bytes, textual: isTextual(row.content_type), type: row.content_type });
  }
  const findings = scanSecrets(files.filter((f) => f.textual).map((f) => ({ path: f.path, text: f.bytes.toString('utf8') })));
  if (findings.length > 0) return fail(422, { error: 'security', findings, database: 'none', checkedAt: new Date(now()).toISOString() });

  // B7a: el contador entra después de revisar secretos y solo en lo publicado (los archivos guardados no cambian).
  if (visitTag) for (const f of files) if (/\.html?$/i.test(f.path)) f.bytes = Buffer.from(injectVisitTag(f.bytes.toString('utf8'), visitTag), 'utf8');
  const home = homeHeadTag && files.find((f) => f.path === 'index.html');
  if (home) home.bytes = Buffer.from(injectHeadTag(home.bytes.toString('utf8'), homeHeadTag), 'utf8');
  // W5: con dominio propio, las direcciones *.vercel.app de ESTE proyecto (Wyrd las quita al activarse el dominio) pasan al dominio en lo
  // publicado: og:image, canonical y sitemap escritos antes del dominio siguen sirviendo. Los archivos guardados no cambian.
  if (ownOrigin) {
    const old = new RegExp(`https?://nebu-${projectId.replace(/[^a-z0-9-]/gi, '')}(?:-[a-z0-9-]+)?\\.vercel\\.app`, 'gi');
    for (const f of files) if (f.textual) { const t = f.bytes.toString('utf8'); const n = t.replace(old, ownOrigin); if (n !== t) f.bytes = Buffer.from(n, 'utf8'); }
  }

  return { ok: true, files };
}

export async function deployStaticSite({ projectId, rows: allRows, readBytes, vercel, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, visitTag = null, homeHeadTag = null, ownOrigin = null }) {
  const fetchImpl = vercel.fetchImpl ?? fetch;
  const prep = await prepareStaticFiles({ projectId, rows: allRows, readBytes, now, visitTag, homeHeadTag, ownOrigin });
  if (!prep.ok) return prep;
  const { files } = prep;

  // 2. Subir cada archivo por huella (primero los archivos, después el despliegue).
  const plan = planStaticFiles(files);
  for (const f of plan) {
    const up = await fetchImpl(vercel.apiUrl('/v2/files'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${vercel.token}`, 'Content-Type': 'application/octet-stream', 'x-vercel-digest': f.sha },
      body: f.bytes,
    });
    if (!up.ok) {
      logError(`[deploy] static ${projectId} · Vercel rechazó ${f.file}: ${up.status}`);
      return fail(502, { error: `No se pudo subir «${f.file.slice(PUBLISH_DIR.length + 1)}» a Vercel.`, code: 'UPLOAD_FAILED' });
    }
  }

  // 3. Crear el despliegue de producción: sin build, sin framework, sirviendo public/.
  const dep = await fetchImpl(vercel.apiUrl('/v13/deployments'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${vercel.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: `nebu-${projectId}`,
      files: plan.map((f) => ({ file: f.file, sha: f.sha, size: f.size })),
      projectSettings: { framework: null, buildCommand: null, installCommand: null, outputDirectory: PUBLISH_DIR },
      target: 'production',
    }),
  });
  if (!dep.ok) {
    const err = await dep.json().catch(() => ({}));
    return fail(502, { error: err?.error?.message || 'Vercel deployment failed' });
  }
  const created = await dep.json();
  const deploymentId = created.id;
  const inspectorUrl = typeof created.inspectorUrl === 'string' ? created.inspectorUrl : null;

  // 4. Esperar a READY (máx. 60 s). La dirección del proyecto es pública y fija; la de la versión queda tras el login de Vercel.
  const status = async () => (await fetchImpl(vercel.apiUrl(`/v13/deployments/${deploymentId}`), { headers: { Authorization: `Bearer ${vercel.token}` } })).json();
  for (let i = 0; i < POLL_TRIES; i++) {
    await sleep(POLL_MS);
    const s = await status();
    if (s.readyState === 'READY') {
      let projectUrl = pickProjectUrl(s);
      if (!projectUrl) { await sleep(POLL_MS); projectUrl = pickProjectUrl(await status().catch(() => null)); }
      return { ok: true, deploymentUrl: projectUrl ?? `https://${s.url}`, deploymentId, files: plan.length };
    }
    if (s.readyState === 'ERROR') return fail(502, { error: 'Vercel deployment failed during build', inspectorUrl });
  }
  return fail(504, { error: 'Deployment timed out', inspectorUrl });
}

/**
 * Middleware de POST /api/deploy/:projectId. Va ANTES del endpoint de siempre: un proyecto que no es 'static' pasa tal cual (next()).
 * @param {{
 *   getKind: (projectId: string) => Promise<string|null>,
 *   requireOwner: (req, res, projectId: string) => Promise<boolean>,
 *   vercel: () => ({ token: string, apiUrl: (p: string) => string, fetchImpl?: typeof fetch } | null),
 *   listSiteFiles: (projectId: string) => Promise<object[]>,
 *   readBytes: (projectId: string, row: object) => Promise<Buffer|null>,
 *   saveDeployment: (projectId: string, url: string) => Promise<void>,
 *   siteUrlFor: (projectId: string, deploymentUrl: string) => Promise<string>,
 *   sleep?: (ms: number) => Promise<void>,
 * }} deps
 */
export function createStaticDeploy({ getKind, requireOwner, vercel, listSiteFiles, readBytes, saveDeployment, siteUrlFor, sleep, beforeDeploy = null, visitTagFor = null, homeHeadTagFor = null, ownOriginFor = null, siteHostFor = null, cf = () => null }) {
  return async function staticDeploy(req, res, next) {
    const { projectId } = req.params;
    let kind = null;
    try { kind = await getKind(projectId); } catch { /* sin saber el tipo: el camino de siempre */ }
    if (kind !== 'static') return next();
    // CF1: los proyectos marcados 'cloudflare' se publican en el servidor de sitios; sin poder leer la marca, Vercel como siempre.
    const host = siteHostFor ? await siteHostFor(projectId).catch(() => null) : null;
    if (host === 'cloudflare') return publishCf(req, res, projectId);
    try {
      const v = vercel();
      if (!v) return res.status(503).json({ error: 'Deployment service not configured' });
      if (!(await requireOwner(req, res, projectId))) return;
      const started = Date.now();
      // A5: la librería de la base siempre es la de Wyrd. Si no se pudo reescribir, se avisa en el registro y se sigue (publicar no se rompe).
      if (beforeDeploy) await beforeDeploy(projectId).catch((e) => logError('[deploy] static: no se pudo actualizar la librería de la base:', e?.message ?? e));
      const rows = await listSiteFiles(projectId);
      const visitTag = visitTagFor ? await visitTagFor(projectId).catch(() => null) : null;   // sin poder leer el interruptor: se publica sin contador
      const homeHeadTag = homeHeadTagFor ? await homeHeadTagFor(projectId).catch(() => null) : null;   // sin leerla: se publica sin verificación
      const ownOrigin = ownOriginFor ? await ownOriginFor(projectId).catch(() => null) : null;   // sin leerlo: se publica tal cual
      const r = await deployStaticSite({ projectId, rows, readBytes: (row) => readBytes(projectId, row), vercel: v, sleep, visitTag, homeHeadTag, ownOrigin });
      if (!r.ok) {
        console.log(`[deploy] static ${projectId} · no se publicó (${r.body.code ?? r.body.error})`);
        return res.status(r.status).json(r.body);
      }
      await saveDeployment(projectId, r.deploymentUrl);
      console.log(`[deploy] static ${projectId} · ${r.files} archivos publicados en ${Math.round((Date.now() - started) / 1000)}s`);
      return res.json({ url: await siteUrlFor(projectId, r.deploymentUrl), deploymentId: r.deploymentId });
    } catch (err) {
      logError('[deploy] static error:', err?.message ?? err);
      return res.status(500).json({ error: 'Deployment failed' });
    }
  };

  async function publishCf(req, res, projectId) {
    try {
      const sites = cf();
      if (!sites) return res.status(503).json({ error: 'El servicio de sitios no está configurado.', code: 'SITES_UNAVAILABLE' });
      if (!(await requireOwner(req, res, projectId))) return;
      const started = Date.now();
      const origin = ownOriginFor ? await ownOriginFor(projectId).catch(() => null) : null;
      if (!origin) return res.status(409).json({ error: 'Conecta un dominio para publicar.', code: 'NO_DOMAIN' });
      if (beforeDeploy) await beforeDeploy(projectId).catch((e) => logError('[deploy] static: no se pudo actualizar la librería de la base:', e?.message ?? e));
      const rows = await listSiteFiles(projectId);
      const visitTag = visitTagFor ? await visitTagFor(projectId).catch(() => null) : null;
      const homeHeadTag = homeHeadTagFor ? await homeHeadTagFor(projectId).catch(() => null) : null;
      const prep = await prepareStaticFiles({ projectId, rows, readBytes: (row) => readBytes(projectId, row), visitTag, homeHeadTag, ownOrigin: origin });
      if (!prep.ok) {
        console.log(`[sitios-cf] ${projectId} · no se publicó (${prep.body.code ?? prep.body.error})`);
        return res.status(prep.status).json(prep.body);
      }
      const r = await sites.publish({ projectId, files: prep.files, fallback404: Buffer.from(GENERIC_404, 'utf8') });
      await saveDeployment(projectId, origin);
      console.log(`[sitios-cf] ${projectId} · ${r.files} archivos en ${Math.round((Date.now() - started) / 1000)}s`);
      return res.json({ url: origin, deploymentId: null });
    } catch (err) {
      logError('[sitios-cf] publicar falló:', err?.code ?? err?.message ?? err);
      // CF2: con código, el motivo de Cloudflare («r2 put 403») va a la pantalla; nunca lleva la llave.
      return res.status(502).json({ error: `No se pudo publicar el sitio${err?.code ? ` (${err.message})` : ''}.`, code: err?.code ?? 'PUBLISH_FAILED' });
    }
  }
}
