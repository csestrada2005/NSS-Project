// Reemplazar el diseño de un sitio importado con un ZIP nuevo — bloque C1 (2026-11-17).
//
// Flujo: 1) el ZIP nuevo se sube a una zona de espera (incoming/<proyecto>/…) y el sitio vivo no se toca
//        2) /analyze compara y dice qué se conserva y qué se pierde (búsqueda de texto, sin modelo)
//        3) /apply respalda el sitio vivo (backup/<proyecto>/…), lo reemplaza entero y, si algo falla, lo restaura desde el respaldo
//        4) /restore vuelve al respaldo (y lo consume).
// No se tocan: la copia del cliente, lo publicado, forge_site_ai, Google, la base del sitio ni el chat. Sin tablas nuevas: el respaldo y la
// zona de espera son carpetas del almacén con su manifest .json al lado.
import { SITE_BUCKET, checkUpload } from './staticImport.js';
import { isReservedPath } from '../src/utils/staticSite.js';
import { NOTES_FILE, notesSection, mergeNotes } from './staticNotes.js';
import { DB_CONFIG_PATH, plugDb, readSupabaseUmd, supabaseStaticDbRepo } from './staticDb.js';
import { loggerFor } from './errorLog.js';
import { mayEditProject } from './projectAccess.js';
import { selectAll } from './selectAll.js';
const logError = loggerFor('sitio');

const fail = (res, status, code, error) => res.status(status).json({ error, code });
const isHtml = (p) => /\.html?$/i.test(p);
/** Lo de Wyrd (wyrd/…, vendor/supabase.js) no es del diseño. El zip no lo trae: checkUpload lo rechaza y el navegador lo descarta con aviso. */
const wyrdOwned = isReservedPath;

// Qué «conexiones» detecta el análisis en el código del sitio (texto plano; solo cuenta archivos).
const SIMPLE = [
  { key: 'db', label: 'La base de datos (wyrdDb)', re: /\bwyrdDb\b/ },
  { key: 'auth', label: 'Las cuentas de usuarios (wyrdAuth)', re: /\bwyrdAuth\b/ },
  { key: 'pay', label: 'El cobro con tarjeta (wyrdPay)', re: /\bwyrdPay\b/ },
  { key: 'form', label: 'El envío de formularios a tu Google', re: /\/api\/public\/form\// },
  { key: 'booking', label: 'La agenda de llamadas', re: /\/api\/public\/site\/[^\s'"`/]+\/booking/ },
  { key: 'availability', label: 'Los horarios libres de la agenda', re: /\/api\/public\/site\/[^\s'"`/]+\/availability/ },
  { key: 'upload', label: 'La subida de archivos a tu Drive', re: /\/api\/public\/site\/[^\s'"`/]+\/upload/ },
  { key: 'google', label: 'Entrar con Google', re: /\/api\/public\/site\/[^\s'"`/]+\/google\/(?:start|mode)/ },
];
const TABLE_RE = /\bwyrdDb\s*\.\s*from\(\s*['"`]([\w.-]+)['"`]/g;
const AI_RE = [/\/api\/public\/site\/[^\s'"`/]+\/ai\/([\w-]+)/g, /\bwyrdAi\s*\.\s*call\(\s*['"`]([\w-]+)['"`]/g];
const MARKERS = { envio: /\/\/\s*WYRD:\s*conectar\s+env[ií]o/gi, cuentas: /\/\/\s*WYRD:\s*conectar\s+cuentas/gi, pedido: /\/\/\s*WYRD:\s*conectar\s+pedido/gi };

/** Cuenta, por conexión, en cuántos archivos aparece. texts: Map(path → texto). → Map(key → { label, kind, name?, files }) */
export function scanConnections(texts) {
  const out = new Map();
  const hit = (key, label, extra) => { const e = out.get(key) ?? { key, label, ...extra, files: 0 }; e.files += 1; out.set(key, e); };
  for (const [, text] of texts) {
    for (const s of SIMPLE) if (s.re.test(text)) hit(s.key, s.label, { kind: s.key });
    const seen = new Set();
    for (const m of text.matchAll(TABLE_RE)) if (!seen.has(`t:${m[1]}`)) { seen.add(`t:${m[1]}`); hit(`table:${m[1]}`, `La tabla «${m[1]}»`, { kind: 'table', name: m[1] }); }
    for (const re of AI_RE) for (const m of text.matchAll(re)) if (!seen.has(`a:${m[1]}`)) { seen.add(`a:${m[1]}`); hit(`ai:${m[1]}`, `La función de IA «${m[1]}»`, { kind: 'ai', name: m[1] }); }
  }
  return out;
}

const countMarkers = (texts) => {
  const n = { envio: 0, cuentas: 0, pedido: 0 };
  for (const [, t] of texts) for (const k of Object.keys(n)) n[k] += (t.match(MARKERS[k]) ?? []).length;
  return n;
};

export function registerStaticReplace(app, { repo, requireOwner, enabled, busy = new Set(), keptInfo = async () => ({}), readUmd = readSupabaseUmd, now = Date.now, log = console.log }) {
  const zoneBusy = new Set();   // una operación de zona de espera / cambio a la vez por proyecto
  const jobs = new Map();       // proyecto → último aplicar/restaurar { kind, state: running|ok|restored|failed, done, total, code?, error? } (en memoria)

  // Compuerta: interruptor, dueño, almacén y proyecto importado (kind='static'). Devuelve r o null (ya respondió).
  async function gate(req, res) {
    if (!enabled()) { fail(res, 404, 'DISABLED', 'Esta función no está disponible.'); return null; }
    const { projectId } = req.params;
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const project = await r.getProject(projectId);
    if (!mayEditProject(req, project)) { fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.'); return null; }
    if (project.kind !== 'static') { fail(res, 409, 'NOT_STATIC', 'Solo un sitio importado puede reemplazar su diseño.'); return null; }
    return r;
  }

  /** Corre fn con el candado de zona; si ya hay otra operación, responde 409. */
  async function locked(req, res, fn) {
    const { projectId } = req.params;
    if (zoneBusy.has(projectId)) return fail(res, 409, 'BUSY', 'Ya hay un reemplazo en curso. Espera un momento.');
    zoneBusy.add(projectId);
    try { return await fn(); } finally { zoneBusy.delete(projectId); }
  }
  const guarded = (code, failMsg, fn) => async (req, res) => {
    try {
      const r = await gate(req, res);
      if (!r) return;
      await locked(req, res, () => fn(r, req, res));
    } catch (err) {
      logError(`[static-replace] ${code} failed:`, err?.message ?? err);
      if (!res.headersSent) fail(res, 502, code, failMsg);
    }
  };

  app.get('/api/static-replace/config', (_req, res) => res.json({ enabled: Boolean(enabled()) }));

  // ¿hay respaldo? (para el botón «Restaurar diseño anterior»)
  app.get('/api/projects/:projectId/static-replace/status', async (req, res) => {
    try {
      const r = await gate(req, res);
      if (!r) return;
      const b = await r.getZone('backup', req.params.projectId);
      // pending sin trabajo en curso = el último cambio no terminó (el servidor se reinició a la mitad): el sitio puede verse incompleto.
      res.json({ backup: b ? { created_at: b.created_at, files: b.files.length, pending: b.pending === true } : null, job: jobs.get(req.params.projectId) ?? null });
    } catch (err) {
      logError('[static-replace] status failed:', err?.message ?? err);
      fail(res, 502, 'STATUS_FAILED', 'No se pudo leer el estado.');
    }
  });

  // Paso 1: empezar de cero la zona de espera (borra la subida a medias anterior, si la hay).
  app.post('/api/projects/:projectId/static-replace/start', guarded('START_FAILED', 'No se pudo preparar la subida.', async (r, req, res) => {
    const { projectId } = req.params;
    await r.clearZone('incoming', projectId);
    await r.putZoneManifest('incoming', projectId, { created_at: new Date(now()).toISOString(), files: [] });
    res.json({ ok: true });
  }));

  // Paso 2: un archivo a la zona de espera. Mismas validaciones y topes que la importación. El navegador manda 4 a la vez: los archivos se
  // guardan en paralelo y solo la lista (manifest) se anota de uno en uno, releyéndola, para que dos archivos juntos no se pisen.
  const manifestQueue = new Map();   // proyecto → promesa de la última anotación
  const inQueue = (projectId, fn) => {
    const run = (manifestQueue.get(projectId) ?? Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    manifestQueue.set(projectId, tail);
    tail.then(() => { if (manifestQueue.get(projectId) === tail) manifestQueue.delete(projectId); });
    return run;
  };
  app.post('/api/projects/:projectId/static-replace/files', async (req, res) => {
    try {
      const r = await gate(req, res);
      if (!r) return;
      const { projectId } = req.params;
      if (zoneBusy.has(projectId)) return fail(res, 409, 'BUSY', 'Ya hay un reemplazo en curso. Espera un momento.');
      const first = await r.getZone('incoming', projectId);
      if (!first) return fail(res, 409, 'NO_UPLOAD', 'Primero empieza la subida.');
      const v = checkUpload(req.body, first.files);
      if (v.error) return fail(res, v.status, v.code, v.error);
      const { n, buffer, stored_in, content_type } = v;
      await r.putZoneFile('incoming', projectId, n.path, buffer, content_type);
      const out = await inQueue(projectId, async () => {
        const manifest = await r.getZone('incoming', projectId);
        if (!manifest) { await r.removeZoneFile('incoming', projectId, n.path).catch(() => {}); return { status: 409, code: 'NO_UPLOAD', error: 'La subida se canceló.' }; }
        const again = checkUpload(req.body, manifest.files);   // los topes y «ya se subió» con la lista de ahora
        if (again.error) {
          if (again.code !== 'DUPLICATE') await r.removeZoneFile('incoming', projectId, n.path).catch(() => {});
          return again;
        }
        try {
          await r.putZoneManifest('incoming', projectId, { ...manifest, files: [...manifest.files, { path: n.path, size_bytes: buffer.length, content_type, stored_in }] });
        } catch (err) {
          await r.removeZoneFile('incoming', projectId, n.path).catch(() => {});
          throw err;
        }
        return null;
      });
      if (out) return fail(res, out.status, out.code, out.error);
      res.json({ ok: true, path: n.path, stored_in });
    } catch (err) {
      logError('[static-replace] UPLOAD_FAILED failed:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'UPLOAD_FAILED', 'No se pudo guardar el archivo.');
    }
  });

  // Cancelar: borra la zona de espera. El sitio vivo no se toca.
  app.post('/api/projects/:projectId/static-replace/abort', guarded('ABORT_FAILED', 'No se pudo limpiar la subida.', async (r, req, res) => {
    await r.clearZone('incoming', req.params.projectId);
    res.json({ ok: true });
  }));

  /** La zona de espera completa y sin los archivos de Wyrd. null si no hay subida o no trae index.html (ya respondió). */
  async function incomingReady(r, projectId, res) {
    const m = await r.getZone('incoming', projectId);
    if (!m || m.files.length === 0) { fail(res, 409, 'NO_UPLOAD', 'No hay un ZIP subido para reemplazar.'); return null; }
    if (!m.files.some((f) => f.path === 'index.html')) { fail(res, 400, 'NO_INDEX', 'Falta index.html en la raíz del sitio.'); return null; }
    return { keep: m.files };
  }

  const liveTexts = async (r, projectId, site) => {
    const paths = site.filter((f) => f.stored_in === 'files' && !wyrdOwned(f.path)).map((f) => f.path);
    const out = new Map();
    for (let i = 0; i < paths.length; i += 100) for (const [p, t] of await r.readTexts(projectId, paths.slice(i, i + 100))) out.set(p, t);
    return out;
  };

  // Paso 3: el informe. No cambia nada. Todo lo que sale del sitio es DATO para mostrar, nunca instrucciones.
  app.post('/api/projects/:projectId/static-replace/analyze', guarded('ANALYZE_FAILED', 'No se pudo analizar el ZIP.', async (r, req, res) => {
    const { projectId } = req.params;
    const inc = await incomingReady(r, projectId, res);
    if (!inc) return;
    const site = await r.listSiteFilesFull(projectId);
    const nowTexts = await liveTexts(r, projectId, site);
    const newTexts = new Map();
    for (const f of inc.keep) if (f.stored_in === 'files') newTexts.set(f.path, (await r.readZoneFile('incoming', projectId, f.path))?.toString('utf8') ?? '');

    const before = scanConnections(nowTexts);
    const after = scanConnections(newTexts);
    const lost = [...before.values()].filter((c) => !after.has(c.key)).map(({ key, label, kind, name, files }) => ({ key, label, kind, ...(name ? { name } : {}), filesNow: files, inZip: false }));

    const livePages = site.filter((f) => isHtml(f.path) && !wyrdOwned(f.path)).map((f) => f.path);
    const newPages = inc.keep.filter((f) => isHtml(f.path)).map((f) => f.path);
    const info = await keptInfo(projectId).catch(() => ({}));
    res.json({
      pages: { removed: livePages.filter((p) => !newPages.includes(p)), added: newPages.filter((p) => !livePages.includes(p)), kept: newPages.filter((p) => livePages.includes(p)) },
      kept: { db: site.some((f) => f.path === DB_CONFIG_PATH), tables: info.tables ?? [], ai: info.ai ?? [], google: Boolean(info.google), domain: info.domain ?? null, preview: true, clientCopy: true },
      lost,
      markers: countMarkers(newTexts),
      files: inc.keep.length,
    });
  }));

  /** Borra el sitio vivo y pone `files` (leídos de la zona). Si algo falla lanza; quien llama decide cómo recuperarse. */
  async function loadLive(r, projectId, zone, files, onFile = () => {}) {
    const old = await r.listSiteFilesFull(projectId);
    await r.removeBinary(projectId, old.filter((f) => f.stored_in === 'bucket').map((f) => f.path));
    await r.removeText(projectId, old.filter((f) => f.stored_in === 'files').map((f) => f.path));
    await r.removeSiteFiles(projectId);
    await eachLimit(files, async (f) => {
      const buf = await r.readZoneFile(zone, projectId, f.path);
      if (!buf) throw new Error(`falta ${f.path} en ${zone}`);
      if (f.stored_in === 'files') await r.putText(projectId, f.path, buf.toString('utf8'));
      else await r.putBinary(projectId, f.path, buf, f.content_type);
      await r.addSiteFile({ project_id: projectId, path: f.path, size_bytes: f.size_bytes, content_type: f.content_type, stored_in: f.stored_in });
      onFile();
    });
  }

  /** Copia el sitio vivo a la zona `zone` (borrando lo que hubiera). El respaldo nace «pending»: el cambio aún no termina. */
  async function snapshotLive(r, projectId, zone) {
    const files = await r.listSiteFilesFull(projectId);
    await r.clearZone(zone, projectId);
    try {
      for (let i = 0; i < files.length; i += 50) {
        const chunk = files.slice(i, i + 50);
        const texts = await r.readTexts(projectId, chunk.filter((f) => f.stored_in === 'files').map((f) => f.path));
        await eachLimit(chunk, async (f) => {
          const buf = f.stored_in === 'files' ? (texts.has(f.path) ? Buffer.from(texts.get(f.path), 'utf8') : null) : await r.readBinary(projectId, f.path);
          if (!buf) throw new Error(`falta ${f.path}`);
          await r.putZoneFile(zone, projectId, f.path, buf, f.content_type);
        });
      }
      await r.putZoneManifest(zone, projectId, { created_at: new Date(now()).toISOString(), files, pending: true });
    } catch (err) {
      await r.clearZone(zone, projectId).catch(() => {});
      throw err;
    }
    return files;
  }

  /**
   * E3: las «Notas de Wyrd» del sitio viejo pasan al final del NOTAS.md del diseño nuevo (el archivo de la zona de espera se reescribe ANTES
   * del cambio; el respaldo conserva el viejo tal cual). Un fallo aquí no frena el cambio de diseño: se registra y se sigue.
   */
  async function carryNotes(r, projectId, site, keep, readOld) {
    try {
      if (!site.some((f) => f.path === NOTES_FILE)) return keep;
      const section = notesSection((await readOld(NOTES_FILE)) ?? '');
      if (!section) return keep;
      const had = keep.some((f) => f.path === NOTES_FILE);
      const cur = had ? (await r.readZoneFile('incoming', projectId, NOTES_FILE))?.toString('utf8') ?? '' : '';
      const buf = Buffer.from(mergeNotes(cur, section), 'utf8');
      await r.putZoneFile('incoming', projectId, NOTES_FILE, buf, 'text/markdown');
      const entry = { path: NOTES_FILE, size_bytes: buf.length, content_type: 'text/markdown', stored_in: 'files' };
      return had ? keep.map((f) => (f.path === NOTES_FILE ? entry : f)) : [...keep, entry];
    } catch (err) {
      logError('[static-replace] no se pudieron pasar las notas:', err?.message ?? err);
      return keep;
    }
  }

  const liveConfig = async (site, read) => (site.some((f) => f.path === DB_CONFIG_PATH) ? (await read(DB_CONFIG_PATH)) ?? null : null);
  const readLive = (r, projectId) => async (p) => (await r.readTexts(projectId, [p])).get(p) ?? null;
  const readBackup = (r, projectId) => async (p) => (await r.readZoneFile('backup', projectId, p))?.toString('utf8') ?? null;
  const markBackup = async (r, projectId, pending) => { const m = await r.getZone('backup', projectId); if (m) await r.putZoneManifest('backup', projectId, { ...m, pending }); };

  /** El candado de edición por chat es el mismo conjunto `busy`. */
  const takeLive = (projectId, res) => {
    if (busy.has(projectId)) { fail(res, 409, 'EDIT_IN_PROGRESS', 'Hay una edición del chat en curso en este proyecto. Espera a que termine y vuelve a intentar.'); return false; }
    busy.add(projectId);
    return true;
  };

  // Aplicar y restaurar tardan minutos con sitios grandes (2026-12-15: 1 651 archivos, >10 min, el navegador cortó y el sitio quedó a
  // medias). Por eso corren en SEGUNDO PLANO: el servidor contesta 202 de inmediato y el navegador pregunta por /status cada pocos segundos.
  // Validaciones y candados se revisan ANTES de contestar; zoneBusy y busy se sueltan cuando el trabajo termina.
  async function startJob(req, res, code, failMsg, prepare, work) {
    const { projectId } = req.params;
    let started = false;
    try {
      const r = await gate(req, res);
      if (!r) return;
      if (zoneBusy.has(projectId)) return fail(res, 409, 'BUSY', 'Ya hay un reemplazo en curso. Espera un momento.');
      zoneBusy.add(projectId);
      try {
        const ctx = await prepare(r, projectId, res);
        if (!ctx || !takeLive(projectId, res)) return;
        started = true;
        const job = { kind: code === 'APPLY_FAILED' ? 'apply' : 'restore', state: 'running', done: 0, total: ctx.total };
        jobs.set(projectId, job);
        res.status(202).json({ started: true, total: ctx.total });
        work(r, projectId, ctx, job).finally(() => { busy.delete(projectId); zoneBusy.delete(projectId); });
      } finally {
        if (!started) zoneBusy.delete(projectId);
      }
    } catch (err) {
      logError(`[static-replace] ${code} failed:`, err?.message ?? err);
      if (!res.headersSent) fail(res, 502, code, failMsg);
    }
  }

  // Paso 4: el cambio. Respaldo → borrar → poner el nuevo → (si hay base) volver a conectar. Si falla, el respaldo vuelve a poner el sitio.
  // Si el cambio anterior quedó a medias (respaldo «pending»), el sitio vivo puede estar incompleto: NO se respalda, se conserva el respaldo
  // bueno y la configuración y las notas se leen de él.
  async function applyJob(r, projectId, inc, job) {
    const t0 = now();
    let filesOld = 0;
    let result = 'ok';
    const prev = await r.getZone('backup', projectId).catch(() => null);
    const keepBackup = prev?.pending === true;
    try {
      const site = await r.listSiteFilesFull(projectId);
      filesOld = site.length;
      const oldSite = keepBackup ? prev.files : site;
      const readOld = keepBackup ? readBackup(r, projectId) : readLive(r, projectId);
      const cfg = await liveConfig(oldSite, readOld);
      const backup = keepBackup ? prev.files : await snapshotLive(r, projectId, 'backup');
      try {
        await loadLive(r, projectId, 'incoming', await carryNotes(r, projectId, oldSite, inc.keep, readOld), () => { job.done += 1; });
        if (cfg) await plugDb(r, projectId, await r.listSiteFilesFull(projectId), cfg, readUmd);
      } catch (err) {
        logError('[static-replace] cambio a medias, restaurando:', err?.message ?? err);
        Object.assign(job, { done: 0, total: backup.length });
        try {
          await loadLive(r, projectId, 'backup', backup, () => { job.done += 1; });
          await markBackup(r, projectId, false).catch(() => {});
          result = 'restored';
          return Object.assign(job, { state: 'restored', code: 'APPLY_FAILED', error: 'No se pudo reemplazar el diseño. Tu sitio quedó como estaba.' });
        } catch (err2) {
          result = 'restore_failed';
          logError('[static-replace] la restauración también falló:', err2?.message ?? err2);
          return Object.assign(job, { state: 'failed', code: 'RESTORE_FAILED', error: 'No se pudo reemplazar el diseño y el sitio quedó incompleto. Pulsa «Restaurar diseño anterior».' });
        }
      }
      await markBackup(r, projectId, false);
      await r.clearZone('incoming', projectId).catch(() => {});
      Object.assign(job, { state: 'ok', files: inc.keep.length });
    } catch (err) {
      result = 'failed';
      logError('[static-replace] APPLY_FAILED failed:', err?.message ?? err);
      Object.assign(job, { state: 'failed', code: 'APPLY_FAILED', error: 'No se pudo reemplazar el diseño.' });
    } finally {
      log(`[static-replace] project=${projectId.slice(0, 8)} files_old=${filesOld} files_new=${inc.keep.length} ms=${now() - t0} result=${result}${keepBackup ? ' backup=kept' : ''}`);
    }
  }

  app.post('/api/projects/:projectId/static-replace/apply', (req, res) => startJob(req, res, 'APPLY_FAILED', 'No se pudo reemplazar el diseño.',
    async (r, projectId, res2) => { const inc = await incomingReady(r, projectId, res2); return inc && { ...inc, total: inc.keep.length }; },
    applyJob));

  // Restaurar el diseño anterior (el respaldo se consume). Mientras corre, el respaldo queda «pending»: si se cae, Aplicar no lo pisa.
  async function restoreJob(r, projectId, { backup }, job) {
    const t0 = now();
    let filesOld = 0;
    let result = 'restore_ok';
    try {
      const site = await r.listSiteFilesFull(projectId);
      filesOld = site.length;
      const cfg = await liveConfig(site, readLive(r, projectId));
      await markBackup(r, projectId, true);
      await loadLive(r, projectId, 'backup', backup.files, () => { job.done += 1; });
      if (cfg) await plugDb(r, projectId, await r.listSiteFilesFull(projectId), cfg, readUmd);   // la base se conectó después del respaldo: se vuelve a enchufar
      await r.clearZone('backup', projectId).catch(() => {});
      Object.assign(job, { state: 'ok', files: backup.files.length });
    } catch (err) {
      result = 'restore_failed';                                         // el respaldo se conserva para reintentar
      logError('[static-replace] RESTORE_FAILED failed:', err?.message ?? err);
      Object.assign(job, { state: 'failed', code: 'RESTORE_FAILED', error: 'No se pudo restaurar el diseño anterior.' });
    } finally {
      log(`[static-replace] project=${projectId.slice(0, 8)} files_old=${filesOld} files_new=${backup.files.length} ms=${now() - t0} result=${result}`);
    }
  }

  app.post('/api/projects/:projectId/static-replace/restore', (req, res) => startJob(req, res, 'RESTORE_FAILED', 'No se pudo restaurar el diseño anterior.',
    async (r, projectId, res2) => {
      const backup = await r.getZone('backup', projectId);
      if (!backup) { fail(res2, 404, 'NO_BACKUP', 'No hay un diseño anterior para restaurar.'); return null; }
      return { backup, total: backup.files.length };
    },
    restoreJob));
}

/** Corre fn sobre items, POOL a la vez. Si uno falla ya no se empiezan más, se espera a los que iban en camino y luego lanza el primer error
 *  (así nadie escribe después de que quien llama empieza a recuperar). */
const POOL = 8;
export async function eachLimit(items, fn, pool = POOL) {
  let next = 0;
  let failed = null;
  const worker = async () => {
    while (!failed && next < items.length) {
      const item = items[next++];
      try { await fn(item); } catch (err) { failed ??= err; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(pool, items.length) }, worker));
  if (failed) throw failed;
}

/** El acceso real: el de la base del sitio más listar con content_type y las zonas (incoming/backup) del almacén. */
export function supabaseReplaceRepo(db) {
  if (!db) return null;
  const ok = ({ error }) => { if (error) throw new Error(error.message); };
  const bucket = () => db.storage.from(SITE_BUCKET);
  const key = (zone, projectId, path) => `${zone}/${projectId}/${path}`;
  const manifestKey = (zone, projectId) => `${zone}/${projectId}.json`;
  return {
    ...supabaseStaticDbRepo(db),
    async listSiteFilesFull(projectId) {
      const r = await selectAll(() => db.from('forge_site_files').select('path, size_bytes, content_type, stored_in').eq('project_id', projectId));
      ok(r);
      return r.data ?? [];
    },
    async getZone(zone, projectId) {
      const { data, error } = await bucket().download(manifestKey(zone, projectId));
      if (error || !data) return null;
      try { return JSON.parse(await data.text()); } catch { return null; }
    },
    async putZoneManifest(zone, projectId, manifest) {
      ok(await bucket().upload(manifestKey(zone, projectId), Buffer.from(JSON.stringify(manifest), 'utf8'), { contentType: 'application/json', upsert: true }));
    },
    async putZoneFile(zone, projectId, path, buffer, contentType) {
      ok(await bucket().upload(key(zone, projectId, path), buffer, { contentType, upsert: true, cacheControl: '3600' }));
    },
    async readZoneFile(zone, projectId, path) {
      const { data, error } = await bucket().download(key(zone, projectId, path));
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    },
    async removeZoneFile(zone, projectId, path) { ok(await bucket().remove([key(zone, projectId, path)])); },
    async clearZone(zone, projectId) {
      const m = await this.getZone(zone, projectId);
      const keys = [...(m?.files ?? []).map((f) => key(zone, projectId, f.path)), manifestKey(zone, projectId)];
      for (let i = 0; i < keys.length; i += 100) ok(await bucket().remove(keys.slice(i, i + 100)));
    },
  };
}
