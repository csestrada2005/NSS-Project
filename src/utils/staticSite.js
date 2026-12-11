// Reglas del carril estático (importar un zip de sitio ya hecho como proyecto 'static'). PURO: lo usan el navegador (antes de subir)
// y el servidor (que vuelve a validar todo; el navegador no es de fiar). Nada de aquí ejecuta ni importa nada del zip.

export const STATIC_LIMITS = {
  totalBytes: 80 * 1024 * 1024,
  files: 3000,
  fileBytes: 10 * 1024 * 1024,
  textBytes: 300 * 1024,
  htmlBytes: 2 * 1024 * 1024,
  rawEntries: 6000,
  dailyImports: 10,
};

const TEXT_EXT = new Set(['html', 'css', 'js', 'mjs', 'json', 'svg', 'txt', 'md', 'xml', 'webmanifest']);
const BINARY_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'ico', 'woff', 'woff2', 'ttf', 'otf', 'mp4', 'webm', 'mp3', 'glb', 'gltf', 'fbx', 'obj', 'bin', 'pdf']);
const DANGEROUS_EXT = new Set(['command', 'bat', 'sh', 'exe', 'app', 'dmg', 'msi']);
const BARE_TEXT_NAMES = new Set(['LICENSE']);

const MIME = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml',
  txt: 'text/plain', md: 'text/markdown', xml: 'application/xml', webmanifest: 'application/manifest+json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4',
  webm: 'video/webm', mp3: 'audio/mpeg', glb: 'model/gltf-binary', gltf: 'model/gltf+json', fbx: 'application/octet-stream',
  obj: 'text/plain', bin: 'application/octet-stream', pdf: 'application/pdf',
};

const extOf = (path) => {
  const base = path.split('/').pop();
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
};

/** Ruta limpia del zip, o el motivo por el que no se acepta. Quita "." y "//"; rechaza "..", absolutas, "\" y caracteres de control. */
export function normalizePath(raw) {
  if (typeof raw !== 'string' || raw === '') return { error: 'una ruta vacía' };
  if (/[\u0000-\u001f\u007f]/.test(raw)) return { error: 'caracteres de control en la ruta' };
  if (raw.includes('\\')) return { error: 'una barra invertida (\\) en la ruta' };
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return { error: 'una ruta absoluta' };
  const segments = raw.split('/').filter((s) => s !== '' && s !== '.');
  if (segments.length === 0) return { error: 'una ruta vacía' };
  for (const s of segments) {
    let decoded = s;
    try { decoded = decodeURIComponent(s); } catch { /* sin decodificar: se queda tal cual */ }
    if (s === '..' || decoded === '..' || decoded.includes('/') || decoded.includes('\\')) return { error: 'una ruta que sale de la carpeta (..)' };
  }
  const path = segments.join('/');
  if (path.length > 300) return { error: 'una ruta demasiado larga' };
  return { path };
}

/** A5: Wyrd escribe estas rutas él mismo al conectar la base; las del zip no entran. */
export const isReservedPath = (path) => path.toLowerCase() === 'vendor/supabase.js' || path.toLowerCase().startsWith('wyrd/');
const RESERVED_REASON = 'nombre reservado por Wyrd';

/** 'silent' (se ignora), 'warn' (se descarta y se avisa), 'reject' (rechaza el zip) o 'ok' (con 'text' o 'binary'). */
export function classifyPath(path) {
  const segments = path.split('/');
  const base = segments[segments.length - 1];
  if (segments.includes('__MACOSX') || base === '.DS_Store') return { action: 'silent' };
  if (segments.some((s) => s.startsWith('.'))) return { action: 'warn', reason: 'archivo oculto' };
  if (isReservedPath(path)) return { action: 'warn', reason: RESERVED_REASON };
  const ext = extOf(path);
  if (DANGEROUS_EXT.has(ext)) return { action: 'warn', reason: 'programa o script que Wyrd no guarda' };
  if (BARE_TEXT_NAMES.has(base)) return { action: 'ok', type: 'text' };
  if (TEXT_EXT.has(ext)) return { action: 'ok', type: 'text' };
  if (BINARY_EXT.has(ext)) return { action: 'ok', type: 'binary' };
  return { action: 'reject' };
}

/** A5: notas y documentos internos (.md, p. ej. NOTAS.md) no se publican ni van en la copia del cliente; .txt sí (robots.txt, licencias). */
export const isPublishable = (path) => extOf(path) !== 'md';

export const contentTypeFor = (path) => MIME[extOf(path)] ?? (BARE_TEXT_NAMES.has(path.split('/').pop()) ? 'text/plain' : 'application/octet-stream');

/** Dónde se guarda: 'files' (texto editable, tabla forge_files) o 'bucket' (almacén de archivos del sitio, sin transformar). */
export function chooseStore(path, size, { utf8 = true } = {}) {
  const c = classifyPath(path);
  if (c.action !== 'ok' || c.type !== 'text' || !utf8) return 'bucket';
  const limit = extOf(path) === 'html' ? STATIC_LIMITS.htmlBytes : STATIC_LIMITS.textBytes;
  return size <= limit ? 'files' : 'bucket';
}

const mb = (n) => `${Math.round(n / (1024 * 1024))} MB`;

/**
 * Revisa la lista del zip (sin leer su contenido). `entries`: [{ name, dir, size }].
 * Devuelve { ok: true, files: [{ path, zipName, size }], discarded: [{ path, reason }] } o { ok: false, error } (en español, con el archivo y qué hacer).
 */
export function planZip(entries) {
  const c = collectZip(entries);
  if (c.error) return { ok: false, error: c.error };
  const { kept, rejects, discarded } = c;

  if (kept.some((f) => f.path === 'package.json')) {
    return { ok: false, error: 'Este zip es un proyecto con código por compilar, no un sitio listo. Sube el sitio estático.' };
  }
  if (rejects.length > 0) return { ok: false, error: `«${rejects[0].path}» es de un tipo que Wyrd no acepta en un sitio. Quítalo del zip y vuelve a subirlo.` };
  if (!kept.some((f) => f.path === 'index.html')) {
    return { ok: false, error: 'El zip no trae index.html en la raíz. Wyrd necesita un sitio listo, con index.html a la entrada.' };
  }
  return checkSizes(kept, discarded);
}

/**
 * CLIP2 (2026-12-06): un zip adjuntado en el chat agrega archivos a un sitio que YA existe, con su misma ruta.
 * Mismas reglas de ruta y tipo que importar; lo que no sirve se salta (con motivo) en vez de rechazar el zip.
 * Un zip con index.html en la raíz es un sitio completo: eso es «Reemplazar diseño».
 */
export function planAddZip(entries) {
  const c = collectZip(entries);
  if (c.error) return { ok: false, error: c.error };
  if (c.kept.some((f) => f.path === 'index.html')) return { ok: false, error: 'Este zip trae un sitio completo: usa «Reemplazar diseño».' };
  const discarded = [...c.discarded, ...c.rejects.map((f) => ({ path: f.path, reason: 'tipo que Wyrd no usa en un sitio' }))];
  const kept = c.kept.filter((f) => {
    if (!/\.html?$/i.test(f.path) && f.path !== 'package.json') return true;
    discarded.push({ path: f.path, reason: /\.html?$/i.test(f.path) ? 'las páginas se cambian con «Reemplazar diseño»' : 'código por compilar' });
    return false;
  });
  if (kept.length === 0) return { ok: false, error: 'El zip no trae archivos que Wyrd pueda usar en el sitio.' };
  return checkSizes(kept, discarded);
}

function checkSizes(kept, discarded) {
  const seen = new Set();
  for (const f of kept) {
    if (seen.has(f.path)) return { ok: false, error: `«${f.path}» aparece dos veces en el zip.` };
    seen.add(f.path);
  }
  if (kept.length > STATIC_LIMITS.files) return { ok: false, error: `El sitio trae ${kept.length} archivos y el máximo es ${STATIC_LIMITS.files}.` };
  const big = kept.find((f) => f.size > STATIC_LIMITS.fileBytes);
  if (big) return { ok: false, error: `«${big.path}» pesa más de ${mb(STATIC_LIMITS.fileBytes)}. Comprímelo o quítalo.` };
  const total = kept.reduce((s, f) => s + f.size, 0);
  if (total > STATIC_LIMITS.totalBytes) return { ok: false, error: `El sitio pesa ${mb(total)} y el máximo es ${mb(STATIC_LIMITS.totalBytes)}.` };
  return { ok: true, files: kept, discarded, totalBytes: total };
}

/** Lista del zip → { kept, rejects, discarded } con rutas limpias, sin la carpeta raíz única ni lo reservado; o { error }. */
function collectZip(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return { error: 'El zip está vacío.' };
  if (entries.length > STATIC_LIMITS.rawEntries) return { error: `El zip trae demasiadas entradas (más de ${STATIC_LIMITS.rawEntries}). Sube sólo el sitio terminado.` };

  const kept = [];
  const rejects = [];   // tipos no aceptados: se reportan DESPUÉS de package.json (un proyecto Lovable trae .tsx y debe oír «código por compilar»)
  const discarded = [];
  for (const e of entries) {
    const n = normalizePath(e.name);
    if (n.error) return { error: `El zip trae ${n.error}: «${String(e.name).slice(0, 80)}». Quítalo y vuelve a comprimir el sitio.` };
    if (e.dir) continue;
    const c = classifyPath(n.path);
    if (c.action === 'silent') continue;
    if (c.action === 'warn') { discarded.push({ path: n.path, reason: c.reason }); continue; }
    if (c.action === 'reject') { rejects.push({ path: n.path }); continue; }
    if (!e.size) { discarded.push({ path: n.path, reason: 'archivo vacío' }); continue; }
    kept.push({ path: n.path, zipName: e.name, size: e.size });
  }

  // Una sola carpeta raíz ("tienda-juul/") se quita: index.html debe quedar en la raíz. A5: junto a ella se toleran archivos sueltos
  // de tipo .md, .txt o LICENSE (el README que deja quien comprime): se conservan en la raíz del sitio.
  const all = [...kept, ...rejects];
  const nested = all.filter((f) => f.path.includes('/'));
  const looseOk = (p) => /\.(md|txt)$/i.test(p) || p === 'LICENSE';
  if (nested.length > 0 && all.every((f) => f.path.includes('/') || looseOk(f.path)) && new Set(nested.map((f) => f.path.split('/')[0])).size === 1) {
    const root = nested[0].path.split('/')[0];
    const cut = (p) => p.slice(p.indexOf('/') + 1);
    for (const f of nested) f.path = cut(f.path);
    for (const d of discarded) if (d.path.startsWith(`${root}/`)) d.path = cut(d.path);
  }

  // Con la carpeta raíz ya quitada: lo reservado por Wyrd se descarta con aviso (Wyrd escribe esos archivos al conectar la base).
  for (let i = kept.length - 1; i >= 0; i--) {
    if (isReservedPath(kept[i].path)) { discarded.push({ path: kept[i].path, reason: RESERVED_REASON }); kept.splice(i, 1); }
  }
  return { kept, rejects, discarded };
}
