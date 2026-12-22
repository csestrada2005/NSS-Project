// WN6 M3: lo que Claude puede HACER en Wyrd (decisión 1A de Samuel): el conector hace lo mismo que el navegador del estudio, llamando a
// las mismas rutas /api con la sesión de la persona. Así aplican solas las reglas que ya existen: dueño del sitio, topes de la importación,
// un retoque a la vez, el cobro de créditos y «un dev no crea proyectos sueltos». B-4: publica y vuelve a la anterior SOLO en dos pasos (informe → confirm).
// B-1 (2026-12-22): wyrd_*_file(s) cambian el sitio sin la IA de Wyrd (sin gastar créditos ni API); borran solo archivos de texto del sitio.
import crypto from 'crypto';
import { Readable } from 'stream';
import JSZip from 'jszip';
import { z } from 'zod';
import { planZip } from '../src/utils/staticSite.js';
import { appendNotes, cleanNote } from './staticNotes.js';
import { todayMx } from './mcpCrm.js';

export const ZIP_MAX_BYTES = 25 * 1024 * 1024;
const UPLOAD_TTL_MS = 30 * 60 * 1000;
const DOWNLOAD_TTL_MS = 10 * 60 * 1000;
const EDIT_KEEP_MS = 60 * 60 * 1000;
const EDIT_WAIT_MS = 2000;   // si el retoque falla de inmediato (otro en curso, mensaje inválido) se contesta el error; si no, sigue solo
const newId = () => crypto.randomBytes(18).toString('base64url');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Los archivos que se suben de un ZIP (misma revisión que el navegador: planZip). → { ok, files: [{ path, data(base64) }], discarded } o { ok:false, error }. */
export async function readZip(buffer) {
  let zip;
  try { zip = await JSZip.loadAsync(buffer); } catch { return { ok: false, error: 'El archivo subido no es un ZIP válido.' }; }
  const entries = await Promise.all(Object.values(zip.files).map(async (f) => ({
    name: f.name, dir: f.dir, size: f.dir ? 0 : (f._data?.uncompressedSize ?? (await f.async('uint8array')).length),
  })));
  const plan = planZip(entries);
  if (!plan.ok) return plan;
  const files = [];
  for (const f of plan.files) files.push({ path: f.path, data: await zip.file(f.zipName).async('base64') });
  return { ok: true, files, discarded: plan.discarded };
}

/**
 * Estado en memoria (un solo servidor en Render): subidas, descargas, retoques e informes de reemplazo.
 * shortcut: todo en memoria y por proceso; si Render reinicia se pierde (el retoque ya guardado queda). Con varias instancias, pasarlo a la base.
 * @param {{ base: string, fetchSelf: (token: string, method: string, path: string, body?: object) => Promise<Response>, userToken: (connectionId: string) => Promise<string>, now?: () => number }} deps
 */
export function createWyrdWrite({ base, fetchSelf, userToken, now = Date.now }) {
  const uploads = new Map();    // id → { userId, expires, buffer|null }
  const downloads = new Map();  // token → { connectionId, projectId, expires }
  const edits = new Map();      // id → { userId, projectId, connectionId, state, started, result?, error? }
  const reports = new Map();    // id → { kind: 'replace'|'publish'|'rollback'|'ai_save'|'ai_delete', userId, projectId, expires, payload? }
  const sweep = (map) => { const t = now(); for (const [k, v] of map) if ((v.expires ?? v.started + EDIT_KEEP_MS) < t) map.delete(k); };

  const api = async (token, method, path, body) => {
    const r = await fetchSelf(token, method, path, body);
    return { ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) };
  };
  const errOf = (r, fallback) => r.body?.error || `${fallback} (HTTP ${r.status})`;

  function registerRoutes(app) {
    // Recibe el ZIP (cuerpo crudo, application/zip u octet-stream) en una dirección de un solo uso. Se guarda en memoria hasta usarlo.
    app.all('/mcp-upload/:t', (req, res) => {
      if (req.method !== 'PUT' && req.method !== 'POST') return res.status(405).json({ error: 'Usa PUT o POST' });
      const slot = uploads.get(req.params.t);
      if (!slot || slot.buffer || slot.expires < now()) return res.status(410).json({ error: 'La dirección venció o ya se usó.' });
      if (req.readableEnded) return res.status(415).json({ error: 'Manda el archivo como cuerpo crudo (Content-Type: application/zip u application/octet-stream), no como JSON.' });
      const chunks = [];
      let bytes = 0;
      let done = false;
      req.on('data', (c) => {
        bytes += c.length;
        if (bytes > ZIP_MAX_BYTES && !done) { done = true; uploads.delete(req.params.t); res.status(413).json({ error: 'El archivo pasa de 25 MB.' }); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => {
        if (done) return;
        done = true;
        slot.buffer = Buffer.concat(chunks);
        res.json({ ok: true, bytes, upload_id: req.params.t });
      });
      req.on('error', () => { if (!done) { done = true; res.status(400).json({ error: 'Subida interrumpida' }); } });
    });

    // Descarga de un solo uso: pide el ZIP de WN7 a Wyrd con la sesión de la persona y lo pasa tal cual.
    app.get('/mcp-download/:t', async (req, res) => {
      const slot = downloads.get(req.params.t);
      downloads.delete(req.params.t);
      if (!slot || slot.expires < now()) return res.status(410).json({ error: 'La dirección venció o ya se usó.' });
      try {
        const up = await fetchSelf(await userToken(slot.connectionId), 'GET', `/api/projects/${slot.projectId}/static-export`);
        if (!up.ok || !up.body) return res.status(up.status).json(await up.json().catch(() => ({ error: 'No se pudo armar la descarga.' })));
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="sitio.zip"');
        res.setHeader('Cache-Control', 'no-store');
        Readable.fromWeb(up.body).on('error', (e) => res.destroy(e)).pipe(res);
      } catch {
        if (!res.headersSent) res.status(502).json({ error: 'No se pudo armar la descarga.' });
      }
    });
  }

  /** ctx: lo de buildServer (tool, userId, connectionId, owned, toolResult, fitResult, toolError). */
  function registerTools({ tool, userId, connectionId, owned, userDb, toolResult, fitResult, toolError }) {
    const token = () => userToken(connectionId);
    const siteId = z.string().uuid().describe('id del sitio (sale de wyrd_list_sites)');
    const ann = (title, destructive = false) => ({ title, readOnlyHint: false, destructiveHint: destructive, openWorldHint: false });
    const withSite = (run) => async (args) => {
      const p = await owned(args.project_id);
      return p ? run(p, args) : toolError('Sitio no encontrado.');
    };
    const takeUpload = (id) => {
      const u = uploads.get(id);
      if (!u || u.userId !== userId || u.expires < now()) return { error: 'Subida no encontrada o vencida. Pide otra dirección (wyrd_upload_zip o wyrd_upload_file).' };
      if (!u.buffer) return { error: 'Esa subida todavía no tiene el archivo: súbelo primero a la dirección que te dieron.' };
      uploads.delete(id);
      return { buffer: u.buffer };
    };
    // Una ranura de subida por persona (cada una puede pesar 25 MB): pedir otra anula la anterior que no se haya usado.
    const newUpload = (metodo, maximo_mb) => {
      sweep(uploads);
      for (const [k, v] of uploads) if (v.userId === userId) uploads.delete(k);
      const id = newId();
      uploads.set(id, { userId, expires: now() + UPLOAD_TTL_MS, buffer: null });
      return toolResult({ upload_id: id, url: `${base}/mcp-upload/${id}`, metodo, vence_en_minutos: 30, maximo_mb });
    };

    tool('wyrd_upload_zip', {
      title: 'Subir un ZIP',
      description: 'Devuelve una dirección de un solo uso (30 minutos) para subir UN archivo .zip de hasta 25 MB con PUT y Content-Type: application/zip, desde la ejecución de código. Luego usa el upload_id en wyrd_create_site o wyrd_replace_design. Solo hay UNA subida pendiente por persona: pedir otra dirección anula la anterior que no se haya usado.',
      annotations: ann('Subir un ZIP'),
    }, 'wyrd:write', async () => newUpload('PUT con el ZIP como cuerpo crudo y Content-Type: application/zip', 25));

    tool('wyrd_create_site', {
      title: 'Crear un sitio desde un ZIP',
      description: 'Crea un sitio importado nuevo con el ZIP subido (mismas reglas que «Subir zip» en Wyrd: index.html en la raíz, hasta 3000 archivos y 80 MB descomprimido). No publica nada.',
      inputSchema: { nombre: z.string().trim().min(1).max(80).describe('nombre del sitio en Wyrd'), upload_id: z.string().max(64) },
      annotations: ann('Crear un sitio desde un ZIP'),
    }, 'wyrd:write', async ({ nombre, upload_id }) => {
      const up = takeUpload(upload_id);
      if (up.error) return toolError(up.error);
      const zip = await readZip(up.buffer);
      if (!zip.ok) return toolError(zip.error);
      const db = await userDb();
      const { data: row, error } = await db.from('forge_projects').insert({ user_id: userId, name: nombre, initial_prompt: '' }).select('id').single();
      if (error || !row) return toolError('No se pudo crear el proyecto. Si tu rol solo crea proyectos desde un cliente del CRM, créalo desde ahí.');
      const t = await token();
      for (const f of zip.files) {
        const r = await api(t, 'POST', `/api/projects/${row.id}/static-import/files`, { path: f.path, data: f.data });
        if (!r.ok) {
          await api(t, 'POST', `/api/projects/${row.id}/static-import/abort`).catch(() => {});
          await db.from('forge_projects').delete().eq('id', row.id);
          return toolError(`No se pudo importar «${f.path}»: ${errOf(r, 'error')}. No se creó nada.`);
        }
      }
      const fin = await api(t, 'POST', `/api/projects/${row.id}/static-import/finish`);
      if (!fin.ok) {
        await api(t, 'POST', `/api/projects/${row.id}/static-import/abort`).catch(() => {});
        await db.from('forge_projects').delete().eq('id', row.id);
        return toolError(`${errOf(fin, 'No se pudo terminar la importación')}. No se creó nada.`);
      }
      return fitResult({ id: row.id, nombre, archivos: zip.files.length, descartados: zip.discarded, siguiente: 'Ábrelo en Wyrd para verlo; publicar se hace desde Wyrd.' });
    });

    tool('wyrd_replace_design', {
      title: 'Reemplazar el diseño de un sitio',
      description: 'Dos pasos, como «Reemplazar diseño» en Wyrd. 1) Con project_id y upload_id: sube el ZIP a la zona de espera y devuelve el informe (páginas que salen o entran, conexiones que se perderían) y un report_id; el sitio NO cambia. 2) Con project_id, report_id y confirm: true: aplica el cambio (Wyrd guarda un respaldo que se restaura desde Wyrd).',
      inputSchema: { project_id: siteId, upload_id: z.string().max(64).optional(), report_id: z.string().max(64).optional(), confirm: z.boolean().optional() },
      annotations: ann('Reemplazar el diseño de un sitio', true),
    }, 'wyrd:write', withSite(async (p, { upload_id, report_id, confirm }) => {
      const t = await token();
      sweep(reports);
      if (confirm === true) {
        const rep = reports.get(report_id ?? '');
        if (!rep || rep.kind !== 'replace' || rep.userId !== userId || rep.projectId !== p.id) return toolError('Informe no encontrado o vencido. Vuelve a empezar con el ZIP.');
        reports.delete(report_id);
        // shortcut: si alguien empezó otra subida en el estudio después del informe, se aplicaría esa; el informe dura 30 min para acotarlo.
        const r = await api(t, 'POST', `/api/projects/${p.id}/static-replace/apply`);
        return r.ok ? toolResult({ ok: true, archivos: r.body.files, nota: 'Diseño reemplazado. El anterior quedó como respaldo: «Restaurar diseño anterior» en Wyrd.' }) : toolError(errOf(r, 'No se pudo reemplazar el diseño'));
      }
      if (!upload_id) return toolError('Falta upload_id (paso 1) o report_id con confirm: true (paso 2).');
      const up = takeUpload(upload_id);
      if (up.error) return toolError(up.error);
      const zip = await readZip(up.buffer);
      if (!zip.ok) return toolError(zip.error);
      const start = await api(t, 'POST', `/api/projects/${p.id}/static-replace/start`);
      if (!start.ok) return toolError(errOf(start, 'No se pudo preparar la subida'));
      for (const f of zip.files) {
        const r = await api(t, 'POST', `/api/projects/${p.id}/static-replace/files`, { path: f.path, data: f.data });
        if (!r.ok) {
          await api(t, 'POST', `/api/projects/${p.id}/static-replace/abort`).catch(() => {});
          return toolError(`No se pudo subir «${f.path}»: ${errOf(r, 'error')}. El sitio no cambió.`);
        }
      }
      const an = await api(t, 'POST', `/api/projects/${p.id}/static-replace/analyze`);
      if (!an.ok) {
        await api(t, 'POST', `/api/projects/${p.id}/static-replace/abort`).catch(() => {});
        return toolError(`${errOf(an, 'No se pudo analizar el ZIP')}. El sitio no cambió.`);
      }
      const id = newId();
      reports.set(id, { kind: 'replace', userId, projectId: p.id, expires: now() + UPLOAD_TTL_MS });
      return fitResult({ report_id: id, informe: an.body, descartados: zip.discarded, siguiente: 'El sitio NO cambió. Muestra el informe a la persona y, solo si lo aprueba, llama otra vez con report_id y confirm: true.' });
    }));

    tool('wyrd_download_site', {
      title: 'Descargar el sitio actual',
      description: 'Devuelve una dirección de un solo uso (10 minutos) para bajar el ZIP del sitio de hoy, limpio de lo de Wyrd y con NOTAS.md y CONEXIONES.md.',
      inputSchema: { project_id: siteId }, annotations: { title: 'Descargar el sitio actual', readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    }, 'wyrd:read', withSite(async (p) => {
      sweep(downloads);
      const t = newId();
      downloads.set(t, { connectionId, projectId: p.id, expires: now() + DOWNLOAD_TTL_MS });
      return toolResult({ url: `${base}/mcp-download/${t}`, metodo: 'GET', vence_en_minutos: 10, un_solo_uso: true });
    }));

    tool('wyrd_add_note', {
      title: 'Agregar una regla a las notas',
      description: 'Agrega una línea (hasta 200 caracteres) bajo «## Notas de Wyrd» en NOTAS.md del sitio. El editor la lee antes de cada retoque.',
      inputSchema: { project_id: siteId, regla: z.string().min(1).max(400) }, annotations: ann('Agregar una regla a las notas'),
    }, 'wyrd:write', withSite(async (p, { regla }) => {
      const note = cleanNote(regla);
      if (!note) return toolError('La regla quedó vacía.');
      const t = await token();
      const cur = await api(t, 'GET', `/api/projects/${p.id}/static-notes`);
      if (!cur.ok) return toolError(errOf(cur, 'No se pudieron leer las notas'));
      const put = await api(t, 'PUT', `/api/projects/${p.id}/static-notes`, { text: appendNotes(cur.body.text ?? '', [note], todayMx()) });
      return put.ok ? toolResult({ ok: true, agregada: note }) : toolError(errOf(put, 'No se pudieron guardar las notas'));
    }));

    tool('wyrd_edit_site', {
      title: 'Pedir un retoque',
      description: 'GASTA CRÉDITOS de la persona. Arranca un retoque en el sitio con el mensaje dado (como escribirlo en el chat del estudio) y devuelve un edit_id; el resultado se consulta con wyrd_edit_status. Un retoque a la vez por sitio. No publica: el cambio queda en la vista previa. Si falla (p. ej. la IA de Wyrd no está disponible), haz el cambio tú con wyrd_search_files, wyrd_read_file y wyrd_write_files: no gastan créditos.',
      inputSchema: { project_id: siteId, mensaje: z.string().trim().min(1).max(2000) }, annotations: ann('Pedir un retoque'),
    }, 'wyrd:write', withSite(async (p, { mensaje }) => {
      sweep(edits);
      const t = await token();
      const id = `mcp_${newId()}`;
      const rec = { userId, projectId: p.id, connectionId, state: 'en_curso', started: now() };
      edits.set(id, rec);
      const call = api(t, 'POST', `/api/projects/${p.id}/static-edit`, { message: mensaje, runId: id, lang: 'es' })
        .then((r) => {
          if (r.ok) Object.assign(rec, { state: 'terminado', ended: now(), result: { resumen: r.body.summary ?? '', archivos: r.body.changed ?? [], ...(r.body.changes ? { cambios: r.body.changes } : {}), ...(r.body.test ? { pide_prueba: r.body.test } : {}) } });
          else Object.assign(rec, { state: 'falló', ended: now(), error: errOf(r, 'El retoque falló') });
        })
        .catch(() => Object.assign(rec, { state: 'falló', ended: now(), error: 'No se pudo completar el retoque.' }));
      await Promise.race([call, sleep(EDIT_WAIT_MS)]);
      if (rec.state === 'falló') { edits.delete(id); return toolError(rec.error); }
      return toolResult({ edit_id: id, estado: rec.state, siguiente: 'Consulta wyrd_edit_status con este edit_id cada 15-30 segundos hasta que diga «terminado» o «falló».' });
    }));

    // ---- B-1: Claude cambia el sitio él mismo (sin la IA de Wyrd: no gasta créditos). Las reglas viven en server/staticFiles.js. ----
    const ro = (title) => ({ title, readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    const LIST_PAGE = 250;

    tool('wyrd_list_files', {
      title: 'Archivos del sitio',
      description: `Los archivos del sitio (ruta y tamaño), ${LIST_PAGE} por página. «editable: true» = texto que wyrd_read_file y wyrd_write_files pueden leer y cambiar; el resto son fotos, librerías o archivos de Wyrd. No gasta créditos.`,
      inputSchema: { project_id: siteId, filtro: z.string().max(100).optional().describe('solo rutas que contengan este texto'), pagina: z.number().int().min(1).optional() },
      annotations: ro('Archivos del sitio'),
    }, 'wyrd:read', withSite(async (p, { filtro, pagina = 1 }) => {
      const r = await api(await token(), 'GET', `/api/projects/${p.id}/static-files`);
      if (!r.ok) return toolError(errOf(r, 'No se pudieron leer los archivos'));
      const all = (r.body.files ?? []).filter((f) => !filtro || f.path.toLowerCase().includes(filtro.toLowerCase()));
      const page = all.slice((pagina - 1) * LIST_PAGE, pagina * LIST_PAGE);
      return fitResult({ total: all.length, pagina, archivos: page, ...(pagina * LIST_PAGE < all.length ? { siguiente_pagina: pagina + 1 } : {}) });
    }));

    tool('wyrd_read_file', {
      title: 'Leer un archivo del sitio',
      description: 'El texto de un archivo editable tal como Wyrd lo guarda (con sus marcas <script data-wyrd-db>: déjalas). Llega por partes de 15,000 caracteres: si trae next_from, vuelve a llamar con desde = next_from. No gasta créditos.',
      inputSchema: { project_id: siteId, path: z.string().min(1).max(300), desde: z.number().int().min(0).optional() },
      annotations: ro('Leer un archivo del sitio'),
    }, 'wyrd:read', withSite(async (p, { path, desde = 0 }) => {
      const r = await api(await token(), 'POST', `/api/projects/${p.id}/static-files/read`, { path, from: desde });
      return r.ok ? fitResult(r.body) : toolError(errOf(r, 'No se pudo leer el archivo'));
    }));

    tool('wyrd_search_files', {
      title: 'Buscar en el sitio',
      description: 'Busca un texto literal (sin distinguir mayúsculas) en todos los archivos editables y devuelve archivo:línea de hasta 30 coincidencias. Útil para encontrar una sección antes de leerla. No gasta créditos.',
      inputSchema: { project_id: siteId, texto: z.string().trim().min(1).max(200) },
      annotations: ro('Buscar en el sitio'),
    }, 'wyrd:read', withSite(async (p, { texto }) => {
      const r = await api(await token(), 'POST', `/api/projects/${p.id}/static-files/search`, { query: texto });
      return r.ok ? fitResult(r.body) : toolError(errOf(r, 'No se pudo buscar'));
    }));

    const change = z.object({
      path: z.string().max(300).optional(),
      content: z.string().optional().describe('archivo completo (nuevo, o reemplaza al existente)'),
      old: z.string().optional().describe('fragmento exacto que aparece UNA vez (o con everywhere, en todo el sitio)'),
      new: z.string().optional(),
      delete: z.boolean().optional(),
      everywhere: z.boolean().optional(), regex: z.boolean().optional(), ext: z.string().max(10).optional(),
    });
    tool('wyrd_write_files', {
      title: 'Cambiar archivos del sitio',
      description: 'Cambia el sitio SIN la IA de Wyrd (no gasta créditos): tú decides el cambio. Cada elemento de changes es UNO de: {path, old, new} (reemplaza un fragmento exacto que aparece una vez: lo más seguro), {path, content} (archivo completo: crea .html/.css/.js/.json o reemplaza uno existente), {path, delete: true} (borra un archivo de texto que nadie nombre; nunca index.html) o {everywhere: true, old, new, regex?, ext?} (el mismo cambio en todo el sitio; en new, {path} y {url_path}). Todo o nada: si un cambio no aplica o la revisión (sintaxis, páginas cortadas, enlaces a borrados) falla, no se guarda ninguno. Antes de guardar, Wyrd deja una versión «Antes del cambio por Claude» en Historial para deshacer. Queda en la vista previa; no publica.',
      inputSchema: { project_id: siteId, changes: z.array(change).min(1).max(50) },
      annotations: ann('Cambiar archivos del sitio', true),
    }, 'wyrd:write', withSite(async (p, { changes }) => {
      const r = await api(await token(), 'POST', `/api/projects/${p.id}/static-files/write`, { changes });
      if (r.ok) return fitResult({ ok: true, ...r.body, siguiente: 'Listo en la vista previa de Wyrd. Para deshacer: Historial → «Antes del cambio por Claude».' });
      return toolError(`${errOf(r, 'No se pudo cambiar')}${r.body?.errors?.length ? `\n- ${r.body.errors.join('\n- ')}` : ''}`);
    }));

    tool('wyrd_upload_file', {
      title: 'Subir una foto o archivo',
      description: 'Devuelve una dirección de un solo uso (30 minutos) para subir UNA foto (JPG, PNG, WebP, SVG) u otro archivo del sitio (PDF, fuente, video…) con PUT y el archivo como cuerpo crudo (Content-Type: application/octet-stream), desde la ejecución de código. Luego llama wyrd_add_file con el upload_id. No gasta créditos.',
      annotations: ann('Subir una foto o archivo'),
    }, 'wyrd:write', async () => newUpload('PUT con el archivo como cuerpo crudo y Content-Type: application/octet-stream', 25));

    tool('wyrd_add_file', {
      title: 'Poner una foto o archivo en el sitio',
      description: 'Mete al sitio el archivo subido con wyrd_upload_file. Las fotos se pasan a WebP (máx. 2560 px; 10 MB de entrada) y quedan en assets/<nombre>.webp con nombre nuevo (nunca pisa otro). Devuelve la ruta: luego cámbiala en la página con wyrd_write_files (por ejemplo el src de la foto vieja por la nueva). No gasta créditos.',
      inputSchema: { project_id: siteId, upload_id: z.string().max(64), nombre: z.string().trim().min(1).max(120).describe('nombre original con extensión, p. ej. recuperacion.jpg') },
      annotations: ann('Poner una foto o archivo en el sitio'),
    }, 'wyrd:write', withSite(async (p, { upload_id, nombre }) => {
      const up = takeUpload(upload_id);
      if (up.error) return toolError(up.error);
      const r = await api(await token(), 'POST', `/api/projects/${p.id}/static-files/add`, { name: nombre, data: up.buffer.toString('base64') });
      return r.ok ? toolResult({ ok: true, ...r.body, siguiente: `Usa «${r.body.path}» en la página con wyrd_write_files (la ruta es desde la raíz del sitio; ajústala si la página está en una carpeta).` }) : toolError(errOf(r, 'No se pudo poner el archivo'));
    }));

    // ---- B-2: datos y cuentas, con las reglas del chat (server/staticDbChange.js). Sin SQL libre ni cambios de forma de la base. ----
    const listErr = (r, fallback) => `${errOf(r, fallback)}${r.body?.errors?.length ? `\n- ${r.body.errors.join('\n- ')}` : ''}`;
    const tableArg = z.string().min(1).max(63).describe('nombre de la tabla (sale de wyrd_db_tables)');

    tool('wyrd_db_tables', {
      title: 'Tablas de la base del sitio',
      description: 'Las tablas de la base del sitio con su acceso (catalog = público, private = solo el dueño, inbox = lo que mandan los visitantes, user/members = de cada usuario) y sus columnas. No gasta créditos.',
      inputSchema: { project_id: siteId }, annotations: ro('Tablas de la base del sitio'),
    }, 'wyrd:read', withSite(async (p) => {
      const r = await api(await token(), 'GET', `/api/projects/${p.id}/static-db/schema`);
      return r.ok ? fitResult(r.body) : toolError(errOf(r, 'No se pudieron leer las tablas'));
    }));

    tool('wyrd_read_rows', {
      title: 'Leer filas',
      description: 'Hasta 50 filas de una tabla catalog o private. De las tablas con datos de visitantes (inbox, user, members) solo dice cuántas filas hay: esos datos no salen de Wyrd. No gasta créditos.',
      inputSchema: { project_id: siteId, table: tableArg, limite: z.number().int().min(1).max(50).optional() }, annotations: ro('Leer filas'),
    }, 'wyrd:read', withSite(async (p, { table, limite }) => {
      const r = await api(await token(), 'GET', `/api/projects/${p.id}/static-db/rows?table=${encodeURIComponent(table)}${limite ? `&limit=${limite}` : ''}`);
      return r.ok ? fitResult(r.body) : toolError(errOf(r, 'No se pudieron leer las filas'));
    }));

    tool('wyrd_update_rows', {
      title: 'Cambiar filas',
      description: 'Cambia celdas de filas que ya existen en una tabla catalog o private (hasta 50 filas): changes = [{ id, set: { columna: valor } }]. id, created_at y user_id no se cambian. Todo o nada. Devuelve «antes» (cómo estaban): la base no tiene Historial, así que guárdalo por si hay que deshacer. No gasta créditos.',
      inputSchema: { project_id: siteId, table: tableArg, changes: z.array(z.object({ id: z.string().uuid(), set: z.record(z.string(), z.any()) })).min(1).max(50) },
      annotations: ann('Cambiar filas', true),
    }, 'wyrd:write', withSite(async (p, { table, changes }) => {
      const r = await api(await token(), 'POST', `/api/projects/${p.id}/static-db/rows/update`, { table, changes });
      return r.ok ? fitResult(r.body) : toolError(listErr(r, 'No se pudieron cambiar las filas'));
    }));

    tool('wyrd_insert_rows', {
      title: 'Agregar filas',
      description: 'Agrega filas nuevas a una tabla (no a las de cada usuario): rows = [{ columna: valor }] sin id, created_at ni user_id (salen solos). Todo o nada. No crea tablas ni columnas: eso se hace desde Wyrd. No gasta créditos.',
      inputSchema: { project_id: siteId, table: tableArg, rows: z.array(z.record(z.string(), z.any())).min(1).max(100) },
      annotations: ann('Agregar filas'),
    }, 'wyrd:write', withSite(async (p, { table, rows }) => {
      const r = await api(await token(), 'POST', `/api/projects/${p.id}/static-db/rows/insert`, { table, rows });
      return r.ok ? toolResult(r.body) : toolError(listErr(r, 'No se pudieron agregar las filas'));
    }));

    tool('wyrd_accounts', {
      title: 'Cuentas del sitio',
      description: 'Si las cuentas de visitantes están encendidas, si cualquiera puede registrarse, si se pide confirmar el correo y cuántas cuentas hay. No da los correos de los visitantes. No gasta créditos.',
      inputSchema: { project_id: siteId }, annotations: ro('Cuentas del sitio'),
    }, 'wyrd:read', withSite(async (p) => {
      const t = await token();
      const st = await api(t, 'GET', `/api/projects/${p.id}/static-auth/status`);
      if (!st.ok) return toolError(errOf(st, 'No se pudo leer el estado de las cuentas'));
      const us = await api(t, 'GET', `/api/projects/${p.id}/static-auth/users?page=1`);
      const { email, ...state } = st.body;
      return toolResult({ ...state, correo_de_cuentas_activo: Boolean(email?.active), ...(us.ok ? { cuentas: us.body.total, administradores_en_la_1a_pagina: (us.body.users ?? []).filter((u) => u.admin).length } : {}) });
    }));

    tool('wyrd_set_accounts', {
      title: 'Ajustar el registro de cuentas',
      description: 'registro_abierto: si cualquiera puede crear una cuenta en el sitio. confirmar_correo: si se pide confirmar el correo al registrarse (solo con el correo de cuentas activo). Manda uno o los dos. No gasta créditos.',
      inputSchema: { project_id: siteId, registro_abierto: z.boolean().optional(), confirmar_correo: z.boolean().optional() },
      annotations: ann('Ajustar el registro de cuentas'),
    }, 'wyrd:write', withSite(async (p, { registro_abierto, confirmar_correo }) => {
      if (registro_abierto === undefined && confirmar_correo === undefined) return toolError('Manda registro_abierto, confirmar_correo o los dos.');
      const t = await token();
      const out = {};
      if (registro_abierto !== undefined) {
        const r = await api(t, 'PUT', `/api/projects/${p.id}/static-auth/signup`, { open: registro_abierto });
        if (!r.ok) return toolError(errOf(r, 'No se pudo cambiar el registro'));
        out.registro_abierto = r.body.signupOpen;
      }
      if (confirmar_correo !== undefined) {
        const r = await api(t, 'PUT', `/api/projects/${p.id}/static-auth/confirmation`, { on: confirmar_correo });
        if (!r.ok) return toolError(`${errOf(r, 'No se pudo cambiar la confirmación')}${Object.keys(out).length ? ' (el registro sí cambió)' : ''}`);
        out.confirmar_correo = r.body.confirmEmail;
      }
      return toolResult({ ok: true, ...out });
    }));

    tool('wyrd_set_admin', {
      title: 'Hacer o quitar administrador',
      description: 'Marca (on: true) o quita (on: false) como administrador del sitio a la cuenta con ese correo. La cuenta ya debe existir (la persona se registra en el sitio). Las contraseñas no se ponen desde aquí: eso se hace en Wyrd. No gasta créditos.',
      inputSchema: { project_id: siteId, email: z.string().trim().email().max(254), on: z.boolean() },
      annotations: ann('Hacer o quitar administrador'),
    }, 'wyrd:write', withSite(async (p, { email, on }) => {
      const r = await api(await token(), 'POST', `/api/projects/${p.id}/static-auth/admin-by-email`, { email, on });
      return r.ok ? toolResult({ ok: true, admin: r.body.admin }) : toolError(errOf(r, 'No se pudo cambiar el administrador'));
    }));

    // ---- B-3: ajustes del sitio y analíticas (solo leer). Las rutas son las de Ajustes; aquí solo se arma el pedido. ----
    tool('wyrd_settings', {
      title: 'Ajustes del sitio',
      description: 'A dónde llegan los formularios, el WhatsApp del negocio, el ícono del sitio y los correos al comprador (plantillas guardadas, las de fábrica y cuáles usa el sitio). No gasta créditos.',
      inputSchema: { project_id: siteId }, annotations: ro('Ajustes del sitio'),
    }, 'wyrd:read', withSite(async (p) => {
      const t = await token();
      const [form, wa, icon, mail] = await Promise.all(['form-destination', 'whatsapp', 'site-icon', 'site-mail'].map((x) => api(t, 'GET', `/api/projects/${p.id}/${x}`)));
      const m = mail.ok ? mail.body : null;
      return fitResult({
        formulario: form.ok ? { correo: form.body.email || null, copias: form.body.cc ?? [], si_no_hay_correo_llega_a: form.body.googleEmail ?? null } : 'no se pudo leer',
        whatsapp: wa.ok ? wa.body.number || null : 'no se pudo leer',
        icono: icon.ok ? icon.body.icon : 'no se pudo leer',
        correos_al_comprador: !m ? 'no se pudo leer' : m.on === false ? 'apagados en Wyrd' : { usa: m.uses, guardadas: m.templates, de_fabrica: m.defaults },
      });
    }));

    tool('wyrd_set_form_destination', {
      title: 'Cambiar a dónde llegan los formularios',
      description: 'El correo que recibe lo que mandan los formularios del sitio, más hasta 2 copias. Vale al instante, sin publicar. No gasta créditos.',
      inputSchema: { project_id: siteId, correo: z.string().trim().email().max(254), copias: z.array(z.string().trim().email().max(254)).max(2).optional() },
      annotations: ann('Cambiar a dónde llegan los formularios'),
    }, 'wyrd:write', withSite(async (p, { correo, copias = [] }) => {
      const r = await api(await token(), 'PUT', `/api/projects/${p.id}/form-destination`, { email: correo, cc: copias });
      return r.ok ? toolResult({ ok: true, correo, copias }) : toolError(errOf(r, 'No se pudo guardar el destino'));
    }));

    tool('wyrd_set_whatsapp', {
      title: 'Cambiar el WhatsApp del negocio',
      description: 'El número de WhatsApp con el que el sitio arma sus enlaces (con código de país, p. ej. +52 55 1234 5678). Vacío lo quita. No gasta créditos.',
      inputSchema: { project_id: siteId, numero: z.string().trim().max(30) },
      annotations: ann('Cambiar el WhatsApp del negocio'),
    }, 'wyrd:write', withSite(async (p, { numero }) => {
      const r = await api(await token(), 'PUT', `/api/projects/${p.id}/whatsapp`, { number: numero });
      return r.ok ? toolResult({ ok: true, whatsapp: r.body.number || null }) : toolError(errOf(r, 'No se pudo guardar el número'));
    }));

    const ICON_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon' };
    tool('wyrd_set_site_icon', {
      title: 'Cambiar el ícono del sitio',
      description: 'Pone como ícono de la pestaña (favicon) la imagen subida con wyrd_upload_file (PNG, JPG, WebP, SVG o ICO; hasta 1 MB). Todas las páginas pasan a usarla. No gasta créditos.',
      inputSchema: { project_id: siteId, upload_id: z.string().max(64), nombre: z.string().trim().min(1).max(120).describe('nombre con extensión, p. ej. icono.png') },
      annotations: ann('Cambiar el ícono del sitio'),
    }, 'wyrd:write', withSite(async (p, { upload_id, nombre }) => {
      const type = ICON_MIME[nombre.split('.').pop().toLowerCase()];
      if (!type) return toolError('Usa PNG, JPG, WebP, SVG o ICO.');
      const up = takeUpload(upload_id);
      if (up.error) return toolError(up.error);
      const r = await api(await token(), 'PUT', `/api/projects/${p.id}/site-icon`, { type, data: up.buffer.toString('base64') });
      return r.ok ? toolResult({ ok: true, ...r.body }) : toolError(errOf(r, 'No se pudo cambiar el ícono'));
    }));

    tool('wyrd_set_site_mail', {
      title: 'Cambiar un correo al comprador',
      description: 'Guarda la plantilla de un correo que el sitio manda al cliente: evento order_paid (pedido pagado), form_ack (acuse de formulario) o booking_confirmed (cita). asunto y cuerpo en texto plano con las variables {{…}} de las plantillas de fábrica (wyrd_settings); color_banda y fondo en #rrggbb; logo una dirección https; activo false lo apaga y, si no lo mandas, queda ENCENDIDO (revisa en wyrd_settings si estaba apagado). No gasta créditos.',
      inputSchema: { project_id: siteId, evento: z.enum(['order_paid', 'form_ack', 'booking_confirmed']), asunto: z.string().max(200), cuerpo: z.string().max(5000), color_banda: z.string().max(7).optional(), fondo: z.string().max(7).optional(), logo: z.string().max(500).optional(), activo: z.boolean().optional() },
      annotations: ann('Cambiar un correo al comprador'),
    }, 'wyrd:write', withSite(async (p, { evento, asunto, cuerpo, color_banda, fondo, logo, activo }) => {
      const r = await api(await token(), 'PUT', `/api/projects/${p.id}/site-mail/${evento}`, { subject: asunto, body: cuerpo, band: color_banda, bg: fondo, logo, enabled: activo });
      return r.ok ? toolResult({ ok: true, evento }) : toolError(`${errOf(r, 'No se pudo guardar')}${r.body?.code ? ` (${r.body.code}${r.body.detail ? `: ${r.body.detail}` : ''})` : ''}`);
    }));

    tool('wyrd_account_mail', {
      title: 'Correos de las cuentas del sitio',
      description: 'Los textos de los correos de cuenta del sitio (confirmar correo, recuperar contraseña…) tal como están hoy. Solo si el sitio tiene cuentas. No gasta créditos.',
      inputSchema: { project_id: siteId }, annotations: ro('Correos de las cuentas del sitio'),
    }, 'wyrd:read', withSite(async (p) => {
      const r = await api(await token(), 'GET', `/api/projects/${p.id}/email/account-templates`);
      return r.ok ? fitResult(r.body) : toolError(errOf(r, 'No se pudieron leer los correos de cuenta'));
    }));

    tool('wyrd_set_account_mail', {
      title: 'Cambiar un correo de cuenta',
      description: 'Guarda un correo de cuenta del sitio (kind como lo devuelve wyrd_account_mail). Con design (los mismos campos que wyrd_account_mail devuelve en su diseño) Wyrd dibuja el correo; con html se usa tal cual y debe llevar {{enlace}}. No gasta créditos.',
      inputSchema: { project_id: siteId, kind: z.string().min(1).max(40), subject: z.string().max(200), design: z.record(z.string(), z.any()).optional(), html: z.string().max(20000).optional() },
      annotations: ann('Cambiar un correo de cuenta'),
    }, 'wyrd:write', withSite(async (p, { kind, subject, design, html }) => {
      if (!design === !html) return toolError('Manda design o html (uno de los dos).');
      const r = await api(await token(), 'PUT', `/api/projects/${p.id}/email/account-templates`, { kind, subject, ...(design ? { design } : { html }) });
      return r.ok ? toolResult({ ok: true, kind }) : toolError(`${errOf(r, 'No se pudo guardar el correo')}${r.body?.code ? ` (${r.body.code})` : ''}`);
    }));

    tool('wyrd_visits', {
      title: 'Visitas del sitio',
      description: 'Visitas y vistas por día, páginas, de dónde llegan y desde qué aparato (por defecto los últimos 30 días; desde/hasta en AAAA-MM-DD). Solo lectura; no gasta créditos.',
      inputSchema: { project_id: siteId, desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() },
      annotations: ro('Visitas del sitio'),
    }, 'wyrd:read', withSite(async (p, { desde, hasta }) => {
      const q = new URLSearchParams({ ...(desde ? { from: desde } : {}), ...(hasta ? { to: hasta } : {}) }).toString();
      const r = await api(await token(), 'GET', `/api/projects/${p.id}/visits${q ? `?${q}` : ''}`);
      return r.ok ? fitResult(r.body) : toolError(errOf(r, 'No se pudieron leer las visitas'));
    }));

    tool('wyrd_site_scores', {
      title: 'Calificaciones y salud del sitio',
      description: 'Las últimas calificaciones de Google (velocidad, accesibilidad, buenas prácticas y SEO, en celular y computadora) y la última revisión de salud del sitio publicado. No mide de nuevo. Solo lectura; no gasta créditos.',
      inputSchema: { project_id: siteId }, annotations: ro('Calificaciones y salud del sitio'),
    }, 'wyrd:read', withSite(async (p) => {
      const t = await token();
      const [lh, health] = await Promise.all([api(t, 'GET', `/api/projects/${p.id}/lighthouse`), api(t, 'GET', `/api/projects/${p.id}/site-health`)]);
      return fitResult({ google: lh.ok ? lh.body : 'no se pudo leer', salud: health.ok ? health.body.health : 'no se pudo leer' });
    }));

    // ---- B-4 (Samuel 1A + 2A): publicar, volver a la anterior e IA del sitio. Todo en DOS pasos: el 1.º solo informa y deja un report_id
    // (30 min, un solo uso, de esa persona y ese sitio); el 2.º con confirm: true lo hace. Claude debe mostrar el informe y esperar el sí.
    const pending = (kind, p, payload) => {
      sweep(reports);
      const id = newId();
      reports.set(id, { kind, userId, projectId: p.id, expires: now() + UPLOAD_TTL_MS, payload });
      return id;
    };
    const takeReport = (kind, p, id) => {
      const rep = reports.get(id ?? '');
      if (!rep || rep.kind !== kind || rep.userId !== userId || rep.projectId !== p.id || rep.expires < now()) return null;
      reports.delete(id);
      return rep;
    };
    const ASK = 'NO cambió nada todavía. Muestra este informe a la persona y, SOLO si dice que sí, llama otra vez con report_id y confirm: true.';
    const twoStep = { report_id: z.string().max(64).optional(), confirm: z.boolean().optional() };

    tool('wyrd_publish', {
      title: 'Publicar el sitio',
      description: 'Pasa la vista previa al sitio real (el dominio del cliente). Paso 1 (sin confirm): informe con la revisión del sitio, el dominio y la última publicación, y un report_id; NO publica. Paso 2 (report_id + confirm: true): publica en segundo plano y devuelve un id para seguirlo con wyrd_edit_status. Si algo sale mal: wyrd_rollback_publish. No gasta créditos.',
      inputSchema: { project_id: siteId, ...twoStep }, annotations: ann('Publicar el sitio', true),
    }, 'wyrd:write', withSite(async (p, { report_id, confirm }) => {
      const t = await token();
      if (confirm === true) {
        if (!takeReport('publish', p, report_id)) return toolError('Informe no encontrado o vencido. Vuelve a pedir el informe (paso 1).');
        if ([...edits.values()].some((e) => e.kind === 'publish' && e.projectId === p.id && e.state === 'en_curso')) return toolError('Ya se está publicando este sitio.');
        sweep(edits);
        const id = `mcp_pub_${newId()}`;
        const rec = { kind: 'publish', userId, projectId: p.id, connectionId, state: 'en_curso', started: now() };
        edits.set(id, rec);
        const call = api(t, 'POST', `/api/deploy/${p.id}`)
          .then((r) => Object.assign(rec, r.ok ? { state: 'terminado', ended: now(), result: { publicado_en: r.body.url } } : { state: 'falló', ended: now(), error: errOf(r, 'No se pudo publicar') }))
          .catch(() => Object.assign(rec, { state: 'falló', ended: now(), error: 'No se pudo publicar.' }));
        await Promise.race([call, sleep(EDIT_WAIT_MS)]);
        if (rec.state === 'falló') { edits.delete(id); return toolError(rec.error); }
        return toolResult({ edit_id: id, estado: rec.state, siguiente: 'Consulta wyrd_edit_status con este edit_id cada 30 segundos (un sitio grande tarda varios minutos).' });
      }
      const [st, audit] = await Promise.all([api(t, 'GET', `/api/deploy/${p.id}/status`), api(t, 'GET', `/api/deploy/${p.id}/audit`)]);
      if (!st.ok) return toolError(errOf(st, 'No se pudo leer el estado de publicación'));
      if (st.body.needsDomain) return toolError('Este sitio no tiene dominio conectado: conéctalo en Wyrd antes de publicar.');
      const findings = audit.ok ? audit.body.findings ?? [] : null;
      return fitResult({
        report_id: pending('publish', p),
        dominio: st.body.url ?? null, ultima_publicacion: st.body.lastDeployedAt ?? null,
        revision: findings === null ? 'no se pudo revisar (se puede publicar igual)' : { arreglar_antes: findings.filter((f) => f.gravedad === 'antes'), puede_esperar: findings.filter((f) => f.gravedad === 'espera').length },
        siguiente: ASK,
      });
    }));

    tool('wyrd_rollback_publish', {
      title: 'Volver a la publicación anterior',
      description: 'Regresa el sitio real a como estaba en la publicación anterior, en segundos (se ve en ≤10 s). Volver a llamarla regresa a la más nueva. No cambia la vista previa. Paso 1 informa y da report_id; paso 2 con confirm: true lo hace. No gasta créditos.',
      inputSchema: { project_id: siteId, ...twoStep }, annotations: ann('Volver a la publicación anterior', true),
    }, 'wyrd:write', withSite(async (p, { report_id, confirm }) => {
      const t = await token();
      if (confirm === true) {
        if (!takeReport('rollback', p, report_id)) return toolError('Informe no encontrado o vencido. Vuelve a empezar (paso 1).');
        const r = await api(t, 'POST', `/api/deploy/${p.id}/rollback`);
        return r.ok ? toolResult({ ok: true, sitio: r.body.url, nota: 'El sitio real volvió a la publicación anterior. La vista previa no cambió: si publicas otra vez, sale lo de la vista previa.' }) : toolError(errOf(r, 'No se pudo volver a la publicación anterior'));
      }
      const st = await api(t, 'GET', `/api/deploy/${p.id}/status`);
      if (!st.ok) return toolError(errOf(st, 'No se pudo leer el estado de publicación'));
      if (!st.body.url) return toolError('Este sitio no está publicado.');
      return toolResult({ report_id: pending('rollback', p), sitio: st.body.url, publicado_ahora_desde: st.body.lastDeployedAt ?? null, que_pasa: 'Los visitantes verán la publicación anterior a esa.', siguiente: ASK });
    }));

    tool('wyrd_site_ai', {
      title: 'IA del sitio',
      description: 'Las funciones de IA del sitio (las que usan los visitantes, p. ej. un chat) con su configuración, y el uso de los últimos 7 días contra el tope diario. No gasta créditos.',
      inputSchema: { project_id: siteId }, annotations: ro('IA del sitio'),
    }, 'wyrd:read', withSite(async (p) => {
      const t = await token();
      const [fns, use] = await Promise.all([api(t, 'GET', `/api/projects/${p.id}/site-ai`), api(t, 'GET', `/api/projects/${p.id}/site-ai-usage`)]);
      if (!fns.ok) return toolError(errOf(fns, 'No se pudo leer la IA del sitio'));
      return fitResult({ ...fns.body, uso: use.ok ? use.body : 'no se pudo leer' });
    }));

    const aiName = z.string().regex(/^[a-z0-9-]{1,40}$/).describe('nombre de la función: minúsculas, números y guiones');
    tool('wyrd_set_site_ai', {
      title: 'Crear o cambiar una función de IA del sitio',
      description: 'GASTA DINERO cada vez que un visitante la usa (con los topes fijos de Wyrd por visitante, por sitio y por día, que no se pueden subir). funcion = los mismos campos que devuelve wyrd_site_ai (kind, instructions, knowledge, model, output_schema, accepts_images, max_output_tokens, enabled, requires, data). Paso 1: muestra cómo está hoy y cómo quedaría, y da report_id; NO guarda. Paso 2: report_id + confirm: true la guarda.',
      inputSchema: { project_id: siteId, name: aiName, funcion: z.record(z.string(), z.any()).optional(), ...twoStep },
      annotations: ann('Crear o cambiar una función de IA del sitio', true),
    }, 'wyrd:write', withSite(async (p, { name, funcion, report_id, confirm }) => {
      const t = await token();
      if (confirm === true) {
        const rep = takeReport('ai_save', p, report_id);
        if (!rep || rep.payload.name !== name) return toolError('Informe no encontrado o vencido. Vuelve a empezar (paso 1).');
        const r = await api(t, 'PUT', `/api/projects/${p.id}/site-ai/${name}`, rep.payload.funcion);
        return r.ok ? fitResult({ ok: true, funcion: r.body.function }) : toolError(errOf(r, 'No se pudo guardar la función'));
      }
      if (!funcion) return toolError('Falta funcion (paso 1) o report_id con confirm: true (paso 2).');
      const cur = await api(t, 'GET', `/api/projects/${p.id}/site-ai`);
      if (!cur.ok) return toolError(errOf(cur, 'No se pudo leer la IA del sitio'));
      const hoy = (cur.body.functions ?? []).find((f) => f.name === name) ?? null;
      return fitResult({ report_id: pending('ai_save', p, { name, funcion }), hoy: hoy ?? 'no existe: se crea nueva', quedaria: funcion, nota: 'Wyrd valida los campos al guardar (paso 2); si algo no vale, no se guarda nada.', siguiente: ASK });
    }));

    tool('wyrd_delete_site_ai', {
      title: 'Quitar una función de IA del sitio',
      description: 'Borra una función de IA del sitio: lo que en el sitio la use dejará de responder. Paso 1 muestra la función y da report_id; paso 2 con confirm: true la borra. No gasta créditos.',
      inputSchema: { project_id: siteId, name: aiName, ...twoStep }, annotations: ann('Quitar una función de IA del sitio', true),
    }, 'wyrd:write', withSite(async (p, { name, report_id, confirm }) => {
      const t = await token();
      if (confirm === true) {
        const rep = takeReport('ai_delete', p, report_id);
        if (!rep || rep.payload.name !== name) return toolError('Informe no encontrado o vencido. Vuelve a empezar (paso 1).');
        const r = await api(t, 'DELETE', `/api/projects/${p.id}/site-ai/${name}`);
        return r.ok ? toolResult({ ok: true, borrada: name }) : toolError(errOf(r, 'No se pudo borrar la función'));
      }
      const cur = await api(t, 'GET', `/api/projects/${p.id}/site-ai`);
      if (!cur.ok) return toolError(errOf(cur, 'No se pudo leer la IA del sitio'));
      const f = (cur.body.functions ?? []).find((x) => x.name === name);
      if (!f) return toolError(`No existe la función «${name}».`);
      return fitResult({ report_id: pending('ai_delete', p, { name }), se_borraria: f, siguiente: ASK });
    }));

    return {
      /** Para wyrd_edit_status (registrado en mcp.js desde M1). */
      editStatus: async (editId) => {
        const rec = edits.get(editId);
        if (!rec || rec.userId !== userId) return null;
        let pasos = [];
        if (rec.state === 'en_curso' && rec.kind !== 'publish') {   // B-4: una publicación no tiene pasos
          const pr = await api(await token(), 'GET', `/api/projects/${rec.projectId}/static-edit/progress/${encodeURIComponent(editId)}`).catch(() => null);
          pasos = pr?.ok ? pr.body.steps ?? [] : [];
        }
        return { edit_id: editId, project_id: rec.projectId, estado: rec.state, segundos: Math.round(((rec.ended ?? now()) - rec.started) / 1000), ...(rec.ended ? {} : { nota_segundos: 'lleva corriendo' }), ...(pasos.length ? { pasos } : {}), ...(rec.result ? { resultado: rec.result } : {}), ...(rec.error ? { error: rec.error } : {}) };
      },
    };
  }

  return { registerRoutes, registerTools, _state: { uploads, downloads, edits, reports } };
}
