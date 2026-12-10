// B9b «Arreglar lo auditado» (2026-11-29). Lo que Google marcó (forge_lighthouse.issues) se reparte así:
//  - fotos pesadas / mal tamaño → las comprime Wyrd aquí, sin IA: mismo nombre y formato (el código del sitio no cambia).
//    Las versiones del editor solo guardan texto, así que el original de cada foto se guarda UNA vez en photo-originals/<proyecto>/…
//    y «Volver a las fotos originales» lo devuelve.
//  - lo del servidor (Vercel) → solo aviso.
//  - el resto → instrucciones para el retoque del chat (perfFixText). Regla de Samuel: nunca quitar funciones, solo cargarlas mejor.
import sharp from 'sharp';
import { MAX_SIDE } from './assets.js';
import { PERF_WARN_ONLY, isPhotoAudit, mergeIssues, perfIgnoreEntry, sitePath, splitPerfIgnored, withPerfIgnored } from '../src/utils/perfAudit.js';
import { loggerFor } from './errorLog.js';
import { mayEditProject } from './projectAccess.js';
const logError = loggerFor('sitio');

const ZONE = 'photo-originals';
const MIN_SAVING = 0.1;   // menos de 10 % más ligera: no vale la pena tocarla
const ENCODE = {
  'image/jpeg': (s) => s.jpeg({ quality: 80, mozjpeg: true }),
  'image/png': (s) => s.png({ compressionLevel: 9, adaptiveFiltering: true }),   // sin paleta: no cambia colores
  'image/webp': (s) => s.webp({ quality: 80 }),
};
const fail = (res, status, code, error) => res.status(status).json({ error, code });

/**
 * Lo marcado de celular y computadora juntos, y la dirección que se midió. DB principal de Wyrd.
 * B9b-2: solo de los tipos cuya ÚLTIMA medición salió bien; la lista de un intento que falló es vieja y no va al chat ni a las fotos.
 */
export async function readAuditIssues(db, projectId) {
  const [{ data, error }, ignored] = await Promise.all([db.from('forge_lighthouse').select('strategy, status, url, issues').eq('project_id', projectId), readPerfIgnored(db, projectId)]);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const fresh = rows.filter((r) => r.status === 'done');
  return { url: rows.find((r) => r.url)?.url ?? null, issues: mergeIssues(...fresh.map((r) => (Array.isArray(r.issues) ? r.issues : []))), ignored };
}

/** PI1: forge_projects.perf_ignored (DB principal). Sin columna (migración sin aplicar) o sin lectura: ninguno. */
export async function readPerfIgnored(db, projectId) {
  const r = await db.from('forge_projects').select('perf_ignored').eq('id', projectId).maybeSingle();
  return !r.error && Array.isArray(r.data?.perf_ignored) ? r.data.perf_ignored : [];
}

/** PI1: suma las entradas (reemplaza el mismo punto). Lanza si no se pudo guardar. */
export async function savePerfIgnored(db, projectId, entries) {
  if (!entries.length) return;
  const { error } = await db.from('forge_projects').update({ perf_ignored: withPerfIgnored(await readPerfIgnored(db, projectId), entries) }).eq('id', projectId);
  if (error) throw new Error(error.message);
}

/** Foto más ligera (≤ 2560 px por lado, como Archivos) en su mismo formato; null si no baja al menos 10 % o no es JPG/PNG/WebP. */
export async function shrinkPhoto(buf, type) {
  const enc = ENCODE[type];
  if (!enc) return null;
  const out = await enc(sharp(buf, { failOn: 'error' }).rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })).toBuffer();
  return out.length <= buf.length * (1 - MIN_SAVING) ? out : null;
}

/** Instrucciones del retoque; '' si no queda nada para la IA. */
export function perfFixText(issues, base) {
  const todo = issues.filter((i) => !PERF_WARN_ONLY.includes(i.id) && !isPhotoAudit(i.id));
  if (!todo.length) return '';
  const lines = todo.map((i) => {
    const where = (i.items ?? []).map((x) => (x.url ? `    - ${(base && sitePath(x.url, base)) ?? `${x.url} (outside the site)`}` : `    - ${x.selector}${x.snippet ? `: ${x.snippet}` : ''}`));
    return `- [${i.cat}] ${i.title}${i.display ? ` (${i.display})` : ''} (id ${i.id})${where.length ? `\n${where.join('\n')}` : ''}`;
  });
  return `AUDIT FIX. The user pressed «Arreglar lo auditado». Google Lighthouse measured the PUBLISHED site and flagged this list (photo weight is handled by Wyrd separately; never touch image files):
${lines.join('\n')}

Rules:
- NEVER remove, disable or simplify a feature of the site (3D scenes, animations, videos, sliders, forms, maps, or any script the site uses). Only make it load better: defer or async scripts not needed for the first screen, start heavy parts (3D, videos, iframes, images below the first screen) when they come near the screen (loading="lazy", IntersectionObserver), add width and height to images, preconnect to origins the site already uses, font-display: swap.
- The first screen must look the same. Nothing visible changes except what an item asks (for example a missing label or low contrast).
- Accessibility: add the missing names (aria-label, alt, <label>); fix contrast with the closest color of the site's own palette.
- Items outside the site (another domain) cannot be edited: only change how the site loads them.
- If an item cannot be fixed without removing a feature or making the first screen worse (for example CSS the first screen needs), or it is outside the site, skip it: call audit_skip { id, reason } for it (Wyrd stops listing it) and say so. Fix what you can first; never skip an item only because it is long.
- In the summary (user's language) say in two or three sentences what you changed and what you skipped and why, and remind the user to publish and measure again to see the new score.`;
}

/** B9d: receta fija para el 3D (solo «empezar después» y «pausar cuando no se ve»). Samuel: nunca bajar detalle ni aligerar el modelo. */
export const SCENE3D_FIX_TEXT = `3D FIX. The user pressed «Aligerar el 3D». Apply ONLY these two techniques to the site's 3D (WebGL) scene, adapted to how this site's code works:
1. Start after the page shows: the 3D library and model must not compete with the first paint. Whatever the visitor sees first (loading screen, age gate, text, a still image) must appear as early as now or earlier. Start loading the 3D just after that first paint (for example: no modulepreload/preload of the 3D files in <head>, and load the 3D module after the page's load event or in requestIdleCallback). If the site already has a still image or fallback for the 3D, keep showing it until the 3D is ready.
2. Pause while it cannot be seen: skip the 3D render and its per-frame 3D work whenever the canvas cannot be seen: covered by an opaque full-screen layer (age gate, loading screen, full-screen menu or modal), scrolled out of view (IntersectionObserver), or document.hidden. Keep the animation loop itself, timers and every other animation running (loading bars, gates, counters, UI). As soon as it can be seen again, draw a frame right away so it looks exactly as before, without a visible jump.
Never:
- remove, hide or replace the 3D or any part of it, or show a different design;
- lower its quality: no lower resolution or pixel ratio, no less antialiasing, shadows, lights, materials, transparency or effects, no simpler or smaller model;
- change the camera, colors, motion, timing the visitor sees after the 3D is visible, or any other feature (loading bar, gate logic, cart, prices, forms).
If the site has no WebGL scene, or you cannot find where it renders, change nothing and say so.
In the summary (user's language) say in two or three sentences what you changed, and remind the user to publish and measure again.`;

/**
 * @param {{ repo: () => any, db: any, requireOwner: Function, busy: Set<string> }} deps
 *   repo = supabaseReplaceRepo (sitio + zonas del almacén); db = DB principal de Wyrd; busy = el candado del editor.
 */
export function registerStaticPerf(app, { repo, db, requireOwner, busy, log = console.log }) {
  async function owned(req, res) {
    const { projectId } = req.params;
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const p = await r.getProject(projectId);
    if (!mayEditProject(req, p)) { fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.'); return null; }
    if (p.kind !== 'static') { fail(res, 409, 'NOT_STATIC', 'Este proyecto no es un sitio importado.'); return null; }
    return r;
  }
  /** Reemplaza una foto del sitio; si la nueva no se pudo poner, vuelve a poner la que había. */
  async function replace(r, projectId, path, next, prev, type) {
    await r.removeBinary(projectId, [path]);
    try { await r.putBinary(projectId, path, next, type); } catch (err) {
      await r.putBinary(projectId, path, prev, type).catch((e) => logError('[photos] RESTORE FAILED:', path, e?.message ?? e));
      throw err;
    }
    await r.setSizes(projectId, [{ path, size: next.length }]);
  }
  const locked = (fn) => async (req, res) => {
    const { projectId } = req.params;
    try {
      const r = await owned(req, res);
      if (!r) return;
      if (busy.has(projectId)) return fail(res, 409, 'BUSY', 'Hay un cambio en curso en este sitio. Espera a que termine.');
      busy.add(projectId);
      try { await fn(r, projectId, res); } finally { busy.delete(projectId); }
    } catch (err) {
      logError('[photos] error:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'PHOTOS_FAILED', 'No se pudieron cambiar las fotos. Lo que ya quedó, quedó bien.');
    }
  };

  app.get('/api/projects/:projectId/photos', async (req, res) => {
    try {
      const r = await owned(req, res);
      if (!r) return;
      res.json({ originals: (await r.getZone(ZONE, req.params.projectId))?.files?.length ?? 0 });
    } catch (err) {
      logError('[photos] status error:', err?.message ?? err);
      fail(res, 502, 'PHOTOS_FAILED', 'No se pudo leer el estado de las fotos.');
    }
  });

  // Solo las fotos que Google nombró en un aviso de fotos y que son archivos del sitio.
  app.post('/api/projects/:projectId/photos/compress', locked(async (r, projectId, res) => {
    const { url, issues, ignored } = await readAuditIssues(db, projectId);
    const photoIssues = splitPerfIgnored(issues, ignored).active.filter((i) => isPhotoAudit(i.id));
    const named = [...new Set(photoIssues.flatMap((i) => i.items).map((x) => x.url).filter(Boolean))];
    const paths = [...new Set(named.map((u) => (url ? sitePath(u, url) : null)).filter(Boolean))];
    const outside = named.filter((u) => !url || !sitePath(u, url)).length;
    const site = new Map((await r.listSiteFilesFull(projectId)).map((f) => [f.path, f]));
    const manifest = (await r.getZone(ZONE, projectId)) ?? { files: [] };
    let before = 0, after = 0, compressed = 0;
    for (const path of paths) {
      const f = site.get(path);
      if (!f || f.stored_in !== 'bucket' || !ENCODE[f.content_type]) continue;
      const buf = await r.readBinary(projectId, path);
      if (!buf) continue;
      const small = await shrinkPhoto(buf, f.content_type).catch((e) => { logError('[photos] no se pudo comprimir', path, e?.message ?? e); return null; });
      if (!small) continue;
      // El original se guarda (y su lista) ANTES de tocar la foto del sitio; si ya estaba, se queda el primero.
      if (!manifest.files.some((x) => x.path === path)) {
        await r.putZoneFile(ZONE, projectId, path, buf, f.content_type);
        manifest.files.push({ path, size_bytes: buf.length, content_type: f.content_type });
        await r.putZoneManifest(ZONE, projectId, { ...manifest, created_at: manifest.created_at ?? new Date().toISOString() });
      }
      await replace(r, projectId, path, small, buf, f.content_type);
      before += buf.length; after += small.length; compressed += 1;
    }
    // PI2: ninguna foto bajó → Wyrd lo deja como ignorado (sale del botón); vuelve si Google nombra otra foto. Un fallo aquí no tumba la respuesta.
    let skipped = 0;
    if (named.length && !compressed) {
      const why = paths.length ? 'Ya no se pueden aligerar más sin perder calidad.' : 'Vienen de otra página y Wyrd no las puede tocar.';
      const entries = photoIssues.map((i) => perfIgnoreEntry(i, why, new Date(), 'wyrd')).filter(Boolean);
      await savePerfIgnored(db, projectId, entries).then(() => { skipped = entries.length; }).catch((e) => logError('[photos] ignorados no guardados:', e?.message ?? e));
    }
    log(`[photos] compress project=${projectId.slice(0, 8)} named=${named.length} compressed=${compressed} bytes=${before}->${after} outside=${outside} ignored=${skipped}`);
    res.json({ named: named.length, compressed, before, after, outside, originals: manifest.files.length, ignored: skipped });
  }));

  app.post('/api/projects/:projectId/photos/restore', locked(async (r, projectId, res) => {
    const manifest = await r.getZone(ZONE, projectId);
    if (!manifest?.files?.length) return fail(res, 404, 'NO_ORIGINALS', 'No hay fotos originales guardadas.');
    const site = new Map((await r.listSiteFilesFull(projectId)).map((f) => [f.path, f]));
    let restored = 0;
    for (const f of manifest.files) {
      if (!site.has(f.path)) continue;   // la foto ya no está en el sitio (se borró o se reemplazó el diseño)
      const orig = await r.readZoneFile(ZONE, projectId, f.path);
      const cur = await r.readBinary(projectId, f.path);
      if (!orig || !cur) continue;
      await replace(r, projectId, f.path, orig, cur, f.content_type);
      restored += 1;
    }
    await r.clearZone(ZONE, projectId);
    log(`[photos] restore project=${projectId.slice(0, 8)} restored=${restored}`);
    res.json({ restored });
  }));
}
