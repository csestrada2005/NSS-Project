// Descargar el sitio actual completo de un sitio importado, con la lista de lo conectado — WN7 (2026-11-30).
//
// Para rediseñar en Claude hay que partir del sitio de HOY (con lo cambiado por chat), no del ZIP original. El ZIP sale limpio según el
// contrato de diseño: sin wyrd/, sin vendor/supabase.js y sin las etiquetas data-wyrd-db de los .html («Reemplazar diseño» rechaza lo de
// Wyrd y al aplicar vuelve a enchufar la base). Lleva NOTAS.md tal cual y CONEXIONES.md, que escribe el servidor con el estado real.
// Sin llaves, sin correos y sin filas de las tablas.
import JSZip from 'jszip';
import { STATIC_LIMITS, isReservedPath } from '../src/utils/staticSite.js';
import { scanConnections } from './staticReplace.js';
import { NOTES_FILE } from './staticNotes.js';
import { loggerFor } from './errorLog.js';
import { mayEditProject } from './projectAccess.js';
const logError = loggerFor('sitio');

export const EXPORT_MAX_BYTES = STATIC_LIMITS.totalBytes;   // descargar = lo mismo que se puede importar
export const CONNECTIONS_FILE = 'CONEXIONES.md';
const fail = (res, status, code, error) => res.status(status).json({ error, code });
const isHtml = (p) => /\.html?$/i.test(p);

/** Quita las etiquetas que Wyrd insertó con injectDbTags (cada una con su salto de línea). El resto del .html no se toca. */
export const stripDbTags = (html) => String(html).replace(/[ \t]*<script\b[^>]*\sdata-wyrd-db\b[^>]*>\s*<\/script>[ \t]*\r?\n?/gi, '');

const ACCESS = {
  catalog: 'catálogo (cualquiera la lee; solo el dueño escribe)',
  inbox: 'buzón (cualquiera escribe; solo el dueño lee)',
  private: 'privada (solo el dueño)',
  user: 'por usuario (cada cuenta ve lo suyo)',
  members: 'de miembros (solo cuentas aprobadas)',
};
const KIND = { text: 'texto', data: 'datos' };
const where = (files) => (files?.length ? files.map((f) => `\`${f}\``).join(', ') : 'ningún archivo');

/**
 * El texto de CONEXIONES.md. texts: Map(path → texto) del sitio. db: { schema, accountsOn } | null (sin base) | undefined (no se pudo leer).
 * ai: [{ name, kind, enabled }] | undefined. services: { googleOn, sheets, folder, dest } | undefined. date: 'AAAA-MM-DD'.
 */
export function connectionsMd({ texts, db, ai, services, date }) {
  const uses = new Map();   // key de scanConnections → [archivos]
  const labels = new Map();
  for (const [path, text] of texts) {
    for (const [key, c] of scanConnections(new Map([[path, text]]))) { uses.set(key, [...(uses.get(key) ?? []), path]); labels.set(key, c.label); }
  }
  const L = [
    '# Conexiones de este sitio',
    '',
    `Escrito por Wyrd el ${date}. Si rediseñas el sitio, conserva estas llamadas tal cual (mismos nombres de tablas, funciones y rutas):`,
    'el sitio nuevo debe seguir usando `wyrdDb`, `wyrdAuth`, `wyrdAi` y las rutas `/api/public/…` donde hoy se usan.',
    'Al subirlo con «Reemplazar diseño», Wyrd vuelve a enchufar la base; no agregues `wyrd/` ni `vendor/supabase.js`.',
    '',
    '## Base de datos',
  ];
  const tables = db?.schema ?? [];
  if (db === undefined) L.push('No se pudo leer la base al descargar. Revisa las tablas en Ajustes → Base de datos.');
  else if (db === null) L.push('Este sitio no tiene base de datos.');
  else if (tables.length === 0) L.push('La base existe pero no tiene tablas.');
  for (const t of tables) {
    L.push('', `### \`${t.name}\``, `- Modo: ${ACCESS[t.access] ?? t.access}`);
    L.push(`- Columnas: ${t.columns.map((c) => `${c.name} (${c.type}${c.required ? ', obligatoria' : ''})`).join(', ') || 'ninguna'}`);
    L.push(`- Se usa en: ${where(uses.get(`table:${t.name}`))}`);
  }
  const known = new Set(tables.map((t) => t.name));
  const orphan = [...uses.keys()].filter((k) => k.startsWith('table:') && !known.has(k.slice(6)));
  if (orphan.length && db !== undefined) {
    L.push('', 'Tablas que el código nombra pero no existen en la base:');
    for (const k of orphan) L.push(`- \`${k.slice(6)}\` — en ${where(uses.get(k))}`);
  }
  if (uses.has('db')) L.push('', `\`wyrdDb\` aparece en: ${where(uses.get('db'))}`);

  L.push('', '## Funciones de IA');
  if (ai === undefined) L.push('No se pudieron leer las funciones de IA al descargar.');
  else if (ai.length === 0) L.push('Este sitio no tiene funciones de IA.');
  for (const f of ai ?? []) L.push(`- \`${f.name}\` — tipo: ${KIND[f.kind] ?? f.kind}${f.enabled === false ? ' (apagada)' : ''} — se usa en: ${where(uses.get(`ai:${f.name}`))}`);

  L.push('', '## Cuentas de usuarios');
  if (db === undefined) L.push('No se pudo leer si las cuentas están encendidas.');
  else L.push(db?.accountsOn ? 'Encendidas.' : 'Apagadas.');
  if (uses.has('auth')) L.push(`\`wyrdAuth\` aparece en: ${where(uses.get('auth'))}`);

  L.push('', '## Cobro con tarjeta');
  L.push(uses.has('pay') ? `\`wyrdPay\` aparece en: ${where(uses.get('pay'))}` : 'El código no usa cobro con tarjeta (`wyrdPay`).');

  L.push('', '## Google');
  if (services === undefined) L.push('No se pudo leer el estado de Google al descargar.');
  else {
    L.push(`- Cuenta de Google conectada: ${services.googleOn ? 'sí' : 'no'}`);
    L.push(`- Hoja de formularios: ${services.sheets?.forms ? 'sí' : 'no'} · Hoja de citas: ${services.sheets?.bookings ? 'sí' : 'no'} · Carpeta de Drive: ${services.folder ? 'sí' : 'no'}`);
    L.push(`- Destino del formulario configurado: ${services.dest ? 'sí' : 'no'}`);
  }
  for (const k of ['form', 'booking', 'availability', 'upload', 'google']) {
    if (uses.has(k)) L.push(`- ${labels.get(k)}: ${where(uses.get(k))}`);
  }
  return `${L.join('\n')}\n`;
}

export function registerStaticExport(app, { repo, requireOwner, state = async () => ({}), now = () => new Date() }) {
  // Dueño, almacén, proyecto importado y tope de 25 MB. Devuelve { files, texts, md } o null (ya respondió).
  async function prepare(req, res) {
    const { projectId } = req.params;
    if (!(await requireOwner(req, res, projectId))) return null;
    const r = repo();
    if (!r) { fail(res, 503, 'NO_STORAGE', 'El almacén no está configurado.'); return null; }
    const project = await r.getProject(projectId);
    if (!mayEditProject(req, project)) { fail(res, 404, 'NOT_FOUND', 'Proyecto no encontrado.'); return null; }
    if (project.kind !== 'static') { fail(res, 409, 'NOT_STATIC', 'Solo se puede descargar un sitio importado.'); return null; }
    const files = (await r.listSiteFilesFull(projectId)).filter((f) => !isReservedPath(f.path) && f.path !== CONNECTIONS_FILE).sort((a, b) => a.path.localeCompare(b.path));
    const total = files.reduce((n, f) => n + (f.size_bytes ?? 0), 0);
    if (total > EXPORT_MAX_BYTES) { fail(res, 413, 'TOO_BIG', `El sitio pesa ${(total / 1048576).toFixed(1)} MB; la descarga admite hasta ${EXPORT_MAX_BYTES / 1048576} MB.`); return null; }
    const paths = files.filter((f) => f.stored_in === 'files').map((f) => f.path);
    const texts = new Map();
    for (let i = 0; i < paths.length; i += 100) for (const [p, t] of await r.readTexts(projectId, paths.slice(i, i + 100))) texts.set(p, isHtml(p) ? stripDbTags(t) : t);
    const md = connectionsMd({ texts, ...(await state(projectId)), date: now().toISOString().slice(0, 10) });
    return { r, files, texts, md };
  }

  // Para el panel «Código»: la lista de archivos (sin los de Wyrd) y CONEXIONES.md. Nada se descarga del almacén.
  app.get('/api/projects/:projectId/static-export/files', async (req, res) => {
    try {
      const p = await prepare(req, res);
      if (!p) return;
      res.json({ files: [...p.files.map(({ path, size_bytes }) => ({ path, size_bytes })), { path: CONNECTIONS_FILE, size_bytes: Buffer.byteLength(p.md) }], connections: p.md, hasNotes: p.files.some((f) => f.path === NOTES_FILE) });
    } catch (err) {
      logError('[static-export] lista:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'EXPORT_FAILED', 'No se pudo leer el sitio.');
    }
  });

  app.get('/api/projects/:projectId/static-export', async (req, res) => {
    const t0 = Date.now();
    try {
      const p = await prepare(req, res);
      if (!p) return;
      const zip = new JSZip();
      for (const f of p.files) {
        if (f.stored_in === 'files') { if (p.texts.has(f.path)) zip.file(f.path, p.texts.get(f.path)); continue; }
        const buf = await p.r.readBinary(req.params.projectId, f.path);
        if (!buf) throw new Error(`no se pudo leer ${f.path}`);   // un ZIP sin una foto parecería completo: mejor fallar
        zip.file(f.path, buf, { compression: 'STORE' });
      }
      zip.file(CONNECTIONS_FILE, p.md);
      // shortcut: los archivos se leen a memoria antes de enviar (tope = STATIC_LIMITS.totalBytes, 80 MB); solo la salida va por partes. Si el tope sube, leer por flujo.
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="sitio.zip"');
      res.setHeader('Cache-Control', 'no-store');
      zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE' })
        .on('error', (err) => { logError('[static-export] zip:', err?.message ?? err); res.destroy(err); })
        .pipe(res)
        .on('finish', () => console.log(`[static-export] project=${req.params.projectId.slice(0, 8)} files=${p.files.length + 1} ms=${Date.now() - t0}`));
    } catch (err) {
      logError('[static-export] descarga:', err?.message ?? err);
      if (!res.headersSent) fail(res, 502, 'EXPORT_FAILED', 'No se pudo armar la descarga del sitio.');
    }
  });
}
