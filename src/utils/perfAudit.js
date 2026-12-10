// B9b «Arreglar lo auditado»: lo que Lighthouse marcó (rendimiento, accesibilidad y buenas prácticas; el SEO lo cubre B9a),
// quién lo arregla (la IA del editor, Wyrd con las fotos, o nadie porque es del servidor) y el pedido que manda el botón.

export const PERF_FIX_REQUEST = /^(?:Arreglo de lo auditado:|Audit fix:)/;

/** Lo pone el servidor (Vercel), no los archivos del sitio: se avisa y no va a la IA. */
export const PERF_WARN_ONLY = Object.freeze(['server-response-time', 'document-latency-insight', 'uses-text-compression', 'uses-long-cache-ttl', 'cache-insight', 'redirects', 'bf-cache', 'uses-http2']);

/** Peso, formato o tamaño de las fotos: las comprime Wyrd (no la IA). «offscreen-images» (cargar después) sí es de la IA. */
export const isPhotoAudit = (id) => /^(uses-optimized-images|modern-image-formats|uses-responsive-images|image-delivery-insight)$/.test(id);

const CATS = ['performance', 'accessibility', 'best-practices'];
const MODES = ['binary', 'numeric', 'metricSavings'];
const MAX_ITEMS = 10;

function itemsOf(d) {
  // Las «insights» de Lighthouse traen una lista de tablas; las auditorías clásicas, una tabla.
  const rows = d?.type === 'list' ? (d.items ?? []).flatMap((x) => x?.items ?? []) : (d?.items ?? []);
  const out = [];
  for (const it of Array.isArray(rows) ? rows : []) {
    const url = typeof it?.url === 'string' ? it.url : typeof it?.source?.url === 'string' ? it.source.url : null;
    const node = it?.node?.type === 'node' ? it.node : null;
    if (!url && !node) continue;
    out.push({
      ...(url ? { url: url.slice(0, 500) } : {}),
      ...(node ? { selector: String(node.selector ?? '').slice(0, 200), snippet: String(node.snippet ?? '').slice(0, 300) } : {}),
      ...(typeof it.wastedBytes === 'number' ? { wasted: Math.round(it.wastedBytes) } : {}),
    });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** Respuesta de PageSpeed → lo que no pasó (calificación < 0.9), sin las métricas (ya van en las columnas). */
export function psiIssues(data) {
  const lr = data?.lighthouseResult ?? {};
  const audits = lr.audits ?? {};
  const out = [];
  const seen = new Set();
  for (const cat of CATS) {
    for (const ref of lr.categories?.[cat]?.auditRefs ?? []) {
      const a = audits[ref?.id];
      if (!a || seen.has(ref.id) || ref.group === 'metrics' || typeof a.score !== 'number' || a.score >= 0.9 || !MODES.includes(a.scoreDisplayMode)) continue;
      seen.add(ref.id);
      out.push({ id: ref.id, cat, title: String(a.title ?? ref.id).slice(0, 200), display: a.displayValue ? String(a.displayValue).slice(0, 80) : null, items: itemsOf(a.details) });
    }
  }
  return out;
}

/** Celular + computadora en una sola lista: sin repetidos, con las direcciones de los dos. */
export function mergeIssues(...lists) {
  const m = new Map();
  const key = (x) => x.url ?? x.selector;
  for (const it of lists.flat()) {
    if (!it?.id) continue;
    const cur = m.get(it.id);
    if (!cur) { m.set(it.id, { ...it, items: [...(it.items ?? [])] }); continue; }
    for (const x of it.items ?? []) if (cur.items.length < MAX_ITEMS && !cur.items.some((y) => key(y) === key(x))) cur.items.push(x);
  }
  return [...m.values()];
}

/** Dirección que Google midió → ruta del archivo del sitio (null si es de otro dominio). */
export function sitePath(url, base) {
  try {
    const u = new URL(url);
    if (u.origin !== new URL(base).origin) return null;
    return decodeURIComponent(u.pathname.replace(/^\/+/, '')) || 'index.html';
  } catch { return null; }
}

// B9d «Aligerar el 3D»: receta fija (solo 2 técnicas, decisión de Samuel) que aplica el chat; Wyrd no la inyecta a ciegas porque
// cada sitio dibuja su 3D a su manera y el mismo reloj (requestAnimationFrame) mueve otras cosas (p. ej. la barra de carga de Juul).
export const SCENE3D_FIX_REQUEST = /^(?:Aligerar el 3D:|Lighter 3D:)/;
const SCENE3D = /\bWebGLRenderer\b|getContext\(\s*['"](?:webgl2?|experimental-webgl)['"]|new\s+BABYLON\.Engine\b|<a-scene\b/;

/** ¿Algún archivo de texto del sitio dibuja una escena 3D (WebGL)? */
export function has3d(files) {
  for (const text of (files instanceof Map ? files.values() : Object.values(files ?? {}))) if (SCENE3D.test(String(text ?? ''))) return true;
  return false;
}

// PI1 (2026-12-08, Samuel: A): lo que la IA decidió no arreglar (forge_projects.perf_ignored) deja de ir al chat y al botón.
// Un punto ignorado vuelve si Google nombra algo nuevo en él (una dirección o elemento que no estaba cuando se ignoró).
const perfItemKey = (x) => x.url ?? x.selector;

/** Entrada para perf_ignored a partir del punto actual; null si el punto no está en la lista o falta el motivo. */
export function perfIgnoreEntry(issue, reason, at = new Date(), by = 'ai') {
  const why = String(reason ?? '').trim().slice(0, 400);
  if (!issue?.id || !why) return null;
  return { id: issue.id, title: issue.title, items: (issue.items ?? []).map(perfItemKey).filter(Boolean), reason: why, by, at: at.toISOString() };
}

/** Separa lo que sigue pendiente de lo ignorado (este último lleva `ignored`, la entrada guardada). */
export function splitPerfIgnored(issues, ignored) {
  const active = [];
  const hidden = [];
  for (const i of issues ?? []) {
    const e = (Array.isArray(ignored) ? ignored : []).find((x) => x?.id === i.id);
    if (e && (i.items ?? []).every((x) => (e.items ?? []).includes(perfItemKey(x)))) hidden.push({ ...i, ignored: e });
    else active.push(i);
  }
  return { active, hidden };
}

/** Lista nueva: reemplaza la entrada del mismo punto. */
export const withPerfIgnored = (list, entries) => [...(Array.isArray(list) ? list : []).filter((x) => !entries.some((e) => e.id === x?.id)), ...entries];
