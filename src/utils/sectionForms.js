// 6D-4b-2 (2026-10-28): formas de sección. Una caja común de formas; cada una se elige por la FORMA DEL CONTENIDO (cuántos elementos, si tienen foto,
// si traen datos comparables, si tienen orden, fechas o dirección, si son citas o preguntas reales), nunca por el nombre de la sección. La dirección
// solo ordena la preferencia. El planificador asigna una forma a cada paso de sección al planear; el código revisa el ritmo del plan y, después de
// construir, compara la marca que dejó el constructor en cada archivo (4b-2b). Este archivo es la parte sin IA.

/** Cada forma con su condición de contenido (inglés: es lo que lee el planificador y el constructor). */
export const SECTION_FORMS = {
  bands: 'Large full-width bands, one per item, each with its OWN photo or illustration. For 2-6 items that each have a visual; never for items without one.',
  numbered_list: 'Numbered list of rows separated by rules: name and one sentence, no icons in circles. For 4 or more items with a name and one sentence, with or without photos.',
  uneven_blocks: 'Blocks of different sizes on soft color backgrounds, each with its photo. For 3-6 items with photos in a warm, close tone; never 3 identical cards.',
  equal_cards: 'Grid of equal cards (CardGrid): title, short text and a photo or icon. For 3 or more peers of the same kind where none matters more than the others.',
  steps_inline: 'Steps in one line (one column on mobile) with number and short text. For an ORDERED process of 3-5 steps ("how we work").',
  table: 'A table with rules. Only when the items share 2 or more comparable fields (price, duration, size, spec).',
  plans: 'Plans side by side with one highlighted. For 2-3 real options with a price or scope the client gave.',
  gallery: 'The Gallery kit piece. For 3 or more photos that need no text.',
  photo_text: 'One photo plus a text column. For ONE subject (the place, the team, the story) that has a real photo.',
  big_phrase: 'One very large sentence and nothing else. For a single statement when there is no photo and no data (an honest draft, nothing invented).',
  big_quote: 'One large quote with the name as a small label. ONLY with a real quote the client gave.',
  logo_strip: 'A strip of logos. ONLY with 4 or more real logos the client gave.',
  accordion: 'Questions that open. ONLY with 4 or more real question-answer pairs the client gave.',
  map_data: 'Map plus address and hours in one block. When the real address or hours exist (SiteFact; the block hides itself without them).',
  timeline: 'A vertical or horizontal timeline. ONLY with 3 or more real dated events.',
  form: 'The form of the business function (contact, booking or lead) laid out in the direction\'s style. When the function collects data.',
  tool: 'The working tool itself (the real form or catalog search) given room. When the tool is the protagonist.',
};
export const SECTION_FORM_IDS = Object.keys(SECTION_FORMS);
export const FREE_FORM = 'free';
/** Máximo de secciones seguidas con la misma forma. */
export const MAX_RUN = 2;

const SECTION_FILE = /^src\/components\/sections\/[^/]+\.(tsx|jsx)$/;
export const isSectionPath = (p) => SECTION_FILE.test(String(p ?? ''));

/** La forma que declara un paso del plan: un id de la caja, «free», o nada. */
export function declaredSectionForm(value) {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  if (SECTION_FORMS[v]) return v;
  return /^free\b/i.test(v) ? FREE_FORM : undefined;
}

/** El bloque para la nota del constructor y del planificador (dirección v2). `prefs` = orden de preferencia de la dirección. */
export function sectionFormsNote(prefs) {
  const order = [...new Set([...(prefs ?? []), ...SECTION_FORM_IDS])].filter((f) => SECTION_FORMS[f]);
  return [
    'SECTION FORMS — the shape of a section is chosen by the SHAPE OF ITS CONTENT (how many items, whether they have a photo, whether they share comparable data, whether they have order, dates or an address, whether they are real quotes or questions), never by the section name. Take the first form, in this direction\'s preference order, whose condition the content meets.',
    `Never more than ${MAX_RUN} consecutive sections with the same form.`,
    'If no form fits, the form is "free": build the shape the content needs so that it still passes the principles (one idea, fits the viewport, real content only) and mark the file with /* form: free — what it is */.',
    'Testimonials, logos, figures and questions need REAL content from the client: a form never justifies inventing them.',
    `Preference order of this direction: ${order.join(' > ')}.`,
    'Forms:', ...order.map((f) => `- ${f}: ${SECTION_FORMS[f]}`),
  ];
}

/** Línea para el paso del constructor: la forma asignada a su sección ('' si no hay). */
export function sectionFormLine(form) {
  if (!form) return '';
  if (form === FREE_FORM) return 'SECTION FORM: free — none of the box fits; build the shape this content needs (principles: one idea, fits the viewport, real content only) and start the file with /* form: free — what it is */.';
  return SECTION_FORMS[form] ? `SECTION FORM: ${form} — ${SECTION_FORMS[form]} Start the file with /* form: ${form} */.` : '';
}

/**
 * Rachas de más de MAX_RUN pasos de sección seguidos (por `order`) con la misma forma. La forma libre no cuenta (cada una es distinta).
 * @param {{ order: number, file_path: string, form?: string }[]} steps
 * @returns {{ form: string, paths: string[] }[]}
 */
export function rhythmRuns(steps) {
  // Solo cuentan consecutivos en el plan: un paso de sección sin forma entre dos rompe la racha.
  const all = [...(steps ?? [])].filter((s) => isSectionPath(s.file_path) && s.action !== 'delete').sort((a, b) => a.order - b.order);
  const runs = [];
  let cur = [];
  for (const s of all) {
    if (s.form && s.form !== FREE_FORM && cur.length && cur[0].form === s.form) cur.push(s);
    else {
      if (cur.length > MAX_RUN) runs.push({ form: cur[0].form, paths: cur.map((x) => x.file_path) });
      cur = s.form && s.form !== FREE_FORM ? [s] : [];
    }
  }
  if (cur.length > MAX_RUN) runs.push({ form: cur[0].form, paths: cur.map((x) => x.file_path) });
  return runs;
}

/** Nota para el UNICO reintento del plan cuando hay rachas. */
export function rhythmRepairNote(runs) {
  return 'RHYTHM FIX — the previous plan repeats the same section form too many times in a row (' +
    runs.map((r) => `${r.paths.length}× "${r.form}": ${r.paths.join(', ')}`).join('; ') +
    `). Keep every step, path and description; ONLY change the "form" of some of those steps so that no more than ${MAX_RUN} consecutive sections share a form. ` +
    'Pick another form from the SECTION FORMS block whose condition the content still meets, or "free".';
}

// ---------------------------------------------------------------------------
// 4b-2b — lo que el constructor dejó escrito: la marca de cada archivo, el orden en cada página y la tabla de DESIGN.md.
// ---------------------------------------------------------------------------

/** La marca `/* form: <id> *\/` o `/* form: free — qué es *\/` que el constructor deja al inicio del archivo. */
export function parseFormMarker(src) {
  const head = String(src ?? '').slice(0, 600);
  const m = /\/\*\s*form:\s*([A-Za-z_]+)(?:\s*[—–-]+\s*([^*]*?))?\s*\*\//.exec(head);
  if (!m) return null;
  const id = m[1].toLowerCase();
  if (id === FREE_FORM) return { form: FREE_FORM, text: (m[2] ?? '').trim() };
  return { form: id, text: '', valid: !!SECTION_FORMS[id] };
}

/** Las secciones de una página, en el orden en que aparecen en su JSX: [{ name, path }]. */
export function pageSectionOrder(pageSrc, files) {
  const src = String(pageSrc ?? '');
  const byName = new Map();
  for (const m of src.matchAll(/import\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g)) {
    const spec = m[2];
    const tail = spec.replace(/^(@\/|\.{1,2}\/)+/, '').replace(/^src\//, '');
    const path = ['tsx', 'jsx'].map((e) => `src/${tail}.${e}`).find((p) => isSectionPath(p) && files.has(p));
    if (path) byName.set(m[1], path);
  }
  const out = [];
  for (const m of src.matchAll(/<([A-Z]\w*)\b/g)) {
    if (byName.has(m[1])) out.push({ name: m[1], path: byName.get(m[1]) });
  }
  return out;
}

/** Rachas de más de MAX_RUN secciones seguidas con la misma forma CONSTRUIDA (según las marcas), por página. */
export function builtRhythm(files) {
  const found = [];
  for (const [page, src] of files) {
    if (!/^src\/pages\/[^/]+\.(tsx|jsx)$/.test(page)) continue;
    let run = [];
    const flush = () => { if (run.length > MAX_RUN) found.push({ page, form: run[0].form, paths: run.map((r) => r.path) }); run = []; };
    for (const s of pageSectionOrder(src, files)) {
      const mk = parseFormMarker(files.get(s.path));
      const form = mk && mk.valid !== false && mk.form !== FREE_FORM ? mk.form : null;
      if (form && run.length && run[0].form === form) run.push({ path: s.path, form });
      else { flush(); run = form ? [{ path: s.path, form }] : []; }
    }
    flush();
  }
  return found;
}

/** Filas de la tabla: cada archivo de sección con su forma planeada y la construida (marca). */
export function sectionFormRows(files, planned = {}) {
  const paths = new Set(Object.keys(planned));
  for (const p of files.keys()) if (isSectionPath(p) && parseFormMarker(files.get(p))) paths.add(p);
  return [...paths].filter((p) => files.has(p)).sort().map((path) => {
    const mk = parseFormMarker(files.get(path));
    return { path, planned: planned[path] ?? null, built: mk ? mk.form : null, free: mk?.form === FREE_FORM ? mk.text : '' };
  });
}

/** DESIGN.md con el bloque «## Section forms» (se reemplaza si ya estaba). '' filas → DESIGN.md igual. */
export function withSectionFormsTable(designMd, rows) {
  const md = String(designMd ?? '');
  const clean = md.replace(/\n## Section forms[\s\S]*?(?=\n## |\s*$)/, '').replace(/\s+$/, '');
  if (!rows.length) return clean === md.replace(/\s+$/, '') ? md : `${clean}\n`;
  const cell = (v) => v ?? '—';
  const lines = [
    '', '## Section forms', '',
    'The form each section was planned and built in (from the box in the art direction). When changing a section, keep its form unless the content changed; keep the rhythm (no more than 2 in a row).', '',
    '| Section file | Planned | Built |', '| --- | --- | --- |',
    ...rows.map((r) => `| ${r.path.replace('src/components/sections/', '')} | ${cell(r.planned)} | ${r.built === 'free' ? `free — ${r.free || 'unnamed'}` : cell(r.built)} |`),
  ];
  return `${clean}\n${lines.join('\n')}\n`;
}
