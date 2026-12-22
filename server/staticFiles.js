// B-1 (2026-12-22, Samuel): archivos del sitio SIN la IA de Wyrd. Claude (por el MCP) lee, busca y cambia los archivos él mismo, así un
// fallo de la API de Anthropic (sin saldo) no deja el sitio sin editar. Mismas reglas que el chat (createWorkspace: rutas editables,
// topes, nada en vendor/, lib/ ni wyrd/), el mismo candado de un retoque a la vez y una versión en el historial antes de cada cambio.
import { createWorkspace, pickEditable, syntaxErrors, truncationError, cleanAssetName } from './staticEdit.js';
import { injectDbTags, DB_TAG_ATTR } from './staticDb.js';
import { processUpload } from './assets.js';
import { STATIC_LIMITS, classifyPath, contentTypeFor } from '../src/utils/staticSite.js';
import { mayEditProject } from './projectAccess.js';
import { selectAll } from './selectAll.js';
import { loggerFor } from './errorLog.js';

const logError = loggerFor('sitio');
export const FILES_LIMITS = { readChars: 15000, changes: 50 };
const fail = (res, status, code, error, extra = {}) => res.status(status).json({ error, code, ...extra });
const bytes = (s) => Buffer.byteLength(s, 'utf8');
const isHtml = (p) => /\.html?$/i.test(p);

/** El mismo árbol que guarda el estudio (mapToFileSystemTree de src/utils/context.ts): lo lee «Historial». */
export function toFileTree(files) {
  const tree = {};
  for (const [path, contents] of files) {
    const parts = path.split('/');
    let cur = tree;
    parts.forEach((part, i) => {
      if (i === parts.length - 1) cur[part] = { file: { contents } };
      else cur = (cur[part] ??= { directory: {} }).directory;
    });
  }
  return tree;
}

/**
 * Aplica la lista de cambios a la copia de trabajo. Cada cambio: { path, content } (archivo completo: nuevo o reemplazo),
 * { path, old, new } (un fragmento exacto), { path, delete: true } o { everywhere: true, old, new, regex?, ext? } (en todo el sitio).
 * → { errors: string[], notes: string[] }
 */
export function applyChanges(ws, originals, changes) {
  const errors = [];
  const notes = [];
  changes.forEach((c, i) => {
    const at = `cambio ${i + 1}`;
    if (!c || typeof c !== 'object') return errors.push(`${at}: debe ser un objeto.`);
    let r;
    if (c.everywhere === true) r = ws.replaceEverywhere(c.old, c.new, { regex: c.regex === true, ext: typeof c.ext === 'string' ? c.ext : '' });
    else if (c.delete === true) r = ws.remove(c.path);
    else if (typeof c.old === 'string') r = ws.replace(c.path, c.old, c.new);
    else if (typeof c.content === 'string') {
      if (typeof c.path === 'string' && ws.work.has(c.path)) {
        ws.work.set(c.path, c.content);
        r = { ok: true, text: `ok: ${c.path} reemplazado` };
      } else if (typeof c.path === 'string' && originals.has(c.path)) r = { ok: false, text: `${c.path} se borra en otro cambio de esta misma lista.` };
      else r = ws.create(c.path, c.content);
    } else r = { ok: false, text: 'falta "content", "old"/"new", "delete" o "everywhere".' };
    (r.ok ? notes : errors).push(`${at}: ${r.text}`);
  });
  return { errors, notes };
}

/**
 * @param {import('express').Express} app
 * @param {{ repo: () => object|null, requireOwner: Function, busy: Set<string>, transform: Function,
 *   snapshot: (projectId: string, userId: string, label: string) => Promise<void> }} deps
 */
export function registerStaticFiles(app, { repo, requireOwner, busy, transform, snapshot }) {
  /** Dueño o equipo + sitio importado + almacén → { r } o null (ya respondió). */
  const gate = async (req, res) => {
    const { projectId } = req.params;
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const project = await r.getProject(projectId);
    if (!mayEditProject(req, project) || project.kind !== 'static') { fail(res, 404, 'NOT_FOUND', 'Sitio no encontrado.'); return null; }
    return { r };
  };
  /** Lo de adentro corre con el candado del chat y de «Reemplazar diseño»: nada a la vez. */
  const locked = (handler) => async (req, res) => {
    const { projectId } = req.params;
    if (busy.has(projectId)) return fail(res, 409, 'BUSY', 'Ya hay un retoque en curso en este sitio.');
    busy.add(projectId);
    try { await handler(req, res); }
    catch (err) {
      logError('[static-files] falló:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'FILES_FAILED', 'No se pudo completar. El sitio no cambió.');
    } finally { busy.delete(projectId); }
  };
  const editableTexts = async (r, projectId) => {
    const siteRows = await r.listSiteFiles(projectId);
    return { siteRows, originals: await r.readTexts(projectId, pickEditable(siteRows)) };
  };

  app.get('/api/projects/:projectId/static-files', async (req, res) => {
    try {
      const g = await gate(req, res);
      if (!g) return;
      const rows = await g.r.listSiteFiles(req.params.projectId);
      const editable = new Set(pickEditable(rows));
      res.json({ files: rows.map((f) => ({ path: f.path, size_bytes: Number(f.size_bytes), ...(editable.has(f.path) ? { editable: true } : {}) })) });
    } catch (err) {
      logError('[static-files] lista:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'FILES_FAILED', 'No se pudo leer el sitio.');
    }
  });

  // Un archivo editable, por partes (las respuestas del MCP caben en 20 KB): el texto tal cual se guarda, con las marcas de Wyrd.
  app.post('/api/projects/:projectId/static-files/read', async (req, res) => {
    try {
      const g = await gate(req, res);
      if (!g) return;
      const path = typeof req.body?.path === 'string' ? req.body.path : '';
      const rows = await g.r.listSiteFiles(req.params.projectId);
      if (!pickEditable(rows).includes(path)) return fail(res, 404, 'NOT_EDITABLE', `${path || 'Ese archivo'} no existe o no se puede editar (fotos, librerías y wyrd/ no).`);
      const text = (await g.r.readTexts(req.params.projectId, [path])).get(path) ?? '';
      const from = Math.max(0, Number.isInteger(req.body?.from) ? req.body.from : 0);
      const part = text.slice(from, from + FILES_LIMITS.readChars);
      res.json({ path, total_chars: text.length, from, text: part, ...(from + part.length < text.length ? { next_from: from + part.length } : {}) });
    } catch (err) {
      logError('[static-files] leer:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'FILES_FAILED', 'No se pudo leer el archivo.');
    }
  });

  app.post('/api/projects/:projectId/static-files/search', async (req, res) => {
    try {
      const g = await gate(req, res);
      if (!g) return;
      const { originals } = await editableTexts(g.r, req.params.projectId);
      const s = createWorkspace(originals).search(req.body?.query);
      if (!s.ok) return fail(res, 400, 'BAD_QUERY', s.text);
      res.json({ result: s.text });
    } catch (err) {
      logError('[static-files] buscar:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'FILES_FAILED', 'No se pudo buscar.');
    }
  });

  // Todo o nada: si un cambio no aplica o la revisión falla, no se guarda ninguno.
  app.post('/api/projects/:projectId/static-files/write', locked(async (req, res) => {
    const { projectId } = req.params;
    const g = await gate(req, res);
    if (!g) return;
    const { r } = g;
    const changes = req.body?.changes;
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > FILES_LIMITS.changes) return fail(res, 400, 'BAD_CHANGES', `"changes" debe ser una lista de 1 a ${FILES_LIMITS.changes} cambios.`);
    const { siteRows, originals } = await editableTexts(r, projectId);
    const ws = createWorkspace(originals, { taken: siteRows.map((x) => x.path), files: siteRows.length, bytes: siteRows.reduce((a, x) => a + Number(x.size_bytes), 0) });
    const { errors, notes } = applyChanges(ws, originals, changes);
    if (errors.length) return fail(res, 400, 'CHANGE_REJECTED', 'Ningún cambio se guardó.', { errors, ok: notes });

    const changed = ws.changed();
    // Las marcas de la base (<script data-wyrd-db>) conectan la página con su base: si un cambio las quita, vuelven solas.
    const siteTagged = [...originals].some(([p, t]) => isHtml(p) && t.includes(DB_TAG_ATTR));
    const retagged = [];
    if (siteTagged) {
      for (const [p, t] of changed) {
        if (!isHtml(p) || t.includes(DB_TAG_ATTR)) continue;
        if (!ws.created.has(p) && !originals.get(p)?.includes(DB_TAG_ATTR)) continue;
        changed.set(p, injectDbTags(t, p).html);
        retagged.push(p);
      }
    }
    const problems = [];
    for (const p of ws.deleted) {
      const name = p.split('/').pop();
      const users = [...ws.work].filter(([, c]) => c.includes(name)).map(([q]) => q);
      if (users.length) problems.push(`${p} se sigue nombrando en ${users.slice(0, 5).join(', ')}: quita esas referencias primero.`);
    }
    for (const [p, c] of changed) {
      const bad = ws.created.has(p) ? null : truncationError(p, originals.get(p) ?? '', c);
      if (bad) { problems.push(bad); continue; }
      problems.push(...await syntaxErrors(p, c, transform));
    }
    if (problems.length) return fail(res, 400, 'CHECK_FAILED', 'La revisión encontró problemas; ningún cambio se guardó.', { errors: problems });
    const deleted = [...ws.deleted];
    if (changed.size === 0 && deleted.length === 0) return res.json({ changed: [], notes });

    // Sin la versión de antes, no se guarda: «Historial» es lo que deshace un cambio de Claude.
    try { await snapshot(projectId, req.userId, 'Antes del cambio por Claude'); }
    catch (err) { logError('[static-files] versión previa:', err?.message ?? err); return fail(res, 502, 'SNAPSHOT_FAILED', 'No se pudo guardar la versión de antes; el sitio no cambió.'); }

    const fresh = [...changed.keys()].filter((p) => !originals.has(p));
    const existing = [...changed].filter(([p]) => originals.has(p));
    let unindexed = false;
    try {
      await r.writeTexts(projectId, changed);
      for (const p of fresh) await r.addSiteFile({ project_id: projectId, path: p, size_bytes: bytes(changed.get(p)), content_type: contentTypeFor(p), stored_in: 'files' });
      await r.setSizes(projectId, existing.map(([path, c]) => ({ path, size: bytes(c) })));
      if (deleted.length) { await r.removeSiteFilesByPath(projectId, deleted); unindexed = true; await r.removeText(projectId, deleted); }
    } catch (err) {
      // Igual que el chat: lo que ya existía vuelve a su texto, lo nuevo se borra y lo borrado regresa.
      logError('[static-files] guardar, restaurando:', err?.message ?? err);
      const back = new Map(existing.map(([p]) => [p, originals.get(p)]));
      if (back.size) await r.writeTexts(projectId, back).catch((e) => logError('[static-files] RESTORE FAILED:', e?.message ?? e));
      await r.setSizes(projectId, [...back].map(([path, c]) => ({ path, size: bytes(c) }))).catch(() => {});
      if (fresh.length) { await r.removeText(projectId, fresh).catch(() => {}); await r.removeSiteFilesByPath(projectId, fresh).catch(() => {}); }
      if (unindexed) {
        await r.writeTexts(projectId, new Map(deleted.map((p) => [p, originals.get(p)]))).catch((e) => logError('[static-files] RESTORE FAILED (borrados):', e?.message ?? e));
        for (const p of deleted) await r.addSiteFile({ project_id: projectId, path: p, size_bytes: bytes(originals.get(p)), content_type: contentTypeFor(p), stored_in: 'files' }).catch(() => {});
      }
      return fail(res, 500, 'SAVE_FAILED', 'No se pudo guardar; el sitio quedó como estaba.');
    }
    console.log(`[static-files] project=${projectId.slice(0, 8)} changed=${changed.size} deleted=${deleted.length} retagged=${retagged.length}`);
    res.json({ changed: [...changed.keys()], ...(deleted.length ? { deleted } : {}), ...(retagged.length ? { marcas_repuestas: retagged } : {}), notes });
  }));

  // Una foto (u otro archivo del sitio) entra con nombre NUEVO en assets/: nunca pisa uno existente, así «Historial» deshace el cambio de la página.
  // shortcut: si Claude sube un archivo y no lo enlaza, queda en el sitio sin uso; si estorba, borrarlo a mano o agregar el borrado de binarios.
  app.post('/api/projects/:projectId/static-files/add', locked(async (req, res) => {
    const { projectId } = req.params;
    const g = await gate(req, res);
    if (!g) return;
    const { r } = g;
    const name = typeof req.body?.name === 'string' ? req.body.name.split(/[\\/]/).pop().slice(0, 120) : '';
    const b64 = typeof req.body?.data === 'string' ? req.body.data : '';
    if (!name || !b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return fail(res, 400, 'BAD_FILE', 'Falta el nombre o el archivo (base64).');
    let up;
    try { up = await processUpload({ name, type: contentTypeFor(name), buffer: Buffer.from(b64, 'base64') }); }
    catch (err) { return fail(res, err.status ?? 400, err.code ?? 'BAD_FILE', err.message); }
    if (up.kind === 'document' && up.mime !== 'application/pdf') return fail(res, 400, 'NOT_SITE_FILE', 'Word, Excel y CSV no van dentro del sitio: léelos tú y pasa su contenido a las páginas.');
    const rows = await r.listSiteFiles(projectId);
    const path = cleanAssetName(name, up.kind === 'image' ? up.mime : null, new Set(rows.map((x) => x.path)));
    if (!path || classifyPath(path).action !== 'ok') return fail(res, 400, 'NOT_SITE_FILE', `Wyrd no puede usar «${name}» en un sitio.`);
    if (rows.length + 1 > STATIC_LIMITS.files) return fail(res, 413, 'TOO_MANY_FILES', `El sitio pasaría de ${STATIC_LIMITS.files} archivos.`);
    if (rows.reduce((a, x) => a + Number(x.size_bytes), 0) + up.buffer.length > STATIC_LIMITS.totalBytes) return fail(res, 413, 'SITE_TOO_BIG', `El sitio pasaría de ${STATIC_LIMITS.totalBytes / 1048576} MB.`);
    const type = contentTypeFor(path);
    await r.putBinary(projectId, path, up.buffer, type);
    try { await r.addSiteFile({ project_id: projectId, path, size_bytes: up.buffer.length, content_type: type, stored_in: 'bucket' }); }
    catch (err) { await r.removeBinary(projectId, [path]).catch(() => {}); throw err; }
    console.log(`[static-files] project=${projectId.slice(0, 8)} add=${path} bytes=${up.buffer.length}`);
    res.json({ path, bytes: up.buffer.length, ...(up.width ? { width: up.width, height: up.height } : {}) });
  }));
}

/**
 * La versión para «Historial», como la guarda el estudio: TODOS los textos del proyecto (al restaurar, el estudio borra los que falten),
 * trigger 'ai_action' y la misma limpieza (30 automáticas por proyecto; las «manual» se quedan).
 */
export function supabaseSnapshot(db) {
  return async (projectId, userId, label) => {
    const r = await selectAll(() => db.from('forge_files').select('path, content').eq('project_id', projectId));
    if (r.error) throw new Error(r.error.message);
    const files = new Map((r.data ?? []).map((x) => [x.path, x.content ?? '']));
    const ins = await db.from('forge_snapshots').insert({ project_id: projectId, user_id: userId, label, file_tree: toFileTree(files), trigger: 'ai_action' });
    if (ins.error) throw new Error(ins.error.message);
    const { data: excess } = await db.from('forge_snapshots').select('id').eq('project_id', projectId).neq('trigger', 'manual').order('created_at', { ascending: false }).range(30, 1000);
    if (excess?.length) await db.from('forge_snapshots').delete().in('id', excess.map((x) => x.id));
  };
}
