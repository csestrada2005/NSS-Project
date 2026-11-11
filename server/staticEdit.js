// Editar por chat un sitio importado (kind 'static') — B1 (2026-11-12). Carril corto PROPIO: no usa el pipeline de generación
// ni /api/chat-forge. El navegador sólo manda el pedido; aquí se leen los archivos de la base, se llama al modelo, se aplican los
// bloques SEARCH/REPLACE, se revisa que el sitio no quede roto y recién entonces se guarda. Nada del sitio se ejecuta (sólo se analiza).
import { randomUUID } from 'node:crypto';
import { parseSearchReplaceBlocks, applySearchReplace } from '../src/utils/applyEdits.js';

export const EDIT_LIMITS = { editableBytes: 300 * 1024, messageChars: 2000, history: 6, maxShrink: 0.4 };
export const EDIT_MODEL = 'claude-sonnet-4-6';   // el mismo que usa el Implementer para ediciones
export const MSG = {
  tooHeavy: 'Este sitio trae archivos muy pesados para editarse por chat todavía (por ejemplo imágenes incrustadas en el HTML). Llega en un siguiente bloque.',
  failed: 'No pude aplicar ese cambio sin romper el sitio. Intenta pedirlo de otra forma.',
  busy: 'Ya hay un cambio en curso',
};

import { STATIC_LIMITS, classifyPath, contentTypeFor } from '../src/utils/staticSite.js';
import { supabaseSiteRepo } from './staticImport.js';

export const MAX_IMAGES = 6;
const ONLY_IMAGES = 'Por ahora solo puedo usar imágenes en un sitio importado.';

/** Prompt de sistema. Con fotos adjuntas desaparece la regla «NO_PUEDO si pide una foto» (B2). */
export function systemPrompt(hasImages) {
  const photoRule = hasImages
    ? `- The user attached new images. They are ALREADY saved in the site at the paths listed in the message: use those exact relative paths (for example src="assets/photo.webp"); never invent other image files. Favicon: add or replace <link rel="icon" href="assets/…"> in <head>. Share image: set og:image, twitter:image and twitter:card (summary_large_image) in <head>; og:image must be an absolute URL when the message gives the published address.
- If the request needs a database, Google forms/sheets or payments, reply with ONLY: NO_PUEDO: <one short sentence for the user, in the user's language>`
    : `- If the request needs a photo or file the user did not attach, reply with ONLY: NO_PUEDO: <say, in the user's language: attach the photo in the chat and tell me where to put it>. If it needs a database, Google forms/sheets or payments, reply with ONLY: NO_PUEDO: <one short sentence for the user, in the user's language>`;
  return `You edit an EXISTING static website (plain HTML, CSS and JS files). The user asks for a change in plain words.
Rules:
- Make the smallest change that does what was asked. Keep the design, structure and behavior of everything else.
- Never rewrite a whole file. Never create new files. Never touch files you were not given.
- Do not add libraries, CDNs or external services unless the user asked for them. Do not touch vendor or library code.
${photoRule}
${OUTPUT_FORMAT}`;
}
const EXT_BY_MIME = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
const VISIBLE_MIME = new Set(['image/webp', 'image/png', 'image/jpeg', 'image/gif']);   // los que el modelo puede ver

/** assets/<nombre-limpio>.<ext>: minúsculas, guiones, sin acentos; si ya existe en `taken`, sufijo -2, -3… (null = tipo no admitido). */
export function cleanAssetName(originalName, mime, taken) {
  const ext = EXT_BY_MIME[mime];
  if (!ext) return null;
  const stem = String(originalName ?? '').replace(/\.[^.]*$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'imagen';
  let path = `assets/${stem}.${ext}`;
  for (let n = 2; taken.has(path); n++) path = `assets/${stem}-${n}.${ext}`;
  return path;
}

/**
 * Revisa los adjuntos ANTES de copiar nada. `rows`: filas de forge_assets ya filtradas por proyecto; `siteRows`: índice actual del sitio.
 * → { items: [{ row, path }] } | { error: { status, code, message } }
 */
export function planAssets(ids, rows, siteRows) {
  const bad = (status, code, message) => ({ error: { status, code, message } });
  const unique = [...new Set(ids)];
  if (unique.length === 0) return { items: [] };
  if (unique.length > MAX_IMAGES) return bad(400, 'TOO_MANY_IMAGES', `Puedes adjuntar hasta ${MAX_IMAGES} imágenes por mensaje.`);
  const byId = new Map(rows.map((r) => [r.id, r]));
  if (unique.some((id) => typeof id !== 'string' || !byId.has(id))) return bad(400, 'FOREIGN_ASSET', 'Uno de los adjuntos no es de este proyecto.');
  const taken = new Set(siteRows.map((s) => s.path));
  let total = siteRows.reduce((s, f) => s + Number(f.size_bytes), 0);
  const items = [];
  for (const id of unique) {
    const row = byId.get(id);
    if (row.kind !== 'image') return bad(400, 'NOT_IMAGE', ONLY_IMAGES);
    const path = cleanAssetName(row.original_name, row.mime_type, taken);
    if (!path || classifyPath(path).action !== 'ok') return bad(400, 'NOT_IMAGE', ONLY_IMAGES);
    if (row.size_bytes > STATIC_LIMITS.fileBytes) return bad(413, 'TOO_LARGE', 'Una de las imágenes pesa más de 10 MB.');
    total += Number(row.size_bytes);
    taken.add(path);
    items.push({ row, path });
  }
  if (total > STATIC_LIMITS.totalBytes) return bad(413, 'TOO_LARGE', 'El sitio pasaría de 25 MB con esas imágenes.');
  if (siteRows.length + items.length > STATIC_LIMITS.files) return bad(413, 'TOO_MANY', `El sitio pasaría de ${STATIC_LIMITS.files} archivos.`);
  return { items };
}

/** Texto que acompaña al pedido: qué archivo nuevo es cuál y a qué dirección apuntar para compartir. */
export function attachmentsNote(attachments, publishedUrl) {
  const list = attachments.map((a, i) => `${i + 1}. ${a.path} (original name: ${a.name})`).join('\n');
  const addr = publishedUrl
    ? `Published site address: ${publishedUrl} (use it to build absolute og:image / twitter:image URLs).`
    : 'The site is not published yet: use a relative path for og:image / twitter:image and say in the summary that it will show when sharing after publishing (in the user\'s language).';
  return `New image files available (already saved in the site; the attached images appear in this same order):\n${list}\n${addr}`;
}

const OUTPUT_FORMAT = `Output format (nothing else):

FILE: <exact path as given>
<<<<<<< SEARCH
<exact lines currently in the file, enough to be unique>
=======
<replacement lines>
>>>>>>> REPLACE
(repeat blocks, and FILE sections as needed; every SEARCH must match exactly ONE place in its file)
SUMMARY: <one or two sentences saying what you changed, in the user's language>`;

const EDITABLE_EXT = /\.(html|css|js|mjs|json|svg)$/i;
const EXCLUDED_DIR = /(^|\/)(vendor|lib|node_modules)\//i;

export function isEditablePath(path) {
  return EDITABLE_EXT.test(path) && !EXCLUDED_DIR.test(path) && !/\.min\./i.test(path);
}

/** Filas de forge_site_files que el modelo puede ver y cambiar. */
export function pickEditable(siteRows) {
  return siteRows.filter((r) => r.stored_in === 'files' && isEditablePath(r.path)).map((r) => r.path);
}

/** Respuesta del modelo → { files: Map(ruta → bloques), summary }. Sin bloques en ninguna ruta, files queda vacío. */
export function parseEditResponse(text) {
  const files = new Map();
  const marks = [...text.matchAll(/^FILE:[ \t]*(.+?)[ \t]*$/gm)];
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].index : text.length;
    const blocks = parseSearchReplaceBlocks(text.slice(m.index + m[0].length, end));
    if (blocks.length) files.set(m[1], [...(files.get(m[1]) ?? []), ...blocks]);
  });
  const s = text.match(/^SUMMARY:[ \t]*([\s\S]+)$/m);
  return { files, summary: s ? s[1].trim() : '' };
}

const JS_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript']);

/** Scripts en línea de un HTML que se deben analizar (sin src, tipo JS). */
export function inlineScripts(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = m[1];
    if (/\bsrc\s*=/i.test(attrs) || !m[2].trim()) continue;
    const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]*)/i)?.[1] ?? '').toLowerCase();
    if (JS_TYPES.has(type)) out.push({ code: m[2], module: type === 'module' });
  }
  return out;
}

/** Sólo ANALIZA (esbuild.transform): jamás ejecuta ni importa. Devuelve lista de errores (vacía = bien). */
export async function syntaxErrors(path, content, transform) {
  const jobs = /\.(js|mjs)$/i.test(path) ? [{ code: content, module: /\.mjs$/i.test(path) }]
    : /\.html$/i.test(path) ? inlineScripts(content) : [];
  const errs = [];
  for (const [i, j] of jobs.entries()) {
    try { await transform(j.code, { loader: 'js', ...(j.module ? { format: 'esm' } : {}) }); }
    catch (e) { errs.push(`${path}: syntax error${jobs.length > 1 ? ` in script #${i + 1}` : ''}: ${String(e?.errors?.[0]?.text ?? e?.message ?? e).slice(0, 200)}`); }
  }
  return errs;
}

/** </html> que desaparece o archivo que encoge más de 40% = respuesta cortada. */
export function truncationError(path, before, after) {
  if (/<\/html\s*>/i.test(before) && !/<\/html\s*>/i.test(after)) return `${path}: the closing </html> is missing`;
  if (before.length > 0 && after.length < before.length * (1 - EDIT_LIMITS.maxShrink)) return `${path}: the file shrank by more than 40%`;
  return null;
}

/**
 * Aplica la respuesta a los originales (Map ruta → texto). Todo o nada.
 * → { ok: true, changed: Map(ruta → texto nuevo) } | { ok: false, errors: [texto para el modelo] }
 */
export async function applyEditResponse(originals, text, transform) {
  const { files } = parseEditResponse(text);
  if (files.size === 0) return { ok: false, errors: ['No SEARCH/REPLACE blocks found. Use the exact output format.'] };
  const errors = [];
  const changed = new Map();
  for (const [path, blocks] of files) {
    if (!originals.has(path)) { errors.push(`${path}: not an editable file (only the given files can change; no new files)`); continue; }
    const r = applySearchReplace(originals.get(path), blocks);
    if (!r.ok) { errors.push(`${path}: ${r.reason}`); continue; }
    if (r.result === originals.get(path)) continue;
    const bad = truncationError(path, originals.get(path), r.result);
    if (bad) { errors.push(bad); continue; }
    errors.push(...await syntaxErrors(path, r.result, transform));
    changed.set(path, r.result);
  }
  if (errors.length) return { ok: false, errors };
  if (changed.size === 0) return { ok: false, errors: ['The edits changed nothing.'] };
  return { ok: true, changed };
}

const bytes = (s) => Buffer.byteLength(s, 'utf8');
const fail = (res, status, code, error) => res.status(status).json({ error, code });

/**
 * @param {import('express').Express} app
 * @param {{ repo: () => object|null, requireOwner: Function, enabled: () => boolean,
 *   callModel: (req: {system: object[], messages: object[]}) => Promise<{text: string, usage: object, stopReason?: string}>,
 *   accumulate: (intentId: string, rec: object, now: number) => void,
 *   transform: (code: string, opts: object) => Promise<unknown>, now?: () => number }} deps
 */
export function registerStaticEdit(app, { repo, requireOwner, enabled, callModel, accumulate, transform, now = Date.now, log = console.log, publishedUrl = async () => null }) {
  const busy = new Set();   // un solo retoque a la vez por proyecto (en memoria: un solo servidor)

  app.get('/api/static-edit/config', (_req, res) => res.json({ enabled: Boolean(enabled()) }));

  app.post('/api/projects/:projectId/static-edit', async (req, res) => {
    const { projectId } = req.params;
    if (!enabled()) return fail(res, 404, 'DISABLED', 'Esta función no está disponible.');
    if (!(await requireOwner(req, res, projectId))) return;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 1 || message.length > EDIT_LIMITS.messageChars) return fail(res, 400, 'BAD_MESSAGE', `El mensaje debe tener entre 1 y ${EDIT_LIMITS.messageChars} caracteres.`);
    const r = repo();
    if (!r) return fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.');
    if (busy.has(projectId)) return fail(res, 409, 'BUSY', MSG.busy);
    busy.add(projectId);
    let originals = null;
    const removeCopied = async (list) => {
      await r.removeBinary(projectId, list).catch((e) => console.error('[staticEdit] no se pudo borrar lo copiado:', e?.message ?? e));
      await r.removeSiteFilesByPath(projectId, list).catch((e) => console.error('[staticEdit] no se pudo borrar el índice:', e?.message ?? e));
    };
    let copied = [];        // fotos nuevas ya copiadas al sitio; si el retoque no se guarda, se borran (nada huérfano)
    let keep = false;
    const t0 = now();
    const st = { started: false, calls: 0, input: 0, output: 0, cacheWrite: 0, cacheRead: 0, outcome: 'rejected' };
    try {
      const project = await r.getProject(projectId);
      if (!project || project.user_id !== req.userId) return fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.');
      if (project.kind !== 'static') return fail(res, 409, 'NOT_STATIC', 'Este proyecto no es un sitio importado.');

      const siteRows = await r.listSiteFiles(projectId);
      const paths = pickEditable(siteRows);
      if (paths.length === 0) return fail(res, 422, 'NO_FILES', 'Este sitio no tiene archivos que se puedan editar por chat.');
      originals = await r.readTexts(projectId, paths);
      let total = 0;
      for (const c of originals.values()) total += bytes(c);
      if (total > EDIT_LIMITS.editableBytes) return fail(res, 413, 'TOO_HEAVY', MSG.tooHeavy);

      const history = (await r.recentChat(projectId, EDIT_LIMITS.history + 1)).filter((m) => m.content);
      const last = history[history.length - 1];
      if (last?.role === 'user' && last.content.includes(message)) history.pop();   // el pedido actual ya pudo guardarse
      const turns = [];
      for (const m of history.slice(-EDIT_LIMITS.history)) {   // la API exige alternar roles
        if (turns.length === 0 && m.role !== 'user') continue;
        if (turns.length && turns[turns.length - 1].role === m.role) turns[turns.length - 1].content += `\n${m.content}`;
        else turns.push({ role: m.role, content: m.content });
      }
      if (turns.length && turns[turns.length - 1].role === 'user') turns.pop();
      // B2: fotos adjuntas → se validan, se copian al almacén del sitio y el modelo las ve.
      const assetIds = Array.isArray(req.body?.assetIds) ? req.body.assetIds : [];
      const attachments = [];
      if (assetIds.length > 0) {
        if (new Set(assetIds).size > MAX_IMAGES) return fail(res, 400, 'TOO_MANY_IMAGES', `Puedes adjuntar hasta ${MAX_IMAGES} imágenes por mensaje.`);
        const plan = planAssets(assetIds, await r.getAssets(projectId, assetIds.filter((x) => typeof x === 'string')), siteRows);
        if (plan.error) return fail(res, plan.error.status, plan.error.code, plan.error.message);
        for (const { row, path } of plan.items) {
          const buf = await r.downloadAsset(row);
          const contentType = contentTypeFor(path);
          await r.putBinary(projectId, path, buf, contentType);
          try {
            await r.addSiteFile({ project_id: projectId, path, size_bytes: buf.length, content_type: contentType, stored_in: 'bucket' });
          } catch (err) { await r.removeBinary(projectId, [path]).catch(() => {}); throw err; }
          copied.push(path);
          attachments.push({ path, name: row.original_name, mime: row.mime_type, buf });
        }
      }
      const withImages = attachments.length > 0;
      const fileBlock = [...originals].map(([p, c]) => `=== ${p} ===\n${c}`).join('\n\n');
      const system = [
        { type: 'text', text: systemPrompt(withImages) },
        { type: 'text', text: `SITE FILES:\n\n${fileBlock}`, cache_control: { type: 'ephemeral' } },
      ];
      // Sin cabecera el servidor pone su propio id: ningún retoque llama al modelo sin acumular.
      const intentId = req.headers['x-forge-intent-id'] || randomUUID();
      const ask = async (messages) => {
        const out = await callModel({ system, messages });
        const u = out.usage ?? {};
        // Aquí SÍ se cuenta la caché (escritura y lectura); /api/chat-forge queda como está.
        const tokensInput = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
        accumulate(intentId, { userId: req.userId, projectId, intentType: 'static_edit', tokensInput, tokensOutput: u.output_tokens ?? 0 }, now());
        st.calls++; st.input += u.input_tokens ?? 0; st.output += u.output_tokens ?? 0;
        st.cacheWrite += u.cache_creation_input_tokens ?? 0; st.cacheRead += u.cache_read_input_tokens ?? 0;
        return out;
      };

      let userContent = message;
      if (withImages) {
        const note = attachmentsNote(attachments, await Promise.resolve(publishedUrl(projectId)).catch(() => null));
        userContent = [
          ...attachments.filter((a) => VISIBLE_MIME.has(a.mime))
            .map((a) => ({ type: 'image', source: { type: 'base64', media_type: a.mime, data: a.buf.toString('base64') } })),
          { type: 'text', text: `${message}\n\n${note}` },
        ];
      }
      let messages = [...turns, { role: 'user', content: userContent }];
      let result = null;
      st.started = true;
      for (let attempt = 0; attempt < 2; attempt++) {
        const out = await ask(messages);
        const text = (out.text ?? '').trim();
        if (text.startsWith('NO_PUEDO:')) {
          st.outcome = 'no_puedo';
          return res.json({ summary: text.replace(/^NO_PUEDO:\s*/, ''), changed: [] });
        }
        const applied = out.stopReason === 'max_tokens'
          ? { ok: false, errors: ['The answer was cut off (too long). Make fewer or smaller edits.'] }
          : await applyEditResponse(originals, text, transform);
        if (applied.ok) { result = { applied, summary: parseEditResponse(text).summary }; break; }
        messages = [...messages, { role: 'assistant', content: text || '(empty)' },
          { role: 'user', content: `Your edits were rejected, nothing was saved:\n- ${applied.errors.join('\n- ')}\nSend corrected edits in the same format for the original files.` }];
      }
      if (!result) return fail(res, 422, 'CANNOT_APPLY', MSG.failed);

      const { changed } = result.applied;
      // Una foto que ningún archivo cambiado usa se borra: no se deja nada sin referencia.
      const unused = copied.filter((p) => ![...changed.values()].some((c) => c.includes(p)));
      if (unused.length > 0) { await removeCopied(unused); copied = copied.filter((p) => !unused.includes(p)); }
      try {
        await r.writeTexts(projectId, changed);
        await r.setSizes(projectId, [...changed].map(([path, c]) => ({ path, size: bytes(c) })));
      } catch (err) {
        console.error('[staticEdit] save failed, restoring:', err?.message ?? err);
        const back = new Map([...changed.keys()].map((p) => [p, originals.get(p)]));
        await r.writeTexts(projectId, back).catch((e) => console.error('[staticEdit] RESTORE FAILED:', e?.message ?? e));
        await r.setSizes(projectId, [...back].map(([path, c]) => ({ path, size: bytes(c) }))).catch(() => {});
        st.outcome = 'save_failed';
        return fail(res, 500, 'SAVE_FAILED', 'No se pudo guardar el cambio. El sitio quedó como estaba.');
      }
      st.outcome = 'ok';
      keep = true;
      res.json({ summary: result.summary || 'Listo.', changed: [...changed.keys()] });
    } catch (err) {
      console.error('[staticEdit] failed:', err?.message ?? err);
      fail(res, 502, 'EDIT_FAILED', 'No se pudo aplicar el cambio. Intenta de nuevo.');
    } finally {
      if (!keep && copied.length > 0) await removeCopied(copied);
      busy.delete(projectId);
      if (st.started) {
        log(`[static-edit] project=${projectId} ms=${now() - t0} calls=${st.calls} input=${st.input} output=${st.output} cache_write=${st.cacheWrite} cache_read=${st.cacheRead} result=${st.outcome}`);
      }
    }
  });

  // Tras «Deshacer» el navegador reescribe forge_files; aquí se vuelve a calcular el tamaño que dice el índice.
  app.post('/api/projects/:projectId/static-edit/resync', async (req, res) => {
    const { projectId } = req.params;
    if (!enabled()) return fail(res, 404, 'DISABLED', 'Esta función no está disponible.');
    if (!(await requireOwner(req, res, projectId))) return;
    try {
      const r = repo();
      if (!r) return fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.');
      const project = await r.getProject(projectId);
      if (!project || project.user_id !== req.userId || project.kind !== 'static') return fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.');
      const rows = (await r.listSiteFiles(projectId)).filter((s) => s.stored_in === 'files');
      const texts = await r.readTexts(projectId, rows.map((s) => s.path));
      const diff = rows.filter((s) => texts.has(s.path) && bytes(texts.get(s.path)) !== Number(s.size_bytes))
        .map((s) => ({ path: s.path, size: bytes(texts.get(s.path)) }));
      await r.setSizes(projectId, diff);
      res.json({ ok: true, updated: diff.length });
    } catch (err) {
      console.error('[staticEdit] resync failed:', err?.message ?? err);
      fail(res, 502, 'RESYNC_FAILED', 'No se pudo sincronizar.');
    }
  });
}

/** Acceso real a la base (llave de servicio). Los errores se lanzan. */
export function supabaseEditRepo(db) {
  if (!db) return null;
  const ok = ({ error }) => { if (error) throw new Error(error.message); };
  return {
    ...supabaseSiteRepo(db),   // putBinary / addSiteFile / removeBinary: los mismos de la importación
    // Sólo filas de ESTE proyecto: un id de otro proyecto simplemente no aparece y el servidor lo rechaza.
    async getAssets(projectId, ids) {
      const r = await db.from('forge_assets').select('id, kind, storage_path, mime_type, size_bytes, original_name').eq('project_id', projectId).in('id', ids);
      ok(r);
      return r.data ?? [];
    },
    async downloadAsset(row) {
      const { data, error } = await db.storage.from('project-assets').download(row.storage_path);
      if (error || !data) throw new Error(error?.message ?? 'sin datos');
      return Buffer.from(await data.arrayBuffer());
    },
    async removeSiteFilesByPath(projectId, paths) {
      if (paths.length === 0) return;
      ok(await db.from('forge_site_files').delete().eq('project_id', projectId).in('path', paths));
    },
    async getProject(id) {
      const r = await db.from('forge_projects').select('id, user_id, kind').eq('id', id).maybeSingle();
      ok(r);
      return r.data ?? null;
    },
    async listSiteFiles(projectId) {
      const r = await db.from('forge_site_files').select('path, size_bytes, stored_in').eq('project_id', projectId);
      ok(r);
      return r.data ?? [];
    },
    async readTexts(projectId, paths) {
      if (paths.length === 0) return new Map();
      const r = await db.from('forge_files').select('path, content').eq('project_id', projectId).in('path', paths);
      ok(r);
      return new Map((r.data ?? []).map((x) => [x.path, x.content ?? '']));
    },
    async writeTexts(projectId, map) {
      if (map.size === 0) return;
      ok(await db.from('forge_files').upsert([...map].map(([path, content]) => ({ project_id: projectId, path, content })), { onConflict: 'project_id,path' }));
    },
    async setSizes(projectId, list) {
      for (const { path, size } of list) ok(await db.from('forge_site_files').update({ size_bytes: size }).eq('project_id', projectId).eq('path', path));
    },
    async recentChat(projectId, n) {
      const r = await db.from('forge_chat_messages').select('role, content').eq('project_id', projectId).order('created_at', { ascending: false }).limit(n);
      if (r.error) return [];   // sin historial el retoque sigue valiendo
      return (r.data ?? []).reverse().filter((m) => m.role === 'user' || m.role === 'assistant');
    },
  };
}

/** Llamada real a Anthropic desde el servidor. */
export function anthropicModel(apiKey, fetchImpl = fetch) {
  return async ({ system, messages }) => {
    const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: EDIT_MODEL, max_tokens: 24000, system, messages }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(`Anthropic ${response.status}: ${data?.error?.message ?? ''}`);
    return { text: data.content?.[0]?.text ?? '', usage: data.usage ?? {}, stopReason: data.stop_reason };
  };
}
