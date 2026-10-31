/**
 * Kits: qué se ofrece, qué contrato recibe la IA y qué se copia al proyecto
 * (2026-10-14, Fase 1; diseño revisado con los 8 + 6 puntos de Samuel).
 *
 *  - OFRECER: las piezas de la dirección de arte del brief (+ WhatsApp si el
 *    pedido lo menciona). La IA recibe sus CONTRATOS, no los archivos.
 *  - CONTRATO según lo instalado: instalada → contrato de SU versión;
 *    personalizada → el archivo real; no instalada → contrato actual.
 *  - COPIAR sólo lo que el código importa (mismo lector de imports que el
 *    guardia de borrados), con sus dependencias en cadena, en cada entrada a
 *    verificación (preview = publicado: los archivos existen de verdad).
 *  - MANIFIESTO src/kits/manifest.json: instalada si la huella coincide con una
 *    versión del catálogo; personalizada si estaba instalada y la huella cambió;
 *    conflicto si no estaba en el manifiesto y en esa ruta hay otra cosa. Si se
 *    pierde, se reconstruye con esa misma regla. Wyrd nunca pisa lo
 *    personalizado ni lo que está en conflicto.
 */
import { extractSpecifiers } from './importGraph.js';
import { candidatePathsFor } from './resolveModulePath.js';
import { ESCENA_ALWAYS, ESCENA_WITH_SCREENSHOTS } from '../services/kits/escena.js';
import { REJILLA_ALWAYS } from '../services/kits/rejilla.js';
import { FUNCION_BY_FUNCTION } from '../services/kits/funcion.js';
import { clientPhotosWithRole, parseClientPhotos } from './clientPhotos.js';
import { parseProductFacts } from './productFacts.js';

/** Huella estable del contenido (fin de línea normalizado). */
export function kitHash(content) {
  const s = String(content ?? '').replace(/\r\n/g, '\n');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length.toString(36)}-${(h >>> 0).toString(36)}`;
}

/** Versión del catálogo cuya huella coincide con `content`, o null. */
function matchingVersion(piece, content) {
  const hash = kitHash(content);
  for (const v of [piece, ...(piece.history ?? [])]) {
    if (kitHash(v.content) === hash) return v;
  }
  return null;
}

function emptyManifest() {
  return { version: 1, pieces: {} };
}

/** Lee el manifiesto; null si falta o está roto. */
export function readKitManifest(files, manifestPath) {
  const raw = files.get(manifestPath);
  if (typeof raw !== 'string') return null;
  try {
    const m = JSON.parse(raw);
    return m && typeof m === 'object' && m.pieces && typeof m.pieces === 'object' ? m : null;
  } catch {
    return null;
  }
}

/** Reconstruye el manifiesto desde los archivos que hay. */
export function rebuildKitManifest(files, catalog) {
  const m = emptyManifest();
  for (const piece of catalog) {
    const content = files.get(piece.path);
    if (typeof content !== 'string') continue;
    const v = matchingVersion(piece, content);
    m.pieces[piece.id] = v
      ? { status: 'installed', version: v.version, hash: kitHash(content) }
      : { status: 'conflict', hash: kitHash(content) };
  }
  return m;
}

/** Dirección de arte escrita en DESIGN.md por el brief. */
export function designDirectionOf(files) {
  const m = /\*\*Design direction:\*\*\s*([a-z-]+)/i.exec(files.get('DESIGN.md') ?? '');
  return m ? m[1].toLowerCase() : null;
}

/**
 * Piezas que se ofrecen en este pedido.
 * @param {{ direction: string | null, request: string, catalog: object[], byDirection: Record<string, string[]> }} p
 */
import { hasComposition, declaredSignaturePiece, functionKindOf } from './briefComposition.js';

export function offeredKitPieces({ direction, request, catalog, byDirection, designMd }) {
  const ids = new Set(byDirection[direction ?? ''] ?? []);
  if (/whats\s?app/i.test(request ?? '')) ids.add('whatsapp/WhatsAppButton');
  // Kit "escena" (2026-10-15): con dirección fijada, siempre BrandPhoto/Notice/
  // GlowBehind; el marco de dispositivo SÓLO si el cliente subió capturas.
  if (/\*\*Art direction:\*\*/.test(designMd ?? '')) {
    // GlowBehind (la mancha de luz) es lenguaje de la cinematográfica: no se ofrece a las demás (R3, 2026-10-28).
    ESCENA_ALWAYS.filter((id) => id !== 'escena/GlowBehind' || direction === 'dark-cinematic').forEach((id) => ids.add(id));
    // Galería (sólo fotos) y rejilla de tarjetas (2026-10-18): Wyrd decide la forma.
    REJILLA_ALWAYS.forEach((id) => ids.add(id));
    if (clientPhotosWithRole(designMd, 'screenshot').length > 0) ESCENA_WITH_SCREENSHOTS.forEach((id) => ids.add(id));
    // Película de escenas: si el pedido la describe, o en la cinematográfica cuando hay material propio para 3 momentos (R8a, 2026-10-28:
    // VSMX salió como película de 3 escenas con la misma foto de fondo, porque no había material para tres).
    if (/escenas?|pel[ií]cula|scroll|film|scenes?/i.test(request ?? '') || (direction === 'dark-cinematic' && parseClientPhotos(designMd).length >= 3)) ids.add('escena/ScrollScenes');
    // Ilustración de producto: sólo producto digital con funciones nombradas por el cliente.
    const facts = parseProductFacts(designMd);
    if (facts.digital && facts.features.length > 0) ids.add('escena/ProductIllustration');
  }
  // 6D-3: con composición en DESIGN.md, las firmas del catálogo (grano, cursor, intro, titular gigante, etiqueta mono) solo se ofrecen si la firma la declara.
  if (hasComposition(designMd)) {
    const declared = declaredSignaturePiece(designMd);
    for (const id of [...ids]) if (id.startsWith('firma/') && id !== declared) ids.delete(id);
    // E-D: la pieza de movimiento que el código eligió para la firma (no sale de la lista de la dirección).
    if (declared) ids.add(declared);
    // E-A: las piezas de función de lo que hace el negocio (el botón fijo entra en las 4 funciones).
    for (const id of FUNCION_BY_FUNCTION[functionKindOf(designMd) ?? ''] ?? []) ids.add(id);
  }
  return catalog.filter((p) => ids.has(p.id));
}

/**
 * Nota para el planificador y el constructor: contratos de las piezas ofrecidas,
 * según lo que el proyecto tiene instalado. '' si no se ofrece nada.
 */
export function buildKitContractsNote(offered, files, manifestPath, catalog) {
  if (offered.length === 0) return '';
  const manifest = readKitManifest(files, manifestPath) ?? rebuildKitManifest(files, catalog);
  const blocks = offered.map((piece) => {
    const entry = manifest.pieces[piece.id];
    const content = files.get(piece.path);
    if (entry?.status === 'customized' && typeof content === 'string') {
      return `- ${piece.importPath} (CUSTOMIZED in this project — its real code, use it as is):\n${content}`;
    }
    if (entry?.status === 'conflict') return null; // en esa ruta hay otra cosa: no se ofrece
    const v = entry?.status === 'installed'
      ? [piece, ...(piece.history ?? [])].find((x) => x.version === entry.version) ?? piece
      : piece;
    const c = v.contract;
    return `- import { ${piece.id.split('/').pop()} } from '${piece.importPath}' (v${v.version})\n` +
      `  What: ${c.what}\n  Props: ${c.props}\n  Where: ${c.where}\n  Do NOT use: ${c.whenNot}`;
  }).filter(Boolean);
  if (blocks.length === 0) return '';
  return 'SITE KIT PIECES — ready-made components this site MAY import (they are OPTIONAL: use only the ones the ' +
    'brief and the request justify; never write your own version of them, never edit files under src/kits/, ' +
    `never create ${manifestPath}). Wyrd adds the files when the code imports them.\n` + blocks.join('\n');
}

/** Rutas de kit que importa un contenido (aunque el archivo aún no exista). */
function kitPathsImportedBy(importer, content, byPath) {
  const out = [];
  for (const spec of extractSpecifiers(content)) {
    for (const candidate of candidatePathsFor(spec, importer)) {
      if (byPath.has(candidate)) { out.push(candidate); break; }
    }
  }
  return out;
}

/**
 * Copia al mapa de archivos las piezas que el código importa (y sus
 * dependencias), y actualiza el manifiesto. No muta `files`.
 * @returns {{ files: Map<string,string>, added: string[], conflicts: string[], customized: string[], manifestChanged: boolean }}
 */
export function materializeKits(files, catalog, manifestPath) {
  const out = new Map(files);
  const byPath = new Map(catalog.map((p) => [p.path, p]));
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const before = readKitManifest(files, manifestPath);
  const manifest = before ? JSON.parse(JSON.stringify(before)) : rebuildKitManifest(files, catalog);

  // 1) Estado de lo que ya está: personalizada si estaba instalada y cambió.
  const customized = [];
  for (const [id, entry] of Object.entries(manifest.pieces)) {
    const piece = byId.get(id);
    const content = piece ? out.get(piece.path) : undefined;
    if (!piece || typeof content !== 'string') { delete manifest.pieces[id]; continue; }
    if (entry.status !== 'installed') continue;
    if (kitHash(content) === entry.hash) continue;
    const v = matchingVersion(piece, content);
    if (v) manifest.pieces[id] = { status: 'installed', version: v.version, hash: kitHash(content) };
    else { manifest.pieces[id] = { ...entry, status: 'customized', hash: kitHash(content) }; customized.push(piece.path); }
  }

  // 2) Lo que el código importa, con dependencias en cadena.
  const needed = new Set();
  for (const [path, content] of out) {
    if (typeof content !== 'string' || !/\.(tsx?|jsx?|mjs)$/.test(path)) continue;
    for (const p of kitPathsImportedBy(path, content, byPath)) needed.add(byPath.get(p).id);
  }
  const queue = [...needed];
  while (queue.length > 0) {
    for (const dep of byId.get(queue.shift())?.requires ?? []) {
      if (!needed.has(dep) && byId.has(dep)) { needed.add(dep); queue.push(dep); }
    }
  }

  // 3) Copiar lo que falta; registrar lo que ya estaba.
  const added = [];
  const conflicts = [];
  for (const id of needed) {
    const piece = byId.get(id);
    const content = out.get(piece.path);
    const entry = manifest.pieces[id];
    if (typeof content !== 'string') {
      out.set(piece.path, piece.content);
      manifest.pieces[id] = { status: 'installed', version: piece.version, hash: kitHash(piece.content) };
      added.push(piece.path);
      continue;
    }
    if (entry) {
      if (entry.status === 'conflict') conflicts.push(piece.path);
      continue;
    }
    const v = matchingVersion(piece, content);
    if (v) manifest.pieces[id] = { status: 'installed', version: v.version, hash: kitHash(content) };
    else { manifest.pieces[id] = { status: 'conflict', hash: kitHash(content) }; conflicts.push(piece.path); }
  }

  // Se escribe sólo si hay piezas o ya existía, y sólo cuando cambia.
  const serialized = JSON.stringify(sortKeys(manifest), null, 2) + '\n';
  const prev = files.get(manifestPath);
  let manifestChanged = false;
  if ((Object.keys(manifest.pieces).length > 0 || typeof prev === 'string') && prev !== serialized) {
    out.set(manifestPath, serialized);
    manifestChanged = true;
  }
  return { files: out, added, conflicts, customized, manifestChanged };
}

function sortKeys(m) {
  const pieces = {};
  for (const k of Object.keys(m.pieces).sort()) pieces[k] = m.pieces[k];
  return { version: m.version ?? 1, pieces };
}
