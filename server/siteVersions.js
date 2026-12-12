// Copia congelada «para el cliente» de un sitio importado — CL-1 (2026-11-13).
//
// Congelar = copiar TODOS los archivos del sitio a site-files/versions/<versionId>/<ruta exacta> (texto de forge_files y binarios del
// almacén) más versions/<versionId>.json con { path, content_type, size_bytes } de cada uno. La copia se sirve SOLO desde ahí.
// El manifest va fuera de la carpeta para que un sitio con su propio `manifest.json` no choque con él.
// Una dirección = una fila de forge_site_hosts (kind='client', version_id). UNA copia viva por proyecto (índice único parcial).
import crypto from 'node:crypto';
import { STATIC_LIMITS, isPublishable } from '../src/utils/staticSite.js';
import { SITE_BUCKET } from './staticImport.js';
import { newToken } from './sitePreview.js';
import { loggerFor } from './errorLog.js';
import { mayEditProject } from './projectAccess.js';
import { selectAll } from './selectAll.js';
const logError = loggerFor('sitio');

const keyOf = (versionId, path) => `versions/${versionId}/${path}`;
const manifestKey = (versionId) => `versions/${versionId}.json`;
const fail = (res, status, code, error) => res.status(status).json({ error, code });
const TOKEN_RE = /^[a-z2-7]{26}$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

/** Borra una copia (sus archivos y su manifest) sin lanzar: es limpieza, no puede tumbar lo que ya quedó bien. */
async function dropVersion(repo, versionId) {
  try {
    const m = await repo.getManifest(versionId);
    await repo.removeVersion(versionId, (m?.files ?? []).map((f) => f.path));
  } catch (err) {
    logError('[siteVersions] limpieza fallida:', err?.message ?? err);
  }
}

export function registerSiteVersions(app, { repo, requireOwner, enabled, previewEnabled = () => true, previewHost = () => null }) {
  // previewHost: el panel del cliente arma «https://<token>.<previewHost>/» con esto (no va escrito en el código). Siempre se devuelve: un enlace ya publicado debe abrir aunque la bandera se apague.
  app.get('/api/static-client-version/config', (_req, res) => res.json({ enabled: Boolean(enabled()), previewHost: previewEnabled() ? (previewHost() || null) : null }));
  const busy = new Set();                                               // una congelación a la vez por proyecto

  app.post('/api/projects/:projectId/client-version', async (req, res) => {
    const { projectId } = req.params;
    let locked = false;
    try {
      if (!enabled()) return fail(res, 404, 'DISABLED', 'Esta función no está disponible.');
      if (!previewEnabled()) return fail(res, 503, 'NO_PREVIEW_HOST', 'Las direcciones de vista previa no están configuradas.');
      if (!(await requireOwner(req, res, projectId))) return;
      const r = repo();
      if (!r) return fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.');
      const project = await r.getProject(projectId);
      if (!mayEditProject(req, project)) return fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.');
      if (project.kind !== 'static') return fail(res, 409, 'NOT_STATIC', 'Este proyecto no es un sitio importado.');
      if (busy.has(projectId)) return fail(res, 409, 'BUSY', 'Ya se está publicando este proyecto. Espera un momento.');
      busy.add(projectId); locked = true;

      const site = (await r.listSiteFiles(projectId)).filter((f) => isPublishable(f.path));
      const total = site.reduce((n, f) => n + (f.size_bytes ?? 0), 0);
      if (site.length === 0) return fail(res, 409, 'EMPTY', 'El sitio no tiene archivos.');
      if (site.length > STATIC_LIMITS.files || total > STATIC_LIMITS.totalBytes) return fail(res, 413, 'TOO_BIG', 'El sitio excede el tamaño permitido.');

      const versionId = crypto.randomUUID();
      const done = [];
      try {
        for (const f of site) {                                         // uno a uno, sin cargar archivos grandes en memoria
          if (f.stored_in === 'bucket') await r.copyBinary(projectId, f.path, versionId);
          else {
            const text = await r.readText(projectId, f.path);
            if (text === null) throw new Error(`falta el archivo ${f.path}`);
            await r.putObject(versionId, f.path, Buffer.from(text, 'utf8'), f.content_type);
          }
          done.push(f.path);
        }
        await r.putManifest(versionId, { version: 1, created_at: new Date().toISOString(), files: site.map((f) => ({ path: f.path, content_type: f.content_type, size_bytes: f.size_bytes })) });
      } catch (err) {
        await r.removeVersion(versionId, done).catch(() => {});
        throw err;
      }

      // La nueva ya está lista: ahora sí se retira la anterior.
      const old = await r.liveClientHost(projectId);
      if (old) await r.revokeHost(old.token);
      const token = newToken();
      try {
        await r.insertHost(token, projectId, versionId);
      } catch (err) {
        if (old) await r.unrevokeHost(old.token).catch(() => {});
        await dropVersion(r, versionId);
        throw err;
      }
      if (old?.version_id) await dropVersion(r, old.version_id);
      console.log(`[client-version] project=${projectId.slice(0, 8)} files=${site.length} bytes=${total}`);
      res.json({ token });
    } catch (err) {
      logError('[client-version] freeze failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'FREEZE_FAILED', 'No se pudo congelar la copia del sitio.');
    } finally {
      if (locked) busy.delete(projectId);
    }
  });

  // Deshace una congelación cuya fila no se pudo guardar (o la quita). Idempotente.
  app.delete('/api/projects/:projectId/client-version/:token', async (req, res) => {
    try {
      if (!enabled()) return fail(res, 404, 'DISABLED', 'Esta función no está disponible.');
      const { projectId, token } = req.params;
      if (!TOKEN_RE.test(token)) return fail(res, 404, 'NOT_FOUND', 'Copia no encontrada.');
      if (!(await requireOwner(req, res, projectId))) return;
      const r = repo();
      if (!r) return fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.');
      const project = await r.getProject(projectId);
      if (!mayEditProject(req, project)) return fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.');
      const host = await r.getHost(token);
      if (!host || host.kind !== 'client' || host.project_id !== projectId) return fail(res, 404, 'NOT_FOUND', 'Copia no encontrada.');
      if (!host.revoked_at) await r.revokeHost(token);
      if (host.version_id) await dropVersion(r, host.version_id);
      res.json({ ok: true });
    } catch (err) {
      logError('[client-version] delete failed:', err?.message ?? err);
      fail(res, 502, 'DELETE_FAILED', 'No se pudo borrar la copia.');
    }
  });
}

/**
 * Fuente de lectura de una copia congelada (la que server/sitePreview.js recibe en `makeFrozen`). Todo se transmite desde Storage
 * (stored_in 'bucket' siempre: así no lleva sonda y no se carga ningún archivo en memoria). Nunca toca forge_files.
 * `openKey(key, range)` abre un objeto del bucket (misma función que usa la vista previa viva).
 */
export function makeFrozenSource({ openKey }) {
  const manifests = new Map();                                          // versionId → Promise<{ created_at, byPath }>; una copia no cambia nunca
  const load = (versionId) => {
    if (!UUID_RE.test(versionId)) return Promise.resolve(null);
    let p = manifests.get(versionId);
    if (!p) {
      p = (async () => {
        const obj = await openKey(manifestKey(versionId));
        if (!obj) return null;
        const chunks = [];
        for await (const c of obj.stream) chunks.push(c);
        const m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return { created_at: m.created_at, byPath: new Map(m.files.map((f) => [f.path, f])) };
      })().catch((err) => { manifests.delete(versionId); throw err; });
      manifests.set(versionId, p);
      if (manifests.size > 50) manifests.delete(manifests.keys().next().value);
    }
    return p;
  };
  return (target) => ({
    async stat(path) {
      const m = await load(target.versionId);
      const f = m?.byPath.get(path);
      return f ? { size_bytes: f.size_bytes, content_type: f.content_type, stored_in: 'bucket', created_at: m.created_at } : null;
    },
    async openText() { return null; },
    async openObject(path, range) { return openKey(keyOf(target.versionId, path), range); },
  });
}

/** El acceso real a Supabase (llave de servicio). Los errores se lanzan para que el endpoint responda 502. */
export function supabaseVersionsRepo(db) {
  if (!db) return null;
  const ok = ({ error }) => { if (error) throw new Error(error.message); };
  const bucket = () => db.storage.from(SITE_BUCKET);
  return {
    async getProject(id) {
      const r = await db.from('forge_projects').select('id, user_id, kind').eq('id', id).maybeSingle();
      ok(r);
      return r.data ?? null;
    },
    async listSiteFiles(projectId) {
      const r = await selectAll(() => db.from('forge_site_files').select('path, size_bytes, content_type, stored_in').eq('project_id', projectId));
      ok(r);
      return r.data ?? [];
    },
    async readText(projectId, path) {
      const r = await db.from('forge_files').select('content').eq('project_id', projectId).eq('path', path).maybeSingle();
      ok(r);
      return r.data ? (r.data.content ?? '') : null;
    },
    async copyBinary(projectId, path, versionId) { ok(await bucket().copy(`${projectId}/${path}`, keyOf(versionId, path))); },
    async putObject(versionId, path, buffer, contentType) { ok(await bucket().upload(keyOf(versionId, path), buffer, { contentType, upsert: false, cacheControl: '3600' })); },
    async putManifest(versionId, manifest) { ok(await bucket().upload(manifestKey(versionId), Buffer.from(JSON.stringify(manifest), 'utf8'), { contentType: 'application/json', upsert: false })); },
    async getManifest(versionId) {
      const { data, error } = await bucket().download(manifestKey(versionId));
      if (error || !data) return null;
      return JSON.parse(await data.text());
    },
    async removeVersion(versionId, paths) {
      const keys = [...paths.map((p) => keyOf(versionId, p)), manifestKey(versionId)];
      for (let i = 0; i < keys.length; i += 100) ok(await bucket().remove(keys.slice(i, i + 100)));
    },
    async liveClientHost(projectId) {
      const r = await db.from('forge_site_hosts').select('token, version_id').eq('project_id', projectId).eq('kind', 'client').is('revoked_at', null).maybeSingle();
      ok(r);
      return r.data ?? null;
    },
    async getHost(token) {
      const r = await db.from('forge_site_hosts').select('token, project_id, kind, version_id, revoked_at').eq('token', token).maybeSingle();
      ok(r);
      return r.data ?? null;
    },
    async revokeHost(token) { ok(await db.from('forge_site_hosts').update({ revoked_at: new Date().toISOString() }).eq('token', token)); },
    async unrevokeHost(token) { ok(await db.from('forge_site_hosts').update({ revoked_at: null }).eq('token', token)); },
    async insertHost(token, projectId, versionId) { ok(await db.from('forge_site_hosts').insert({ token, project_id: projectId, kind: 'client', version_id: versionId })); },
  };
}
