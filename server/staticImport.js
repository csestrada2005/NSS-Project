// Importar un sitio estático (zip hecho por Claude) como proyecto de Wyrd — bloque A1 (2026-11-10): sólo GUARDAR.
// El navegador abre el zip y manda archivo por archivo; aquí se vuelve a validar TODO (el navegador no es de fiar).
// Nada del zip se ejecuta ni se importa. La fila del proyecto NO la crea el servidor: la crea el navegador con la sesión del usuario
// (o crm_create_forge_project), así la regla «un dev no crea proyectos sueltos» se respeta sola.
import { STATIC_LIMITS, chooseStore, classifyPath, contentTypeFor, normalizePath } from '../src/utils/staticSite.js';
import { loggerFor } from './errorLog.js';
import { invalidateSitePreview } from './sitePreview.js';
import { mayEditProject } from './projectAccess.js';
import { chunks, selectAll } from './selectAll.js';
const logError = loggerFor('sitio');

export const SITE_BUCKET = 'site-files';
const DAY_MS = 24 * 60 * 60 * 1000;

const fail = (res, status, code, error) => res.status(status).json({ error, code });

/**
 * Las validaciones de UN archivo subido (ruta, tipo, package.json, vacío, tamaños, duplicado, topes del sitio). La usan la importación
 * y «Reemplazar diseño»: una sola fuente de reglas. `site` = archivos ya subidos. → { error, status, code } o { n, buffer, text, stored_in, content_type }.
 */
export function checkUpload(body, site) {
  const bad = (status, code, error) => ({ status, code, error });
  const { path: rawPath, data } = body ?? {};
  if (typeof rawPath !== 'string' || typeof data !== 'string') return bad(400, 'BAD_REQUEST', 'path y data (base64) son obligatorios.');
  const n = normalizePath(rawPath);
  if (n.error) return bad(400, 'BAD_PATH', `Ruta no permitida: ${n.error}.`);
  const c = classifyPath(n.path);
  if (c.action !== 'ok') return bad(400, 'BAD_TYPE', `«${n.path}» no es un archivo que Wyrd acepte en un sitio.`);
  if (n.path === 'package.json') return bad(400, 'PACKAGE_JSON', 'Este zip es un proyecto con código por compilar, no un sitio listo.');
  const buffer = Buffer.from(data, 'base64');
  if (buffer.length === 0) return bad(400, 'EMPTY', `«${n.path}» está vacío.`);
  if (buffer.length > STATIC_LIMITS.fileBytes) return bad(413, 'TOO_LARGE', `«${n.path}» pesa más de ${STATIC_LIMITS.fileBytes / (1024 * 1024)} MB.`);
  if (site.some((s) => s.path === n.path)) return bad(409, 'DUPLICATE', `«${n.path}» ya se subió.`);
  const total = site.reduce((s, f) => s + Number(f.size_bytes), 0);
  if (site.length + 1 > STATIC_LIMITS.files) return bad(413, 'TOO_MANY', `El sitio pasa de ${STATIC_LIMITS.files} archivos.`);
  if (total + buffer.length > STATIC_LIMITS.totalBytes) return bad(413, 'TOO_LARGE', `El sitio pasa de ${STATIC_LIMITS.totalBytes / (1024 * 1024)} MB.`);
  let text = null;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { /* no es texto válido: va al almacén */ }
  return { n, buffer, text, stored_in: chooseStore(n.path, buffer.length, { utf8: text !== null }), content_type: contentTypeFor(n.path) };
}

/**
 * @param {import('express').Express} app
 * @param {{ repo: () => object|null, requireOwner: (req, res, projectId) => Promise<boolean>, enabled: () => boolean, now?: () => number }} deps
 * `repo()`: acceso a la base y al almacén (supabaseSiteRepo en producción; uno en memoria en las pruebas).
 */
export function registerStaticImport(app, { repo, requireOwner, enabled, now = Date.now }) {
  // El modal pregunta una vez al abrirse si debe mostrar «Subir zip».
  app.get('/api/static-import/config', (_req, res) => res.json({ enabled: Boolean(enabled()) }));

  // Compuerta común: interruptor, dueño, base, proyecto vacío y tope diario. Devuelve { r, project } o null (ya respondió).
  async function gate(req, res) {
    if (!enabled()) { fail(res, 404, 'DISABLED', 'Esta función no está disponible.'); return null; }
    const { projectId } = req.params;
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const project = await r.getProject(projectId);
    if (!mayEditProject(req, project)) { fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.'); return null; }
    if (project.kind !== 'generated') { fail(res, 409, 'NOT_EMPTY', 'Este proyecto ya es un sitio importado.'); return null; }
    const recent = await r.countRecentStatic(project.user_id, new Date(now() - DAY_MS).toISOString());
    if (recent >= STATIC_LIMITS.dailyImports) {
      fail(res, 429, 'DAILY_LIMIT', `Llegaste al límite de ${STATIC_LIMITS.dailyImports} sitios importados por día. Intenta mañana.`);
      return null;
    }
    // «Vacío»: ningún archivo en forge_files que no sea de esta misma importación. Se revisa al EMPEZAR (aún sin archivos de la
    // importación): el navegador sube el primero solo y luego 4 a la vez, y a media subida un archivo recién guardado en forge_files
    // pero aún sin su fila en forge_site_files parecería «ajeno».
    const site = await r.listSiteFiles(projectId);
    const ours = new Set(site.filter((s) => s.stored_in === 'files').map((s) => s.path));
    if (site.length === 0 && (await r.listFilePaths(projectId)).some((p) => !ours.has(p))) { fail(res, 409, 'NOT_EMPTY', 'Este proyecto ya tiene archivos; sólo se importa a un proyecto vacío.'); return null; }
    return { r, project, site };
  }

  app.post('/api/projects/:projectId/static-import/files', async (req, res) => {
    try {
      const g = await gate(req, res);
      if (!g) return;
      const { r, site } = g;
      const { projectId } = req.params;
      const v = checkUpload(req.body, site);
      if (v.error) return fail(res, v.status, v.code, v.error);
      const { n, buffer, text, stored_in, content_type } = v;
      if (stored_in === 'files') await r.putText(projectId, n.path, text);
      else await r.putBinary(projectId, n.path, buffer, content_type);
      try {
        await r.addSiteFile({ project_id: projectId, path: n.path, size_bytes: buffer.length, content_type, stored_in });
      } catch (err) {
        if (stored_in === 'files') await r.removeText(projectId, [n.path]).catch(() => {});
        else await r.removeBinary(projectId, [n.path]).catch(() => {});
        throw err;
      }
      res.json({ ok: true, path: n.path, stored_in });
    } catch (err) {
      logError('[staticImport] file failed:', err?.message ?? err);
      fail(res, 502, 'UPLOAD_FAILED', 'No se pudo guardar el archivo.');
    }
  });

  // Último paso: comprueba que el sitio quedó completo y recién entonces lo marca 'static'.
  app.post('/api/projects/:projectId/static-import/finish', async (req, res) => {
    try {
      const g = await gate(req, res);
      if (!g) return;
      const { site } = g;
      if (!site.some((s) => s.path === 'index.html')) return fail(res, 400, 'NO_INDEX', 'Falta index.html en la raíz del sitio.');
      // Con 4 archivos a la vez, el tope por archivo puede pasarse por unos pocos: aquí se cuenta el total de verdad.
      if (site.length > STATIC_LIMITS.files) return fail(res, 413, 'TOO_MANY', `El sitio pasa de ${STATIC_LIMITS.files} archivos.`);
      if (site.reduce((s, f) => s + Number(f.size_bytes), 0) > STATIC_LIMITS.totalBytes) return fail(res, 413, 'TOO_LARGE', `El sitio pasa de ${STATIC_LIMITS.totalBytes / (1024 * 1024)} MB.`);
      if (!(await g.r.markStatic(req.params.projectId))) return fail(res, 409, 'NOT_EMPTY', 'Este proyecto ya es un sitio importado.');
      res.json({ ok: true, files: site.length });
    } catch (err) {
      logError('[staticImport] finish failed:', err?.message ?? err);
      fail(res, 502, 'FINISH_FAILED', 'No se pudo terminar la importación.');
    }
  });

  // Importación a medias: borra SOLO lo que esta importación subió (nunca otros archivos del proyecto). El navegador borra el proyecto.
  app.post('/api/projects/:projectId/static-import/abort', async (req, res) => {
    try {
      if (!enabled()) return fail(res, 404, 'DISABLED', 'Esta función no está disponible.');
      const { projectId } = req.params;
      if (!(await requireOwner(req, res, projectId))) return;
      const r = repo();
      if (!r) return fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.');
      const project = await r.getProject(projectId);
      if (!mayEditProject(req, project)) return fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.');
      if (project.kind !== 'generated') return fail(res, 409, 'ALREADY_STATIC', 'La importación ya terminó; no se puede cancelar.');
      const site = await r.listSiteFiles(projectId);
      await r.removeBinary(projectId, site.filter((s) => s.stored_in === 'bucket').map((s) => s.path));
      await r.removeText(projectId, site.filter((s) => s.stored_in === 'files').map((s) => s.path));
      await r.removeSiteFiles(projectId);
      res.json({ ok: true });
    } catch (err) {
      logError('[staticImport] abort failed:', err?.message ?? err);
      fail(res, 502, 'ABORT_FAILED', 'No se pudo limpiar la importación.');
    }
  });
}

/** El acceso real: Supabase con llave de servicio. Los errores se lanzan para que el endpoint responda 502. */
export function supabaseSiteRepo(db) {
  if (!db) return null;
  const ok = ({ error }) => { if (error) throw new Error(error.message); };
  const keyOf = (projectId, path) => `${projectId}/${path}`;
  let bucketReady = null;
  const ensureBucket = () => {
    if (!bucketReady) {
      bucketReady = (async () => {
        const { data } = await db.storage.getBucket(SITE_BUCKET);
        if (data) return;
        const { error } = await db.storage.createBucket(SITE_BUCKET, { public: false, fileSizeLimit: STATIC_LIMITS.fileBytes });
        if (error && !/already exists/i.test(error.message)) throw error;
      })().catch((err) => { bucketReady = null; throw err; });
    }
    return bucketReady;
  };
  return {
    async getProject(id) {
      const r = await db.from('forge_projects').select('id, user_id, kind').eq('id', id).maybeSingle();
      ok(r);                                   // sin la migración (columna kind) falla aquí con 502, no como «proyecto no encontrado»
      return r.data ?? null;
    },
    async countRecentStatic(userId, sinceIso) {
      const r = await db.from('forge_projects').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('kind', 'static').gte('created_at', sinceIso);
      ok(r);
      return r.count ?? 0;
    },
    async listSiteFiles(projectId) {
      const r = await selectAll(() => db.from('forge_site_files').select('path, size_bytes, stored_in').eq('project_id', projectId));
      ok(r);
      return r.data ?? [];
    },
    async listFilePaths(projectId) {
      const r = await selectAll(() => db.from('forge_files').select('path').eq('project_id', projectId));
      ok(r);
      return (r.data ?? []).map((x) => x.path);
    },
    async putText(projectId, path, content) {
      ok(await db.from('forge_files').upsert({ project_id: projectId, path, content }, { onConflict: 'project_id,path' }));
      invalidateSitePreview(projectId);
    },
    async removeText(projectId, paths) {
      if (paths.length === 0) return;
      for (const part of chunks(paths)) ok(await db.from('forge_files').delete().eq('project_id', projectId).in('path', part));
      invalidateSitePreview(projectId);
    },
    async putBinary(projectId, path, buffer, contentType) {
      await ensureBucket();
      ok(await db.storage.from(SITE_BUCKET).upload(keyOf(projectId, path), buffer, { contentType, upsert: false, cacheControl: '3600' }));
      invalidateSitePreview(projectId);
    },
    async removeBinary(projectId, paths) {
      if (paths.length === 0) return;
      await ensureBucket();
      for (const part of chunks(paths)) ok(await db.storage.from(SITE_BUCKET).remove(part.map((p) => keyOf(projectId, p))));
      invalidateSitePreview(projectId);
    },
    async addSiteFile(row) { ok(await db.from('forge_site_files').insert(row)); invalidateSitePreview(row.project_id); },
    async removeSiteFiles(projectId) { ok(await db.from('forge_site_files').delete().eq('project_id', projectId)); invalidateSitePreview(projectId); },
    async markStatic(projectId) {
      const r = await db.from('forge_projects').update({ kind: 'static' }).eq('id', projectId).eq('kind', 'generated').select('id');
      ok(r);
      return (r.data ?? []).length === 1;
    },
  };
}
