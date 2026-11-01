/**
 * repeatedBlocks — la anatomía del contenido del cliente (6E · E-C, 2026-10-31). Sin IA.
 *
 * El material de Priority repite un molde 5 veces: área → frase → LA HERRAMIENTA → qué hacemos → LO QUE CAMBIA PARA TI. Ese molde es lo que
 * hace distinta a la marca. Aquí, con código:
 *  - detectRepeatedBlocks: cuando un documento repite el mismo juego de etiquetas 3 o más veces («LA HERRAMIENTA», «Lo que cambia para ti:»),
 *    se arma el «bloque que se repite»: nombre, campos en orden, cuál es el destacado, cuál es el largo y cada elemento con sus valores literales.
 *  - blocksTs: Wyrd escribe `src/data/<bloque>.ts` con esos valores TAL CUAL; la sección lo importa y la IA solo decide cómo se ve. Los textos salen
 *    idénticos por construcción, sin depender de «no reescribir».
 *  - blocksMarkdown / parseBlocks: la sección «Repeating blocks» de DESIGN.md (el contrato del bloque editorial).
 *  - blockViolations: el lint (la sección importa los datos y no los reescribe a mano).
 * Sin molde repetido no pasa nada nuevo.
 */

export const MIN_ITEMS = 3;
export const MAX_ITEMS = 12;
export const LONG_WORDS = 40;

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const words = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length;
const oneLine = (lines) => lines.map((l) => l.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

/** «LA HERRAMIENTA» / «Herramientas» → «herramienta»: la etiqueta sin artículo ni plural, para contarla. */
const labelKey = (label) => fold(label).replace(/^(la|el|los|las|lo)\s+/, '').replace(/s$/, '');

// Etiqueta en mayúsculas sola en su línea («LA HERRAMIENTA»), o «Etiqueta: valor» al inicio de un párrafo.
const CAPS_LABEL = /^([A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ ]{3,40})$/;
const INLINE_LABEL = /^(\p{Lu}[\p{L} ]{3,40}):\s*(.*)$/u;

/** @returns {{ label: string, value: string } | null} */
function labelOf(line) {
  const t = line.trim();
  const caps = CAPS_LABEL.exec(t);
  if (caps && !/\d/.test(t)) return { label: caps[1].trim(), value: '' };
  const inline = INLINE_LABEL.exec(t);
  if (inline) return { label: inline[1].trim(), value: inline[2].trim() };
  return null;
}

const isNoise = (para) => /\s\/\s/.test(para) || /\d{2}\s*$/.test(para);
const isHeading = (para) => para.length > 0 && para.length <= 90 && !/[.:;]$/.test(para) && /\p{L}{3,}/u.test(para) && !isNoise(para) && !labelOf(para);

// Encabezado o pie de página que se repite con número: «PRIORITY / AUTO 04» (la parte antes de « / » se repite ≥ 3 veces).
const PAGE_HEADER = /^(\p{Lu}[\p{L} ]{2,30}?)\s*\/\s*(\p{Lu}[\p{L} ,]{1,50}?)(?:\s+\d{1,3})?$/u;
const HEADER_TAIL = /\s*\p{Lu}[\p{L} ]{2,30}?\s\/\s\p{Lu}[\p{L} ,]{1,50}?(?:\s+\d{1,3})?$/u;

/**
 * E-C2: el texto limpio antes de detectar. Quita el Markdown de la lectura (# encabezados, **negritas**, ---, >), las sangrías y los espacios raros,
 * junta los renglones vacíos repetidos y elimina los encabezados/pies de página repetidos con número («PRIORITY / AUTO 04»).
 */
export function normalizeForBlocks(text) {
  const lines = String(text ?? '').replace(/\r/g, '').replace(/[\u00a0\u2007\u202f\t]/g, ' ').split('\n').map((raw) => {
    let l = raw.trim();
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(l)) return '';
    l = l.replace(/^#{1,6}\s+/, '').replace(/^>\s?/, '').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/`/g, '');
    return l.replace(/\s{2,}/g, ' ').trim();
  });
  const prefix = (l) => { const m = PAGE_HEADER.exec(l); return m ? fold(m[1]) : null; };
  const counts = new Map();
  for (const l of lines) { const k = prefix(l); if (k) counts.set(k, (counts.get(k) ?? 0) + 1); }
  const kept = lines.filter((l) => { const k = prefix(l); return !(k && counts.get(k) >= MIN_ITEMS); });
  return kept.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** Párrafos del texto (separados por líneas en blanco), cada uno como lista de líneas. */
function paragraphsOf(text) {
  const out = [];
  let cur = [];
  for (const raw of normalizeForBlocks(text).split('\n')) {
    // Basura de extracción («if if», números de página sueltos): una línea sin ninguna palabra de 3 letras no es contenido.
    if (raw.trim() && !/\p{L}{3,}/u.test(raw)) continue;
    if (raw.trim()) cur.push(raw.trim());
    else if (cur.length) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * E-C2: un valor nunca puede contener el encabezado de otro elemento: se corta un pie «PRIORITY / AUTO 04» que se coló, el título de otro
 * elemento al final del valor, o el título de otro seguido de su frase.
 */
function scrubLeaks(items) {
  for (const [i, it] of items.entries()) {
    for (const key of Object.keys(it)) {
      if (key === 'titulo' || key === 'frase') continue;
      let v = String(it[key] ?? '');
      v = v.replace(HEADER_TAIL, '');
      for (const [j, other] of items.entries()) {
        if (i === j || !other.titulo) continue;
        const t = other.titulo;
        if (v.endsWith(` ${t}`)) v = v.slice(0, -(t.length + 1));
        if (other.frase) { const at = v.indexOf(` ${t} ${other.frase}`); if (at > 0) v = v.slice(0, at); }
      }
      it[key] = v.trim();
    }
  }
}

const slugOf = (label) => fold(label).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'campo';

/** «Cinco áreas de tu vida» → «Áreas»; sin esa frase, «Bloques». */
function blockName(text) {
  const m = /\b(?:tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d+)\s+(\p{L}{4,20})\s+de\b/iu.exec(String(text ?? ''));
  const w = m ? m[1] : 'Bloques';
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

/** Un documento → su bloque que se repite, o null. */
function blockFromDoc(name, text) {
  const paras = paragraphsOf(text);
  // Contar etiquetas por párrafo (la etiqueta es la primera línea del párrafo).
  const found = []; // { pi, key, label, value }
  paras.forEach((lines, pi) => {
    const l = labelOf(lines[0]);
    if (!l) return;
    const rest = oneLine([l.value, ...lines.slice(1)]);
    found.push({ pi, key: labelKey(l.label), label: l.label, value: rest });
  });
  const counts = new Map();
  for (const f of found) counts.set(f.key, (counts.get(f.key) ?? 0) + 1);
  // El molde: las etiquetas que se repiten el mismo número de veces (≥ 3), al menos dos.
  const byCount = new Map();
  for (const [key, n] of counts) if (n >= MIN_ITEMS && n <= MAX_ITEMS) byCount.set(n, [...(byCount.get(n) ?? []), key]);
  const best = [...byCount.entries()].filter(([, keys]) => keys.length >= 2).sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0];
  if (!best) return null;
  const [n, keys] = best;
  const mine = found.filter((f) => keys.includes(f.key));
  const anchorKey = mine[0].key;
  const anchors = mine.filter((f) => f.key === anchorKey);
  if (anchors.length !== n) return null;

  const items = [];
  const order = []; // columnas, en el orden del primer elemento: { key, label, kind: 'label' | 'detail' }
  for (let i = 0; i < n; i++) {
    const startPara = anchors[i].pi;
    const endPara = i + 1 < n ? anchors[i + 1].pi : paras.length;
    // Encabezados: hasta 2 párrafos cortos justo antes de la etiqueta ancla (el último es la frase, el anterior el título).
    const heads = [];
    let headLines = null;
    for (let p = startPara - 1; p >= 0 && heads.length < 2; p--) {
      const para = oneLine(paras[p]);
      if (!/\p{L}{3,}/u.test(para)) continue; // basura de extracción («if if»)
      if (!isHeading(para)) break;
      heads.unshift(para);
      if (heads.length === 1) headLines = paras[p];
    }
    if (heads.length === 0) return null;
    let [titulo, frase = ''] = heads.length === 2 ? heads : [heads[0], ''];
    // Título y frase en el MISMO párrafo (renglones de un PDF): la frase empieza en el primer renglón nuevo con mayúscula («Ahorro, inversión / y retiro / Darle dirección…»).
    if (heads.length === 1 && headLines && headLines.length > 1) {
      const cut = headLines.findIndex((l, k) => k > 0 && /^\p{Lu}/u.test(l));
      if (cut > 0) { titulo = oneLine(headLines.slice(0, cut)); frase = oneLine(headLines.slice(cut)); }
    }
    // Campos: de la ancla hasta la última etiqueta del molde en este elemento; los párrafos sin etiqueta entre medias son «Detalle».
    const labelled = mine.filter((f) => f.pi >= startPara && f.pi < endPara);
    const lastPi = labelled[labelled.length - 1].pi;
    const values = {};
    const cols = [{ key: 'titulo', label: 'Título', kind: 'head' }, { key: 'frase', label: 'Frase', kind: 'head' }];
    values.titulo = titulo;
    values.frase = frase;
    let detailN = 0;
    for (let p = startPara; p <= lastPi; p++) {
      const lines = paras[p];
      const l = labelOf(lines[0]);
      if (l && keys.includes(labelKey(l.label))) {
        const key = slugOf(labelKey(l.label));
        let value = oneLine([l.value, ...lines.slice(1)]);
        // Etiqueta en mayúsculas sola: su valor es el párrafo que sigue (si sigue otro párrafo que no es etiqueta y no es la última).
        if (!value && p + 1 <= paras.length - 1 && !labelOf(paras[p + 1][0])) { value = oneLine(paras[p + 1]); p++; }
        values[key] = value;
        cols.push({ key, label: l.label.replace(/:$/, ''), kind: 'label' });
      } else {
        detailN++;
        const key = detailN === 1 ? 'detalle' : `detalle_${detailN}`;
        values[key] = oneLine(lines);
        cols.push({ key, label: 'Detalle', kind: 'detail' });
      }
    }
    if (i === 0) order.push(...cols);
    items.push(values);
  }
  scrubLeaks(items);
  if (order.length < 4) return null;
  // Cada elemento debe tener al menos la mitad de los campos con texto.
  if (items.some((it) => order.filter((c) => it[c.key]).length < order.length / 2)) return null;
  const fields = order.map((c) => {
    const avg = items.reduce((s, it) => s + words(it[c.key]), 0) / items.length;
    return { key: c.key, label: c.label, kind: c.kind, avgWords: Math.round(avg) };
  });
  const highlight = fields.find((f) => /cambia|beneficio|resultado|para ti|benefit|outcome/i.test(fold(f.label)))?.key ?? null;
  const longField = [...fields].filter((f) => f.kind !== 'head' && f.avgWords > LONG_WORDS).sort((a, b) => b.avgWords - a.avgWords)[0]?.key ?? null;
  const title = blockName(text);
  return {
    name: title,
    slug: slugOf(title),
    source: name,
    fields: fields.map(({ key, label, kind }) => ({ key, label, kind, ...(key === highlight ? { highlight: true } : {}), ...(key === longField ? { long: true } : {}) })),
    items: items.map((it) => Object.fromEntries(fields.map((f) => [f.key, it[f.key] ?? '']))),
    size: items.reduce((s, it) => s + Object.values(it).reduce((a, v) => a + String(v).length, 0), 0),
  };
}

/**
 * @param {{ name: string, text: string }[]} docs lecturas del material (documentos)
 * @returns {object[]} 0 o 1 bloque: el de más texto (los demás documentos repiten el mismo molde con menos contenido)
 */
export function detectRepeatedBlocks(docs) {
  const blocks = (docs ?? []).map((d) => blockFromDoc(d.name, d.text)).filter(Boolean);
  if (blocks.length === 0) return [];
  blocks.sort((a, b) => b.size - a.size);
  // El nombre sale de cualquier documento que lo diga («Cinco áreas de tu vida»).
  const named = (docs ?? []).map((d) => blockName(d.text)).find((n) => n !== 'Bloques');
  const top = blocks[0];
  return [named && top.name === 'Bloques' ? { ...top, name: named, slug: slugOf(named) } : top];
}

const camel = (slug) => slug.replace(/_(\w)/g, (_, c) => c.toUpperCase());
const pascal = (slug) => camel(slug).replace(/^\w/, (c) => c.toUpperCase());

/** Imagen de un elemento: el archivo del cliente cuyo nombre coincide con su título (`salud.webp` ↔ Salud). null si ninguno. */
export function imageForItem(titulo, uploads) {
  const tokens = fold(titulo).split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
  let best = null;
  let bestScore = 0;
  let bestExtra = Infinity;
  for (const u of uploads ?? []) {
    if ((u.roles ?? []).includes('logo')) continue;
    const name = fold(String(u.name ?? '').replace(/\.[a-z0-9]+$/i, ''));
    const score = tokens.filter((t) => name.includes(t)).length;
    // Empate: gana el nombre más específico (menos palabras de más): «vida.webp» para «Vida», no «linea-de-vida.webp».
    const extra = name.split(/[^a-z0-9]+/).filter(Boolean).length;
    if (score > bestScore || (score > 0 && score === bestScore && extra < bestExtra)) { best = u; bestScore = score; bestExtra = extra; }
  }
  return best?.url ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------------
// A5 (qa/WYRD_REFINADOR_Y_GENERADOR.md): un valor que viaja entre piezas se escribe una sola vez. La tarjeta «Ahorro, inversión y retiro» manda
// al formulario su opción «Ahorro y retiro»: Wyrd agrega a cada elemento el campo `interes` con el texto EXACTO de la opción del formulario.
// Lo calcula el código (es un valor real, no se inventa): la opción cuyas palabras están todas en el título del elemento.
// ---------------------------------------------------------------------------------------------------------------------------
const tokensOf = (s) => fold(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 3);

/** Las opciones del selector del formulario, de la línea de la ficha «Campo selector: Área de interés — opciones: A / B / C». [] si no hay. */
export function formOptions(sheet) {
  for (const section of sheet?.structure ?? []) {
    for (const line of section.lines ?? []) {
      const t = String(line.t ?? '');
      if (!/campo|field|selector|select|desplegable|dropdown/i.test(t)) continue;
      // Dos formas, porque la IA redacta distinto en cada corrida (4 ficha reales): «… opciones: A / B / C» (cualquier separador, 2 o más)
      // y «Campo 3: Área de interés (selector o botones: A / B / C)» (lista con «/» tras los últimos dos puntos, 3 o más).
      const named = /opci(?:ón|on|ones)\s*:\s*(.+)$/i.exec(t);
      const lastColon = t.lastIndexOf(':');
      const tail = named ? named[1] : lastColon >= 0 ? t.slice(lastColon + 1) : '';
      if (!named && !tail.includes('/')) continue;
      // «… / Más de una (obligatorio)»: el paréntesis final es una nota del campo, no una opción.
      const raw = tail.replace(/\s*\([^)]*\)\s*$/, '').replace(/[.\s)]+$/, '');
      const pieces = raw.includes('/') ? raw.split('/') : raw.includes(';') ? raw.split(';') : raw.split(',');
      const out = pieces.map((p) => p.replace(/^[\s«"'(]+|[\s»"'.)]+$/g, '')).filter(Boolean);
      if (out.length >= (named ? 2 : 3)) return out;
    }
  }
  return [];
}

/** La opción del formulario que le corresponde a un título, o null. Exacta, o la que tiene más palabras y todas están en el título (sin empate). */
export function interestFor(titulo, options) {
  const want = new Set(tokensOf(titulo));
  if (want.size === 0) return null;
  const exact = options.find((o) => fold(o) === fold(titulo));
  if (exact) return exact;
  const fits = options.map((o) => ({ o, t: tokensOf(o) })).filter((x) => x.t.length > 0 && x.t.every((w) => want.has(w)));
  const best = Math.max(0, ...fits.map((x) => x.t.length));
  const top = fits.filter((x) => x.t.length === best);
  return top.length === 1 ? top[0].o : null;
}

/** El bloque con el campo extra `interes` por elemento (solo donde hay opción clara). El bloque igual si no hay opciones o ningún elemento empareja. */
export function withInterests(block, options) {
  if (!options?.length) return block;
  const items = block.items.map((it) => {
    const interes = interestFor(it.titulo, options);
    return interes ? { ...it, interes } : it;
  });
  if (!items.some((it) => it.interes)) return block;
  return { ...block, items, extra: [...(block.extra ?? []), { key: 'interes', label: 'Opción del formulario' }] };
}

/**
 * A6: al separar «Etiqueta: texto», el texto empieza oración. Solo dos ajustes: mayúscula inicial (si la primera letra es minúscula) y quitar el
 * punto final de una etiqueta corta (menos de 8 palabras y sin otro punto adentro: «Seguro de vida.»). Una oración completa conserva su punto.
 * Nada más: ni comillas, ni acentos, ni nombres propios.
 */
export function tidyLabelValue(v) {
  let s = String(v ?? '').trim();
  if (!s) return s;
  s = s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  const body = s.slice(0, -1);
  if (s.endsWith('.') && !s.endsWith('..') && !body.includes('.') && body.trim().split(/\s+/).length < 8) s = body.trimEnd();
  return s;
}

/** El archivo `src/data/<bloque>.ts`: los valores tal cual (JSON), más la imagen que le corresponde a cada elemento. */
export function blocksTs(block, uploads = []) {
  const Name = pascal(block.slug);
  const labelled = new Set(block.fields.filter((f) => f.kind === 'label').map((f) => f.key));
  const tidy = (it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, labelled.has(k) ? tidyLabelValue(v) : v]));
  const items = block.items.map((it, i) => ({ id: `${block.slug}-${i + 1}`, ...tidy(it), image: imageForItem(it.titulo, uploads) }));
  const lines = [
    `// Escrito por Wyrd desde la ficha aprobada (origen: ${block.source}). Textos del cliente; solo se ajusta la mayúscula inicial y el punto final al separar etiquetas.`,
    `export interface ${Name}Item {`,
    '  id: string;',
    ...block.fields.map((f) => `  ${f.key}: string;`),
    ...(block.extra ?? []).map((f) => `  ${f.key}?: string;`),
    '  image: string | null;',
    '}',
    '',
    `export const ${camel(block.slug)}Fields = ${JSON.stringify(block.fields.map(({ key, label, highlight, long }) => ({ key, label, ...(highlight ? { highlight: true } : {}), ...(long ? { long: true } : {}) })), null, 2)} as const;`,
    '',
    `export const ${camel(block.slug)}: ${Name}Item[] = ${JSON.stringify(items, null, 2)};`,
    '',
  ];
  return { path: `src/data/${block.slug}.ts`, content: lines.join('\n') };
}

const MD_OPEN = '## Repeating blocks';

/** La sección de DESIGN.md: el contrato del bloque editorial ('' sin bloques). */
export function blocksMarkdown(blocks) {
  if (!blocks?.length) return '';
  const out = [MD_OPEN, '', 'The client\'s material repeats the same set of fields several times. Build that section ONLY from the data file Wyrd wrote (never retype, shorten or add texts, bullets or facts):', ''];
  for (const b of blocks) {
    out.push(`- **Block:** ${b.name} · file: \`src/data/${b.slug}.ts\` · export: \`${camel(b.slug)}\` (${b.items.length} items) · fields: \`${camel(b.slug)}Fields\``);
    if (b.extra?.some((f) => f.key === 'interes')) {
      out.push('  - Extra data, NOT painted as text: `interes` = the exact option of the contact form that this item preselects. Where the item has a contact button or link and the site uses PreselectLink (funcion kit), pass `interest={item.interes}`; never type the option by hand, and omit the preselection for an item without `interes`.');
    }
    out.push(`  - Fields in order: ${b.fields.map((f) => `${f.key} (${f.label})${f.highlight ? ' ★ highlight' : ''}${f.long ? ' ◆ long' : ''}`).join(', ')}.`);
    out.push(`  - Paint every field in that order. The ★ highlight goes in a box with an accent border and its label. The ◆ long field goes in a CLOSED accordion. On desktop the image and the text alternate sides; on mobile the image goes on top (\`image\` is set only when a client file matches the item). Give each item's element id={item.id} (the signature points link to it). If the business function is lead_form and the item title is one of the form interests, add a <PreselectLink interest={title}>.`.replace(b.extra?.some((f) => f.key === 'interes') ? / If the business function is lead_form and the item title[^.]*\.$/ : /(?!)/, '')); // con interes manda ese campo (la opción exacta), no el título
  }
  return [...out, ''].join('\n');
}

/** Los bloques leídos de DESIGN.md: { slug, name, export, fields: [{ key, highlight, long }], count }. */
export function parseBlocks(designMd) {
  const section = new RegExp(`${MD_OPEN}\\s*\\n([\\s\\S]*?)(\\n## |\\s*$)`).exec(String(designMd ?? ''))?.[1] ?? '';
  const out = [];
  for (const m of section.matchAll(/\*\*Block:\*\*\s*([^·]+)·\s*file:\s*`src\/data\/([a-z0-9_]+)\.ts`\s*·\s*export:\s*`(\w+)`\s*\((\d+) items\)/g)) {
    const after = section.slice(m.index + m[0].length);
    const fieldsLine = /Fields in order:\s*([^\n]+)/.exec(after)?.[1] ?? '';
    out.push({ name: m[1].trim(), slug: m[2], exportName: m[3], count: Number(m[4]), fields: [...fieldsLine.matchAll(/(\w+) \(/g)].map((f) => f[1]) });
  }
  return out;
}

/** Lint: la sección que pinta el bloque lo importa; ninguna lo reescribe a mano. */
export function blockViolations(files, designMd) {
  const blocks = parseBlocks(designMd);
  const out = [];
  const sections = [...files].filter(([p, s]) => typeof s === 'string' && /^src\/(components|pages)\/.*\.(tsx|jsx)$/.test(p) && !/\/(ui|admin|cliente)\//.test(p) && !/\.test\./.test(p));
  for (const b of blocks) {
    const data = files.get(`src/data/${b.slug}.ts`);
    if (typeof data !== 'string') continue; // Wyrd lo escribe; si falta, otro paso lo repone
    const importRe = new RegExp(`from\\s+['"](?:@/|(?:\\.{1,2}/)+)(?:src/)?data/${b.slug}['"]`);
    const titles = [...data.matchAll(/"titulo":\s*"((?:\\.|[^"\\])*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
    const importers = sections.filter(([, s]) => importRe.test(s));
    // Reescrita a mano: un archivo que NO importa los datos pero trae 2 o más de los títulos entre comillas o como texto de etiqueta.
    for (const [p, s] of sections) {
      if (importRe.test(s)) continue;
      const hits = titles.filter((t) => t.length >= 4 && (s.includes(`>${t}<`) || s.includes(`'${t}'`) || s.includes(`"${t}"`) || s.includes(`>${t}\n`))).length;
      if (hits >= 2) out.push({ rule: 'block-data', path: p, text: `${hits} titles of "${b.name}" written by hand; import ${b.exportName} from @/data/${b.slug}` });
    }
    // Nadie lo importa: el bloque no se pinta.
    if (importers.length === 0 && !out.some((v) => v.rule === 'block-data')) {
      const host = sections.find(([p]) => /Index\.tsx$/.test(p)) ?? sections[0];
      if (host) out.push({ rule: 'block-data', path: host[0], text: `no section imports ${b.exportName} from @/data/${b.slug}` });
    }
    // Un campo del molde que ninguna sección que importa los datos pinta.
    for (const f of b.fields) {
      if (importers.length > 0 && !importers.some(([, s]) => new RegExp(`\\b${f}\\b`).test(s) || /\.(map|forEach)\(/.test(s) && /Fields\b/.test(s))) {
        out.push({ rule: 'block-data', path: importers[0][0], text: `field "${f}" of "${b.name}" is never painted` });
      }
    }
  }
  return out;
}
