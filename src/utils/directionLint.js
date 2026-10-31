/**
 * Revisor por dirección (2c, 2026-10-15). Lee el código del sitio y comprueba
 * las reglas que DECLARA el catálogo (`versions[n].lint` + GLOBAL_LINT), sin
 * IA. Lo corre el orquestador UNA vez al final de la construcción:
 *   1. arreglo sin IA de los radios de botón (determinista);
 *   2. una sola reparación con IA para lo demás;
 *   3. una pasada más del revisor; lo que quede se anota y no se vuelve a pedir.
 *
 * Fuera de revisión: src/kits/ (piezas hechas a mano), src/theme.css (lo
 * genera Wyrd), src/components/ui/ (primitivas de la plantilla) y los SVG de
 * logos/íconos de la marca (su fill real no es una violación).
 */
import { GLOBAL_LINT } from '../services/design/directions.js';
import { parseArtDirection, isDarkDesign, parseDesignPalette } from './directionTheme.js';
import { mapPaletteClasses } from './paletteMap.js';
import { clientPhotosWithRole } from './clientPhotos.js';
import { parseHeroForm, detectHeroForm } from './heroForms.js';
import { functionKindOf } from './briefComposition.js';
import { blockViolations } from './repeatedBlocks.js';
import { parseFormMarker } from './sectionForms.js';
import { parseProductFacts, ILLUSTRATION_FEATURE } from './productFacts.js';
import { parseSiteData, SITE_JSON, BLOCK_FIELDS } from './siteData.js';
import { unstatedClaims, visibleTexts, contentSections, OMITTED_KINDS, DRAFT_CATALOG_MAX, catalogItemCount, truncateCatalog, catalogNames } from './siteContent.js';
import { CATALOG_TS, CATALOG_EXAMPLES } from './catalog.js';

// Datos que parecen reales dentro de una ilustración o un aviso: tarjeta, montos exactos.
const SIMULATED_RE = /(?:···|\.{3}|\*{2,}|•{2,})\s?\d{4}|\b\d{4}\s\d{4}\b|[$€£]\s?\d+(?:[.,]\d{2})?|\b\d+[.,]\d{2}\s?(?:MXN|USD|EUR|COP|ARS)\b/;
// …y cualquier cifra en sus textos ("Nivel 2 · Lugar 14", "14:32"): parece un dato real.
const TEXT_PROPS_RE = /\b(?:title|detail|label|body|caption|subtitle|meta)=(?:"([^"]*)"|'([^']*)'|\{\s*["'`]([^"'`]*)["'`]\s*\})/g;
// Foto apagada: opacidad menor a 50 % (opacity-20, opacity-[0.3], style opacity: .3).
const FADED_CLASS_RE = /^opacity-(?:(\d+)|\[(0?\.\d+)\])$/;
const fadedClass = (t) => {
  const m = FADED_CLASS_RE.exec(t);
  if (!m) return false;
  return m[1] !== undefined ? Number(m[1]) < 50 : Number(m[2]) < 0.5;
};
// Visual del hero más alto que una pantalla de laptop: empuja el título fuera.
const TALL_PX = 600;
const tallClass = (t) => { const m = /^(?:min-)?h-\[(\d+)px\]$/.exec(t); return m ? Number(m[1]) >= TALL_PX : false; };

const CODE_RE = /\.(tsx|jsx|ts|js)$/;
// Datos del negocio (K2, 2026-10-16). El pendiente tiene una forma ESPECÍFICA
// ([Tu teléfono] / [Your phone]); una etiqueta mono como [ SCROLL ] no lo es.
const PENDING_LITERAL_RE = /\[\s*(?:Tu|Tus|Your)\s+[^\]\n]{2,40}\]/;
// Valores de ejemplo que parecen reales: (555) 000-0000, example.com, 1234 5678…
const FAKE_CONTACT_RE = /\(\s*555\s*\)|\b555[\s.-]\d{3}[\s.-]?\d{4}\b|@?\bexample\.(?:com|org|net)\b|\bYour Company\b|\blorem ipsum\b|\b1234[\s.-]?5678\b|\b000[\s.-]0000\b/i;
// Enlaces de contacto escritos a mano (con SiteFact, los pone el componente).
const CONTACT_LINK_RE = /["'`](?:tel:|mailto:|https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/)/;
// Indicador de scroll por construcción (íconos de lucide, flecha/chevron en SVG, texto).
const DOWN_ICONS = new Set(['ArrowDown', 'ArrowDownCircle', 'ArrowDownToLine', 'ChevronDown', 'ChevronsDown', 'MoveDown', 'Mouse', 'MouseIcon']);
const DOWN_POLYLINES = /points=["'{`]*\s*(19 12 12 19 5 12|6 9 12 15 18 9|7 13 12 18 17 13|7 6 12 11 17 6)\b/;
const DOWN_PATHS = /\bd=["'{`]*\s*(m6 9 6 6 6-6|M12 5v14m7-7-7 7-7-7|m7 6 5 5 5-5)/i;
const SCROLL_WORD_RE = /\b(scroll|desliza|deslizar|despl[aá]zate|scroll down)\b/i;
// main.tsx: la pantalla de error de la plantilla de Wyrd, no código del sitio.
// K5: Cart.tsx y checkout.ts son de Wyrd (como SiteFact.tsx): su texto ("Envío", "Gratis") no es una afirmación de la IA.
const SKIP_RE = /^src\/(kits\/|theme\.css$|components\/ui\/|main\.tsx$|components\/SiteFact\.tsx$|components\/Cart\.tsx$|data\/checkout\.ts$|data\/site\.ts$)|\.test\.|\.d\.ts$/;
const BRAND_ART_RE = /(logo|icon|brand|favicon)/i;
const PALETTE = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const PALETTE_RE = new RegExp(`^(bg|text|border|from|to|via|ring|fill|stroke|outline|divide|placeholder|decoration|accent|caret|shadow)-(${PALETTE})-(50|[1-9]00|950)(\\/\\d+)?$`);
const PURE_BW_RE = /^(text|bg|border|from|to|via|fill|stroke|ring)-(white|black)(\/\d+)?$/;
const PURE_HEX_RE = /#(?:fff|ffffff|000|000000)\b/i;
const HAND_COLOR_RE = /#[0-9a-f]{3,8}\b|hsla?\(\s*\d|rgba?\(\s*(?!0\s*,\s*0\s*,\s*0\s*[,)])\d/i;
const ROUNDED_RE = /^(?:[\w-]+:)*rounded(?:-.*)?$/;
const RADIUS_VAR_RE = /var\(--radius-(?:icon-)?button/;

/** Nombre de la clase sin variantes (`md:hover:bg-x` → `bg-x`). */
const bare = (token) => token.replace(/^(?:[\w-]+:)+/, '').replace(/^!/, '');

/** Reemplaza comentarios por espacios (mismas líneas y posiciones). */
function blankComments(src) {
  // Respeta las cadenas: `https://…` dentro de comillas no es un comentario.
  let out = '';
  let quote = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      out += ch;
      if (ch === '\\') { out += src[++i] ?? ''; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; out += ch; continue; }
    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') { out += ' '; i++; }
      if (i < src.length) out += '\n';
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
      continue;
    }
    out += ch;
  }
  return out;
}

const lineOf = (src, index) => src.slice(0, index).split('\n').length;

/** Etiquetas JSX de apertura: nombre, atributos (texto) y dónde terminan. */
export function scanTags(src) {
  const out = [];
  const re = /<([A-Za-z][\w.]*)(?=[\s/>])/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    let i = re.lastIndex;
    let depth = 0;
    let quote = null;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (quote) { if (ch === quote && src[i - 1] !== '\\') quote = null; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '>' && depth === 0) break;
    }
    const attrs = src.slice(re.lastIndex, i);
    out.push({ name: m[1], start: m.index, end: i + 1, attrs, selfClosing: attrs.trimEnd().endsWith('/') });
    re.lastIndex = i + 1;
  }
  return out;
}

/** Trozo del atributo (`className=…`, `style=…`) dentro de los atributos de una etiqueta. */
function attrSegment(attrs, name) {
  const at = attrs.search(new RegExp(`\\b${name}=`));
  if (at === -1) return null;
  let i = at + name.length + 1;
  const first = attrs[i];
  if (first === '"' || first === "'") {
    const end = attrs.indexOf(first, i + 1);
    return { from: at, text: attrs.slice(i, end + 1) };
  }
  if (first !== '{') return null;
  let depth = 0;
  let j = i;
  for (; j < attrs.length; j++) {
    if (attrs[j] === '{') depth++;
    else if (attrs[j] === '}' && --depth === 0) break;
  }
  return { from: at, text: attrs.slice(i, j + 1) };
}

/** Cadenas literales dentro de un trozo de código. */
const literals = (text) => [...String(text ?? '').matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
const classTokens = (attrs) => {
  const seg = attrSegment(attrs, 'className');
  return seg ? literals(seg.text).flatMap((s) => s.split(/\s+/)).filter(Boolean) : [];
};

/** Texto visible dentro de una etiqueta (hasta su cierre), sin etiquetas ni expresiones. */
function innerText(src, tag) {
  if (tag.selfClosing) return '';
  const close = src.indexOf(`</${tag.name}>`, tag.end);
  if (close === -1) return '';
  return src.slice(tag.end, close).replace(/<[^>]*>/g, ' ').replace(/\{[^}]*\}/g, ' ');
}

const isIconButton = (tokens, text) => {
  const b = tokens.map(bare);
  const square = b.includes('aspect-square') || b.some((t) => /^size-/.test(t)) ||
    b.some((t) => { const w = /^w-(.+)$/.exec(t)?.[1]; return w && b.includes(`h-${w}`); });
  return square && !/\p{L}/u.test(text);
};

const isButtonLike = (name, tokens) => {
  if (name === 'Button' || name === 'button') return true;
  if (!['a', 'Link', 'NavLink'].includes(name)) return false;
  const b = tokens.map(bare);
  return b.some((t) => /^bg-/.test(t) && t !== 'bg-transparent') && b.some((t) => /^px-/.test(t));
};

const isHeroFile = (path) => /hero/i.test(path.split('/').pop() ?? '');

// ---------------------------------------------------------------------------
// K3b (2026-10-18): la línea de un dato, datos a mano y afirmaciones.
// ---------------------------------------------------------------------------

/**
 * Árbol JSX ligero: cada etiqueta con su padre, hijos y texto DIRECTO (el que
 * no está dentro de un hijo). El código entre llaves no cuenta como texto.
 */
export function jsxTree(src) {
  const opens = scanTags(src).map((t) => ({ ...t, kind: 'open' }));
  const closes = [...src.matchAll(/<\/([A-Za-z][\w.]*)\s*>/g)].map((m) => ({ name: m[1], start: m.index, end: m.index + m[0].length, kind: 'close' }));
  const events = [...opens, ...closes].sort((a, b) => a.start - b.start);
  const root = { name: '#root', attrs: '', start: 0, children: [], text: '', parent: null };
  const stack = [root];
  let last = 0;
  const addText = (node, raw) => {
    let t = raw;
    let prev;
    do { prev = t; t = t.replace(/\{[^{}]*\}/g, ' '); } while (t !== prev);
    if (/[{}]/.test(t)) return; // código, no texto
    node.text += ' ' + t;
  };
  for (const e of events) {
    if (e.start < last) continue; // dentro de los atributos de otra etiqueta
    addText(stack[stack.length - 1], src.slice(last, e.start));
    if (e.kind === 'close') {
      let i = stack.length - 1;
      while (i > 0 && stack[i].name !== e.name) i--;
      if (i > 0) stack.length = i;
    } else {
      const node = { name: e.name, attrs: e.attrs, start: e.start, children: [], text: '', parent: stack[stack.length - 1] };
      stack[stack.length - 1].children.push(node);
      if (!e.selfClosing) stack.push(node);
    }
    last = e.end;
  }
  return root;
}

const walk = (node, fn) => { fn(node); node.children.forEach((c) => walk(c, fn)); };
const hasLetters = (s) => /\p{L}/u.test(String(s ?? '').replace(/&\w+;/g, ' '));
const subtreeHas = (node, pred) => { let found = false; walk(node, (n) => { if (pred(n)) found = true; }); return found; };
const subtreeText = (node) => { let t = ''; walk(node, (n) => { t += ' ' + n.text; }); return t; };
const factFieldOf = (attrs) => /\bfield=["']([\w]+)["']/.exec(attrs)?.[1] ?? null;

/**
 * Un dato que puede ser "No aplica" sin <SiteFactBlock> alrededor, y un bloque
 * que deja algo afuera: texto en su misma línea, o una etiqueta hermana en un
 * contenedor chico ("Dirección" arriba del dato).
 */
function factBlockViolations(src) {
  const out = [];
  walk(jsxTree(src), (n) => {
    if (n.name === 'SiteFact') {
      const field = factFieldOf(n.attrs);
      if (!field || !BLOCK_FIELDS.includes(field)) return;
      let a = n.parent;
      while (a && a.name !== 'SiteFactBlock') a = a.parent;
      if (!a) out.push({ rule: 'fact-block', index: n.start, text: `<SiteFact field="${field}"> without <SiteFactBlock>` });
      // El marco del mapa va en SU bloque: sin dirección real se esconde entero (48516d06).
      else if (field === 'map' && factFieldOf(a.attrs) !== 'map') out.push({ rule: 'map-block', index: a.start, text: `<SiteFact field="map"> inside <SiteFactBlock field="${factFieldOf(a.attrs)}">` });
      return;
    }
    if (n.name !== 'SiteFactBlock' || !n.parent || n.parent.name === '#root') return;
    const p = n.parent;
    if (hasLetters(p.text)) {
      out.push({ rule: 'fact-block-loose', index: n.start, text: `text next to the block: "${p.text.replace(/\s+/g, ' ').trim().slice(0, 60)}"` });
      return;
    }
    if (p.children.length <= 3) {
      const label = p.children.find((c) => c !== n && c.name !== 'SiteFactBlock' &&
        !subtreeHas(c, (x) => x.name === 'SiteFact' || x.name === 'SiteFactBlock') && hasLetters(subtreeText(c)));
      if (label) out.push({ rule: 'fact-block-loose', index: n.start, text: `label outside the block: "${subtreeText(label).replace(/\s+/g, ' ').trim().slice(0, 60)}"` });
    }
  });
  return out;
}

const PHONE_LIT_RE = /(?<![\w#./-])\+?\(?\d[\d\s().-]{5,}\d(?![\w/-])/g;
const EMAIL_LIT_RE = /[\w.+-]+@[\w-]+\.[a-z]{2,}(?:\.[a-z]{2,})?/gi;
const STREET_LIT_RE = /\b(?:calle|av\.|avenida|blvd\.?|boulevard|calzada|street|avenue|ave\.)\s+[^\n,;]{2,40}?\s#?\d{1,5}\b/gi;
const COUNTRY_LIT_RE = /\b(m[eé]xico|espa[nñ]a|colombia|argentina|chile|per[uú]|estados unidos|ee\.?\s?uu\.?|usa|guatemala|costa rica|ecuador|venezuela|uruguay|paraguay|bolivia|honduras|el salvador|nicaragua|panam[aá]|cuba|rep[uú]blica dominicana|puerto rico|canad[aá])\b/gi;
const normLit = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
/** Lugares estructurales: donde una ciudad o un país escrito a mano es un dato, no prosa. */
const isStructuralFile = (path) => /(^|\/)(Footer|Contact\w*|Contacto\w*)\.(tsx|jsx)$/.test(path);

/** Datos de contacto escritos a mano: los de site.json (usa SiteFact) o inventados (nivel 1). */
function contactLiteralViolations(path, src, site) {
  const out = [];
  const phones = [site.phone, site.whatsapp].filter(Boolean).map((p) => p.replace(/\D/g, ''));
  const known = {
    email: [site.email].filter(Boolean).map(normLit),
    street: [site.address?.street].filter(Boolean).map(normLit),
    country: [site.address?.country].filter(Boolean).map(normLit),
  };
  const push = (inSite, index, value, what) => out.push({
    rule: inSite ? 'contact-literal' : 'invented-contact', index, text: `${what}: ${value}`,
  });
  for (const { text, index } of visibleTexts(src)) {
    for (const m of text.matchAll(PHONE_LIT_RE)) {
      const d = m[0].replace(/\D/g, '');
      if (d.length < 7 || d.length > 15) continue;
      push(phones.some((p) => p.endsWith(d.slice(-8)) || d.endsWith(p.slice(-8))), index, m[0].trim(), 'phone');
    }
    for (const m of text.matchAll(EMAIL_LIT_RE)) push(known.email.includes(normLit(m[0])), index, m[0], 'email');
    for (const m of text.matchAll(STREET_LIT_RE)) push(known.street.some((s) => s.includes(normLit(m[0])) || normLit(m[0]).includes(s)), index, m[0], 'street');
    // Ciudad y país sólo en una LÍNEA de datos (footer, línea de contacto); en un
    // párrafo ("visítanos en Guadalajara") son prosa legítima.
    if (isStructuralFile(path) && text.trim().split(/\s+/).length <= 5) {
      for (const m of text.matchAll(COUNTRY_LIT_RE)) push(known.country.includes(normLit(m[0])), index, m[0], 'country');
      const city = site.address?.city;
      if (city && normLit(text).split(/[\s,·|—–-]+/).join(' ').includes(normLit(city))) out.push({ rule: 'contact-literal', index, text: `city: ${city}` });
    }
  }
  return out;
}
const DRAFT_LABEL_RE = /^(\(?(borrador|draft|de ejemplo|ejemplo|example|sample|placeholder|por confirmar|to be confirmed)\)?)$/;
// Una nota corta que se declara de muestra ("* Catálogo de muestra — el panadero actualiza…", 8815b525).
const DRAFT_NOTE_RE = /\b(de muestra|de ejemplo|borrador|placeholder|lorem ipsum|sample (catalog|menu|products|content)|example (catalog|menu|products|content))\b/;
const isDraftLabel = (text) => {
  const t = normLit(text);
  return DRAFT_LABEL_RE.test(t) || (t.split(/\s+/).length <= 20 && DRAFT_NOTE_RE.test(t));
};
const isHeaderFile = (path) => /(^|\/)Header\.(tsx|jsx)$/.test(path);

/**
 * @param {Map<string,string>} files
 * @param {{ onlyPaths?: string[], plannedForms?: Record<string, string> }} [opts] sólo lo que tocó este pedido; formas de sección planeadas (4b-2b)
 * @returns {{ direction: string|null, violations: {rule:string,path:string,line:number,text:string,fix?:'auto',warn?:boolean}[] }}
 */
export function lintFiles(files, opts = {}) {
  const d = parseArtDirection(files.get('DESIGN.md') ?? '');
  if (!d) return { direction: null, violations: [] };
  const rules = d.spec.lint;
  const screenshots = new Set(clientPhotosWithRole(files.get('DESIGN.md') ?? '', 'screenshot').map((p) => p.url));
  const product = parseProductFacts(files.get('DESIGN.md') ?? '');
  const only = opts.onlyPaths ? new Set(opts.onlyPaths) : null;
  const v = [];
  const designMdText = files.get('DESIGN.md') ?? '';
  // Si la persona pidió un radio, no se le corrige a esquinas rectas.
  const radiusOverride = /^- radius:/m.test(designMdText);
  // 6D-4c-2a: marca > dirección. Si el negro o el blanco puro son colores REALES de la marca (están en su paleta), `pure-bw` no aplica.
  const brandPureBW = !!parseDesignPalette(designMdText)?.some((c) => /^-?[\d.]+\s+0%\s+(?:0|100)%$/.test(c.hsl));
  const add = (rule, path, src, index, text, extra = {}) =>
    v.push({ rule, path, line: lineOf(src, index), text: String(text).slice(0, 140), ...extra });
  // 6D-4b: la portada construida corresponde a la forma elegida. Heurística: cada desajuste queda en consola (esperada y detectada) para medir falsas detecciones.
  const expectedHero = parseHeroForm(designMdText);
  if (expectedHero) {
    for (const [path, src] of files) {
      if (!/^src\/components\/sections\/Hero\w*\.(tsx|jsx)$/.test(path) || (only && !only.has(path))) continue;
      const detected = detectHeroForm(src);
      if (detected && detected !== expectedHero) {
        console.warn(`[Portada] desajuste en ${path} · esperada ${expectedHero} · detectada ${detected}`);
        add('hero-form', path, src, 0, `expected ${expectedHero} · detected ${detected}`, { expected: expectedHero, detected });
      }
    }
  }
  // 6D-4b-2b: la forma con que el constructor MARCÓ cada sección coincide con la planeada. La marca es texto, no una heurística: sin marca solo se anota.
  for (const [path, planned] of Object.entries(opts.plannedForms ?? {})) {
    if (planned === 'free' || (only && !only.has(path))) continue;
    const src = files.get(path);
    if (typeof src !== 'string') continue;
    const mk = parseFormMarker(src);
    if (!mk) { console.warn(`[Formas] sin marca en ${path} (planeada ${planned})`); continue; }
    if (mk.valid === false || mk.form !== planned) {
      console.warn(`[Formas] desajuste en ${path} · planeada ${planned} · construida ${mk.form}${mk.valid === false ? ' (no está en la caja)' : ''}`);
      add('section-form', path, src, 0, `planned ${planned} · built ${mk.form}`, { expected: planned, detected: mk.form });
    }
  }
  // K3b: con site.json (proyectos desde K2) se revisan la línea de cada dato, los
  // datos a mano, las afirmaciones de nivel 1 y las secciones que se omiten.
  const site = GLOBAL_LINT.siteFacts ? parseSiteData(files.get(SITE_JSON)) : null;
  // K4: proyecto con catálogo (nace con src/data/catalog.ts).
  const catalogProject = files.has(CATALOG_TS);
  const productNames = catalogProject
    ? [...new Set([...(site?.products ?? []).map((p) => p.name), ...catalogNames(files.get(CATALOG_EXAMPLES) ?? '')]
      .map(normLit).filter((n) => n.length >= 5))]
    : [];
  if (site) {
    for (const s of contentSections(files)) {
      if (!OMITTED_KINDS.includes(s.kind) || site.content?.[s.kind]) continue;
      if (only && !only.has(s.file)) continue;
      const src = files.get(s.file) ?? '';
      const single = (src.match(/<section(?=[\s>])/g) ?? []).length === 1;
      add('invented-section', s.file, src, src.search(/<section(?=[\s>])/), `${s.kind}: "${s.label}"`, single ? { fix: 'auto' } : {});
    }
    // K3c: un catálogo de ejemplo (sin productos del usuario) tiene 4 productos como máximo.
    if (!site.content?.catalog) {
      for (const data of new Set(contentSections(files).filter((s) => s.kind === 'catalog' && s.data).map((s) => s.data))) {
        if (only && !only.has(data)) continue;
        const n = catalogItemCount(files.get(data));
        if (n !== null && n > DRAFT_CATALOG_MAX) add('draft-catalog-size', data, files.get(data), 0, `${n} example products (max ${DRAFT_CATALOG_MAX})`, { fix: 'auto' });
      }
    }
    const html = files.get('index.html');
    if (html && (!only || only.has('index.html'))) {
      for (const m of html.matchAll(/<meta[^>]+content="([^"]*)"/g)) {
        for (const c of unstatedClaims(m[1], site.stated)) add('unrequested-claim', 'index.html', html, m.index, `"${c.match}" (${c.label.en})`);
      }
    }
  }

  // R1 (2026-10-28): Inter y Space Grotesk se prohíben como elección de Wyrd; si la marca las nombra (ficha de DESIGN.md), se respetan.
  const designMd = files.get('DESIGN.md') ?? '';
  const forbiddenFonts = GLOBAL_LINT.forbiddenFonts.filter((f) => !new RegExp(`(\\*\\*(Headings|Body|Labels[^*]*):\\*\\*|fonts:)[^\\n]*\\b${f}\\b`, 'i').test(designMd));

  for (const [path, raw] of files) {
    if (only && !only.has(path)) continue;
    if (typeof raw !== 'string') continue;
    // Letras prohibidas: index.html, CSS, config de Tailwind y código.
    if (path === 'index.html' || path.endsWith('.css') || /^tailwind\.config\./.test(path) || (path.startsWith('src/') && CODE_RE.test(path))) {
      if (!SKIP_RE.test(path) && forbiddenFonts.length > 0) {
        const fontRe = new RegExp(`family=(${forbiddenFonts.map((f) => f.replace(/ /g, '\\+')).join('|')})\\b|` +
          `(font-family|fontFamily)[^;\\n]{0,160}?\\b(${forbiddenFonts.join('|')})\\b|font-\\['(${forbiddenFonts.join('|')})`, 'g');
        for (const m of raw.matchAll(fontRe)) add('fonts', path, raw, m.index, m[0]);
      }
    }
    if (path.endsWith('.css') && path.startsWith('src/') && !SKIP_RE.test(path) && GLOBAL_LINT.handColors) {
      // Colores a mano en reglas CSS (no en declaraciones de variables).
      raw.split('\n').forEach((l, i) => {
        if (/^\s*--/.test(l) || !/:/.test(l)) return;
        if (HAND_COLOR_RE.test(l) && !((rules.pureBW || brandPureBW) && PURE_HEX_RE.test(l) && !HAND_COLOR_RE.test(l.replace(PURE_HEX_RE, '')))) {
          v.push({ rule: 'hand-color', path, line: i + 1, text: l.trim().slice(0, 140) });
        }
      });
    }
    if (!path.startsWith('src/') || !CODE_RE.test(path) || SKIP_RE.test(path)) continue;
    const src = blankComments(raw);
    const brandArt = BRAND_ART_RE.test(path);

    if (GLOBAL_LINT.emojis) {
      for (const m of src.matchAll(/\p{Emoji_Presentation}/gu)) add('emoji', path, src, m.index, m[0]);
    }
    if (GLOBAL_LINT.siteFacts) {
      const pend = PENDING_LITERAL_RE.exec(src);
      if (pend) add('pending-literal', path, src, pend.index, pend[0]);
      const fake = FAKE_CONTACT_RE.exec(src);
      if (fake) add('fake-contact', path, src, fake.index, fake[0]);
      if (files.has('src/components/SiteFact.tsx')) {
        const link = CONTACT_LINK_RE.exec(src);
        if (link) add('contact-link', path, src, link.index, src.slice(link.index, link.index + 40));
      }
      if (site) {
        for (const x of factBlockViolations(src)) add(x.rule, path, src, x.index, x.text);
        if (duplicateCity(src)) add('duplicate-city', path, src, src.search(/<SiteFact(Block)?\s+field=["']city["']/), 'city next to an address that already includes it', { fix: 'auto' });
        for (const x of contactLiteralViolations(path, src, site)) add(x.rule, path, src, x.index, x.text);
        const seen = new Set();
        for (const { text, index } of visibleTexts(src)) {
          // K3d: "borrador" lo marca Wyrd en la vista previa; escrito en el sitio se publica.
          if (isDraftLabel(text)) add('draft-label', path, src, index, `"${text.trim()}"`);
          for (const c of unstatedClaims(text, site.stated)) {
            if (seen.has(`${c.key}|${index}`)) continue;
            seen.add(`${c.key}|${index}`);
            add('unrequested-claim', path, src, index, `"${c.match}" (${c.label.en}) in: "${text.replace(/\s+/g, ' ').slice(0, 80)}"`);
          }
        }
      }
    }
    for (const x of gridLayoutViolations(src, d.spec.grids)) add('grid-layout', path, src, x.index, x.text, { fix: 'auto' });
    for (const x of gridSpanViolations(src)) add('grid-spans', path, src, x.index, x.text);
    for (const x of cardUnevenViolations(src)) add('card-uneven', path, src, x.index, x.text);
    if (catalogProject) {
      for (const x of catalogSourceViolations(path, src)) add('catalog-source', path, src, x.index, x.text);
      for (const x of productLiteralViolations(path, src, productNames)) add('product-literal', path, src, x.index, x.text);
    }
    if (isHeaderFile(path) && GLOBAL_LINT.headerTop && !/--header-h/.test(src)) {
      add('header-height', path, src, 0, 'Header without h-[var(--header-h)]');
    }

    // Formulario que finge enviar: un <form> que pide datos de contacto (correo,
    // teléfono o mensaje) y no los guarda en ningún lado. Un buscador o un
    // filtro no piden correo: no cuentan.
    if (GLOBAL_LINT.fakeForms && /\bonSubmit=/.test(src) &&
        /type=["']email["']|type=["']tel["']|<textarea\b|name=["'](email|correo|phone|telefono|message|mensaje)["']/.test(src) &&
        !/\bsupabase\b|fetch\(|functions\.invoke|\.insert\(|\.rpc\(|action=["'](https?|mailto):/.test(src)) {
      add('fake-form', path, src, src.search(/\bonSubmit=/), 'form that collects contact data and saves nothing');
    }

    let drawn = 0;
    for (const tag of scanTags(src)) {
      const tokens = classTokens(tag.attrs);
      const b = tokens.map(bare);
      const style = attrSegment(tag.attrs, 'style')?.text ?? '';

      if (isButtonLike(tag.name, tokens)) {
        const text = innerText(src, tag);
        if (tokens.some((t) => ROUNDED_RE.test(t) && !RADIUS_VAR_RE.test(t))) {
          add('button-radius', path, src, tag.start, `<${tag.name} … ${tokens.filter((t) => ROUNDED_RE.test(t)).join(' ')}>`,
            { fix: 'auto', icon: isIconButton(tokens, text), component: tag.name === 'Button' });
        }
        if (/borderRadius/.test(style)) add('button-radius', path, src, tag.start, `<${tag.name} style={{ borderRadius }}>`);
      }
      // 6D-4c-2c: la letra manuscrita (font-mono en «Hecha a mano») es solo de acento: nunca titular ni párrafo.
      if (rules.accentOnly && /^(?:h[1-3]|p)$/.test(tag.name) && b.includes('font-mono')) add('accent-font', path, src, tag.start, `<${tag.name} font-mono>`);
      // …y sin dibujos que la IA invente: un <svg> inline con trazados largos (no logos ni íconos de la marca) es un garabato.
      if (rules.noDrawings && tag.name === 'svg' && !brandArt && !/logo|icon/i.test(path + tag.attrs)) {
        const body = src.slice(tag.start, Math.max(src.indexOf('</svg>', tag.start), tag.start));
        if (/<path\b[^>]*\sd=["'][^"']{150,}/.test(body) || (body.match(/<path\b/g) ?? []).length >= 3) add('invented-drawing', path, src, tag.start, 'inline <svg> drawing');
      }
      if (!rules.shadows) {
        const s = b.find((t) => /^(shadow|drop-shadow)(-|$)/.test(t) && !/-none$/.test(t));
        if (s) add('shadows', path, src, tag.start, s);
        if (/boxShadow/.test(style)) add('shadows', path, src, tag.start, 'style boxShadow');
      }
      if (!rules.gradients) {
        const g = b.find((t) => /^bg-(gradient|linear|radial|conic)-/.test(t));
        if (g) add('gradients', path, src, tag.start, g);
        if (/(linear|radial|conic)-gradient\(/.test(style)) add('gradients', path, src, tag.start, 'style gradient');
      }
      if (!rules.centeredHeadings && /^h[12]$/.test(tag.name) && b.includes('text-center')) {
        add('centered-heading', path, src, tag.start, `<${tag.name} text-center>`);
      }
      if (rules.rounded === false && !radiusOverride && !isButtonLike(tag.name, tokens)) {
        const r = b.find((t) => /^rounded-(?:sm|md|lg|xl|2xl|3xl|\[)/.test(t) && !/var\(--radius/.test(t));
        if (r) add('rounded', path, src, tag.start, r);
      }
      if (GLOBAL_LINT.paletteClasses) {
        const p = b.find((t) => PALETTE_RE.test(t));
        if (p) add('palette-class', path, src, tag.start, p);
      }
      if (!rules.pureBW && !brandPureBW) {
        const bw = b.find((t) => PURE_BW_RE.test(t));
        if (bw) add('pure-bw', path, src, tag.start, bw);
        if (PURE_HEX_RE.test(style) || tokens.some((t) => t.includes('[') && PURE_HEX_RE.test(t))) add('pure-bw', path, src, tag.start, '#fff/#000');
      }
      if (GLOBAL_LINT.handColors && !brandArt && tag.name !== 'svg' && tag.name !== 'path') {
        const strip = (s) => ((rules.pureBW || brandPureBW) ? s.replace(PURE_HEX_RE, '') : s);
        const arb = tokens.find((t) => t.includes('[') && HAND_COLOR_RE.test(strip(t)));
        if (arb) add('hand-color', path, src, tag.start, arb);
        else if (/\b(color|background|backgroundColor|borderColor|fill|stroke)\s*:/.test(style) && HAND_COLOR_RE.test(strip(style))) {
          add('hand-color', path, src, tag.start, style.replace(/\s+/g, ' '));
        }
      }
      if (GLOBAL_LINT.headerTop && isHeroFile(path) && (b.includes('absolute') || b.includes('fixed')) && !b.includes('inset-0')) {
        const top = tokens.find((t) => /^(?:[\w-]+:)*top-(?!0$|auto$|full$|1\/2$)/.test(t));
        if (top && !/--header-h/.test(top)) add('header-top', path, src, tag.start, top);
      }
      // MonoLabel pone sus corchetes: dentro de su texto sobran ([ [ SCROLL ] ]).
      // El kit 1.1.0 ya los quita al pintar: sólo aviso. Y nunca un indicador de scroll.
      if (GLOBAL_LINT.siteFacts && tag.name === 'MonoLabel' && !tag.selfClosing) {
        const text = innerText(src, tag).trim();
        if (/^\[|\]$/.test(text)) add('mono-brackets', path, src, tag.start, text, { warn: true });
      }
      // Indicador de scroll (2026-10-16, Pan de Casa): se reconoce por CÓMO está
      // hecho, no por lo que dice — algo que rebota sin fin, una flecha/chevron
      // hacia abajo en el hero, o el texto "scroll"/"desliza". El enlace a la
      // sección puede quedarse: sobra el indicador.
      if (GLOBAL_LINT.noScrollHint) {
        const bounce = isHeroFile(path) && (b.includes('animate-bounce') ||
          (/repeat\s*:\s*Infinity/.test(tag.attrs) && /\by\s*:\s*\[/.test(tag.attrs)));
        const heroArrow = isHeroFile(path) && (DOWN_ICONS.has(tag.name) ||
          (tag.name === 'polyline' && DOWN_POLYLINES.test(tag.attrs)) ||
          (tag.name === 'path' && DOWN_PATHS.test(tag.attrs)));
        const hintText = isHeroFile(path) && !tag.selfClosing && /^(MonoLabel|span|p|a|div|small|motion\.\w+)$/.test(tag.name) &&
          SCROLL_WORD_RE.test(innerText(src, tag).replace(/<[^>]+>/g, ' '));
        if (bounce || heroArrow || hintText) {
          add('scroll-hint', path, src, tag.start, bounce ? 'infinite bounce' : heroArrow ? `${tag.name} (down arrow)` : innerText(src, tag).trim());
        }
      }
      if (GLOBAL_LINT.photoVeil && isHeroFile(path) && tag.name === 'BrandPhoto' &&
          (b.includes('absolute') || b.includes('inset-0') || b.includes('fixed') ||
            (b.includes('w-full') && b.includes('h-full') && /absolute inset-0|inset-0 absolute/.test(src))) &&
          !/\bveil=/.test(tag.attrs)) {
        add('photo-veil', path, src, tag.start, '<BrandPhoto> behind hero text without veil');
      }
      // Fotos (objetos visuales): toda foto pasa por BrandPhoto; logos e íconos no.
      if (GLOBAL_LINT.photoTreatment && tag.name === 'img' && !brandArt && !/logo|icon|favicon/i.test(tag.attrs)) {
        add('photo-treatment', path, src, tag.start, '<img> without BrandPhoto');
      }
      // DeviceFrame: sólo una captura del cliente, nunca contenido dentro.
      if (GLOBAL_LINT.deviceFrameScreenshots && tag.name === 'DeviceFrame') {
        const srcLit = /\bsrc=(?:"([^"]+)"|'([^']+)'|\{\s*["'`]([^"'`]+)["'`]\s*\})/.exec(tag.attrs);
        const url = srcLit?.[1] ?? srcLit?.[2] ?? srcLit?.[3];
        if (url && !screenshots.has(url)) add('device-frame-src', path, src, tag.start, url);
        if (!tag.selfClosing && innerText(src, tag).trim()) add('device-frame-src', path, src, tag.start, 'DeviceFrame with children');
      }
      // Escenas: viven dentro de su sección (sticky), nunca en una capa fija que tapa lo que sigue.
      if (GLOBAL_LINT.sceneFixedLayer && isHeroFile(path) && b.includes('fixed') && (b.includes('inset-0') || b.includes('inset-x-0'))) {
        add('scene-fixed', path, src, tag.start, 'fixed full-screen layer in the hero');
      }
      // Ilustración de producto y avisos: estilizados, sin datos que parezcan reales.
      if (GLOBAL_LINT.simulatedData && (tag.name === 'ProductIllustration' || tag.name === 'Notice')) {
        const m = SIMULATED_RE.exec(tag.attrs + ' ' + innerText(src, tag));
        const digits = [...tag.attrs.matchAll(TEXT_PROPS_RE)].map((x) => x[1] ?? x[2] ?? x[3] ?? '')
          .concat(innerText(src, tag)).find((t) => /\d/.test(t));
        if (m) add('simulated-data', path, src, tag.start, m[0]);
        else if (digits) add('simulated-data', path, src, tag.start, digits.trim());
      }
      // Fotos apagadas: la foto se ve (R-A); el oscurecimiento lo pone el tema.
      if (GLOBAL_LINT.fadedPhotos && (tag.name === 'BrandPhoto' || (tag.name === 'img' && !brandArt))) {
        const f = tokens.find((t) => fadedClass(bare(t)));
        if (f) add('photo-faded', path, src, tag.start, f, { fix: 'auto' });
        else if (/\bopacity\s*:\s*['"]?0?\.[0-4]/.test(style)) add('photo-faded', path, src, tag.start, 'style opacity');
      }
      // Primera pantalla: nada dentro del hero más alto que una pantalla de laptop.
      if (GLOBAL_LINT.heroFit && isHeroFile(path) && !['section', 'ScrollScenes'].includes(tag.name)) {
        const t = tokens.find((x) => tallClass(bare(x)));
        const px = /\b(?:height|minHeight)\s*:\s*['"]?(\d+)(?:px)?['"]?/.exec(style);
        if (t) add('hero-fit', path, src, tag.start, t);
        else if (px && Number(px[1]) >= TALL_PX) add('hero-fit', path, src, tag.start, `style ${px[0]}`);
      }
      // Sólo funciones que el cliente nombró, y sólo si el producto es digital.
      if (GLOBAL_LINT.illustrationFeatures && tag.name === 'ProductIllustration') {
        const piece = /\bpiece=["']([a-z]+)["']/.exec(tag.attrs)?.[1];
        const need = piece ? ILLUSTRATION_FEATURE[piece] : null;
        if (!product.digital || (need && !product.features.includes(need))) {
          add('illustration-feature', path, src, tag.start, `piece=${piece ?? '?'} · cliente: ${product.digital ? product.features.join(', ') || 'sin funciones' : 'no es producto digital'}`);
        }
      }
      // Cajitas: div vacío con ancho y alto fijos y color (sólo aviso).
      if (tag.name === 'div' && (tag.selfClosing || !innerText(src, tag).trim()) &&
          b.some((t) => /^w-(\d|\[)/.test(t)) && b.some((t) => /^h-(\d|\[)/.test(t)) &&
          (b.some((t) => /^bg-/.test(t)) || /background/.test(style))) drawn++;
    }
    if (drawn >= 6 || (/Array\.from\(\{\s*length:/.test(src) && /%\s*2\s*===\s*0/.test(src) && /background/.test(src))) {
      add('div-drawing', path, src, 0, `${drawn} fixed-size empty colored divs`, { warn: true });
    }
  }
  for (const x of darkBlockViolations(files, designMdText, only)) v.push(x);
  for (const x of leadFormViolations(files, designMdText, only)) v.push(x);
  // 6E · E-C: el bloque que se repite sale de los datos que escribió Wyrd, no de texto reescrito a mano.
  for (const x of blockViolations(files, designMdText)) if (!only || only.has(x.path)) v.push({ ...x, line: 1 });
  return { direction: `${d.id}@${d.version}`, violations: v };
}

// ---------------------------------------------------------------------------
// 6E · E-B: en un sitio CLARO, como máximo 2 bloques oscuros (el pie y una sección de énfasis). Priority salió con todo navy.
// Un bloque oscuro = <section>/<footer> cuyo fondo es el color principal (si es oscuro), el texto o el negro, sin transparencia fuerte.
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// 6E · E-A: en un sitio cuya función es lead_form, el formulario es funcion/LeadForm: un <form> escrito a mano (o un <select>) va a reparación.
// Solo las páginas públicas (el panel de admin y la zona de clientes tienen sus propios formularios).
// ---------------------------------------------------------------------------
const PUBLIC_CODE_RE = /^src\/(components\/(?!ui\/)|pages\/[^/]+\.(tsx|jsx)$)/;
function leadFormViolations(files, designMd, only) {
  if (functionKindOf(designMd) !== 'lead_form') return [];
  const out = [];
  for (const [path, src] of files) {
    if (typeof src !== 'string' || !PUBLIC_CODE_RE.test(path) || !/\.(tsx|jsx)$/.test(path) || SKIP_RE.test(path) || (only && !only.has(path))) continue;
    for (const tag of scanTags(blankComments(src))) {
      if (tag.name === 'form') out.push({ rule: 'lead-form-handmade', path, line: lineOf(src, tag.start), text: '<form> written by hand in a lead_form site' });
      else if (tag.name === 'select') out.push({ rule: 'lead-select', path, line: lineOf(src, tag.start), text: '<select> in a lead_form site' });
    }
  }
  return out;
}

export const MAX_DARK_BLOCKS = 2;
const DARK_ALWAYS = /^bg-(foreground|brand-fg|black)(\/(\d+))?$|^bg-\[hsl\(var\(--(foreground|brand-fg)\)(?:\/([\d.]+))?\)\]$/;
const DARK_IF_PRIMARY_DARK = /^bg-(primary|brand-primary)(\/(\d+))?$|^bg-\[hsl\(var\(--(primary|brand-primary)\)(?:\/([\d.]+))?\)\]$/;
function isDarkSurface(token, primaryDark) {
  const t = bare(token);
  const m = DARK_ALWAYS.exec(t) ?? (primaryDark ? DARK_IF_PRIMARY_DARK.exec(t) : null);
  if (!m) return false;
  const raw = m[3] ?? m[5];
  if (raw === undefined) return true;
  const alpha = Number(raw) > 1 ? Number(raw) / 100 : Number(raw);
  return alpha >= 0.6;
}
/** Los bloques oscuros de un sitio claro (sección o pie), en orden de archivo. */
export function darkBlocks(files, designMd) {
  if (isDarkDesign(designMd)) return [];
  const primary = parseDesignPalette(designMd)?.find((c) => c.var === '--brand-primary')?.hsl;
  const primaryL = Number(String(primary ?? '').split(/\s+/)[2]?.replace('%', ''));
  const primaryDark = Number.isFinite(primaryL) && primaryL < 35;
  const found = [];
  for (const [path, src] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (typeof src !== 'string' || !SECTION_CODE_RE.test(path) || SKIP_RE.test(path)) continue;
    for (const tag of scanTags(blankComments(src))) {
      if (tag.name !== 'section' && tag.name !== 'footer') continue;
      if (classTokens(tag.attrs).some((t) => isDarkSurface(t, primaryDark))) found.push({ path, src, index: tag.start });
    }
  }
  return found;
}
function darkBlockViolations(files, designMd, only) {
  const blocks = darkBlocks(files, designMd);
  return blocks.slice(MAX_DARK_BLOCKS)
    .filter((b) => !only || only.has(b.path))
    .map((b) => ({ rule: 'dark-blocks', path: b.path, line: lineOf(b.src, b.index), text: `${blocks.length} dark blocks in a light site (max ${MAX_DARK_BLOCKS})` }));
}

/** Conteo por regla. */
export const lintCounts = (violations) =>
  violations.reduce((acc, x) => ({ ...acc, [x.rule]: (acc[x.rule] ?? 0) + 1 }), {});

/**
 * Arreglo sin IA de los radios de botón: en <Button> se quita el rounded-*
 * (el componente toma var(--radius-button)); en <button> y enlaces-botón se
 * cambia por la variable (de ícono si es botón de ícono).
 */
/**
 * 2026-10-19 (Samuel): clases de la paleta genérica (gray-100, blue-600…) → las de la
 * marca, sin IA (src/utils/paletteMap.js). En una dirección oscura los grises se invierten.
 * Sin onlyPaths: todo el proyecto (al apagar la paleta en el tema, nada pierde color).
 */
export function autoFixPalette(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const dark = isDarkDesign(files.get('DESIGN.md') ?? '');
  const out = new Map(files);
  const paths = [];
  let fixed = 0;
  for (const [path, src] of files) {
    if (only && !only.has(path)) continue;
    if (typeof src !== 'string' || !path.startsWith('src/') || !CODE_RE.test(path) || SKIP_RE.test(path)) continue;
    const m = mapPaletteClasses(src, { dark });
    if (m.count === 0) continue;
    out.set(path, m.text);
    paths.push(path);
    fixed += m.count;
  }
  return { files: out, fixed, paths };
}

export function autoFixButtons(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = new Map(files);
  let fixed = 0;
  for (const [path, src] of files) {
    if (only && !only.has(path)) continue;
    if (!path.startsWith('src/') || !CODE_RE.test(path) || SKIP_RE.test(path)) continue;
    let text = src;
    const tags = scanTags(blankComments(src)).reverse(); // de atrás hacia adelante: las posiciones no se mueven
    for (const tag of tags) {
      const tokens = classTokens(tag.attrs);
      if (!isButtonLike(tag.name, tokens)) continue;
      if (!tokens.some((t) => ROUNDED_RE.test(t) && !RADIUS_VAR_RE.test(t))) continue;
      const seg = attrSegment(tag.attrs, 'className');
      if (!seg) continue;
      const icon = isIconButton(tokens, innerText(src, tag));
      const replacement = tag.name === 'Button' ? '' : `rounded-[var(${icon ? '--radius-icon-button' : '--radius-button'})]`;
      let placed = false;
      const newSeg = seg.text.replace(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g, (whole, q, body) => {
        const parts = body.split(/(\s+)/);
        const kept = parts.map((p) => {
          if (!ROUNDED_RE.test(p) || RADIUS_VAR_RE.test(p)) return p;
          if (!placed && replacement) { placed = true; return replacement; }
          return '';
        }).join('').replace(/\s{2,}/g, ' ').trim();
        return `${q}${kept}${q}`;
      });
      if (newSeg === seg.text) continue;
      const attrsStart = tag.start + 1 + tag.name.length;
      const absFrom = attrsStart + seg.from + `className=`.length;
      text = text.slice(0, absFrom) + newSeg + text.slice(absFrom + seg.text.length);
      fixed++;
    }
    if (text !== src) out.set(path, text);
  }
  return { files: out, fixed };
}

/** Arreglo sin IA (K3c): el catálogo de ejemplo se queda con sus primeros 4 productos. */
export function autoFixDraftCatalog(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = new Map(files);
  let fixed = 0;
  const site = parseSiteData(files.get(SITE_JSON));
  if (!site || site.content?.catalog) return { files: out, fixed };
  for (const data of new Set(contentSections(files).filter((s) => s.kind === 'catalog' && s.data).map((s) => s.data))) {
    if (only && !only.has(data)) continue;
    const src = files.get(data);
    const next = truncateCatalog(src, DRAFT_CATALOG_MAX);
    if (next !== src) { out.set(data, next); fixed++; }
  }
  return { files: out, fixed };
}

const ADDRESS_FACT_RE = /<SiteFact\s+field=["']address["']/;
const CITY_BLOCK_RE = /[ \t]*<SiteFactBlock\s+field=["']city["']\s*>((?:(?!<SiteFactBlock)[\s\S])*?)<\/SiteFactBlock>[ \t]*\n?/g;
const CITY_FACT_RE = /[ \t]*<SiteFact\s+field=["']city["'][^>]*\/>[ \t]*\n?/g;

/** K3d: ¿el archivo pinta la ciudad aparte de una dirección que ya la incluye? */
function duplicateCity(src) {
  return ADDRESS_FACT_RE.test(src) && /<SiteFact(Block)?\s+field=["']city["']/.test(src);
}

// ---------------------------------------------------------------------------
// Galería y rejilla de tarjetas (2026-10-18, bloque GALERÍA): la forma la decide
// la dirección (`grids` en el catálogo), no la IA.
// ---------------------------------------------------------------------------

/** <Gallery> con otra forma que la de la dirección, o <CardGrid feature> donde la dirección no lo permite. */
function gridLayoutViolations(src, grids) {
  const out = [];
  if (!grids) return out;
  for (const tag of scanTags(src)) {
    if (tag.name === 'Gallery') {
      const m = /\blayout=["'](\w+)["']/.exec(tag.attrs);
      if (m?.[1] !== grids.gallery) out.push({ index: tag.start, text: `<Gallery layout="${m?.[1] ?? '—'}"> (this art direction: "${grids.gallery}")` });
    } else if (tag.name === 'CardGrid' && !grids.feature && /(^|\s)feature(?=[\s=/]|$)/.test(tag.attrs)) {
      out.push({ index: tag.start, text: '<CardGrid feature> (this art direction keeps equal cards)' });
    }
  }
  return out;
}

const CARD_GRID_RE = /^(?:[\w-]+:)*grid-cols-[234]$/;
const SPAN_RE = /^(?:[\w-]+:)*(?:col|row)-span-[2-4]$/;

/**
 * Una cuadrícula de TARJETAS (2–4 columnas, 3+ hijos o un .map) con tamaños
 * mezclados escritos a mano: así salían los huecos. Las maquetas de 12
 * columnas (editorial 5/7) y las de 2 hijos no cuentan.
 */
function gridSpanViolations(src) {
  const out = [];
  walk(jsxTree(src), (n) => {
    if (!n.attrs || !classTokens(n.attrs).some((t) => CARD_GRID_RE.test(t))) return;
    const body = src.slice(n.start, n.start + 4000);
    if (n.children.length < 3 && !/\.map\(/.test(body)) return;
    let mixed = false;
    const look = (c, depth) => {
      if (mixed || depth > 2) return;
      if (c.attrs && classTokens(c.attrs).some((t) => SPAN_RE.test(t))) { mixed = true; return; }
      c.children.forEach((x) => look(x, depth + 1));
    };
    n.children.forEach((c) => look(c, 1));
    if (mixed) out.push({ index: n.start, text: 'card grid with col-span/row-span written by hand' });
  });
  return out;
}

// Tamaño según la posición dentro de <CardGrid> (8815b525 → 2f3c7b2e: la IA fingió
// una destacada con `index === 0 ? 'aspect-[4/3]' : 'aspect-[3/2]'`; fotos de alto
// distinto en la misma fila y un hueco abajo).
// Clases de TAMAÑO o proporción: lo que hace que una tarjeta o foto mida distinto.
const SIZE_TOKEN = String.raw`(?:aspect-|\bh-\[|\bh-\d|\bh-full|min-h-|max-h-|row-span|col-span|\bw-\[|\bw-\d|basis-|text-[2-6]xl)`;
const unevenRe = (idx) => new RegExp(String.raw`\b${idx}\s*(?:%\s*\d+\s*)?(?:===|==|!==|<=?|>=?)\s*\d+\s*\?[^:;]{0,160}?` + SIZE_TOKEN);

/**
 * Tarjetas o fotos de una lista que cambian de tamaño según su POSICIÓN
 * (2f3c7b2e: `index === 0 ? 'aspect-[4/3]' : 'aspect-[3/2]'`). Samuel: la misma
 * trampa en CUALQUIER `.map` que pinte tarjetas o fotos, no sólo dentro de
 * <CardGrid> (si no, la IA lo hace con un div de rejilla propio y se escapa).
 */
function cardUnevenViolations(src) {
  const out = [];
  const MAP_RE = /\.map\(\s*\(\s*[\w{}\s,]+?,\s*(\w+)\s*\)\s*=>/g;
  for (const m of src.matchAll(MAP_RE)) {
    const idx = m[1];
    const body = src.slice(m.index, m.index + 2500);
    // Sólo listas que pintan tarjetas o fotos.
    if (!/<(article|li|figure|BrandPhoto|img|Card\w*|div)\b/.test(body)) continue;
    const u = unevenRe(idx).exec(body);
    if (u) out.push({ index: m.index + u.index, text: body.slice(u.index, u.index + 110).replace(/\s+/g, ' ') });
  }
  return out;
}

// ---------------------------------------------------------------------------
// K4 (2026-10-18): los productos salen SÓLO de useCatalog() (@/data/catalog).
// ---------------------------------------------------------------------------

const PRODUCT_IMPORT_RE = /from\s+['"](?:@\/|\.{1,2}\/)+(?:data\/)?(catalog\.examples|products|productos|menu|catalogo)['"]/;
const SECTION_CODE_RE = /^src\/(components|pages|sections)\/.*\.(tsx|jsx)$/;

/** Una sección que importa productos de otro lado o los escribe ella misma. */
function catalogSourceViolations(path, src) {
  const out = [];
  if (!SECTION_CODE_RE.test(path)) return out;
  const imp = PRODUCT_IMPORT_RE.exec(src);
  if (imp) out.push({ index: imp.index, text: `products imported from "${imp[1]}" instead of useCatalog()` });
  // Una lista de productos escrita en la sección: 2+ objetos con nombre Y precio o foto
  // (2026-10-18, Samuel). Nombre + descripción es una lista de pasos o valores, no un catálogo.
  for (const m of src.matchAll(/(?:const|let)\s+\w+\s*(?::[^=]+)?=\s*\[/g)) {
    const body = arrayBody(src, m.index + m[0].length - 1);
    const names = (body.match(/\b(name|nombre)\s*:\s*['"`]/g) ?? []).length;
    const details = (body.match(/\b(price|precio|photo|foto|image|imagen|img)\s*:\s*['"`\d{]/g) ?? []).length;
    if (names >= 2 && details >= 2) { out.push({ index: m.index, text: 'a product list written inside the section' }); break; }
  }
  return out;
}

/** El texto de un arreglo literal desde su "[" hasta el "]" que lo cierra (máx. 3000). */
function arrayBody(src, open) {
  let depth = 0;
  const end = Math.min(src.length, open + 3000);
  for (let i = open; i < end; i++) {
    if (src[i] === '[') depth++;
    else if (src[i] === ']' && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open, end);
}

/** Nombres de producto (del negocio o de ejemplo) escritos a mano en una sección. */
function productLiteralViolations(path, src, names) {
  const out = [];
  if (!SECTION_CODE_RE.test(path) || names.length === 0) return out;
  for (const { text, index } of visibleTexts(src)) {
    const t = normLit(text);
    if (t.split(/\s+/).length > 8) continue; // prosa: contar la historia puede nombrar un pan
    const hit = names.find((n) => (` ${t} `).includes(` ${n} `));
    if (hit) out.push({ index, text: `"${text.trim().slice(0, 60)}" (product "${hit}")` });
  }
  return out;
}

/** Arreglo sin IA: la forma de la Galería y la tarjeta destacada según la dirección. */
export function autoFixGridLayout(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = new Map(files);
  let fixed = 0;
  const d = parseArtDirection(files.get('DESIGN.md') ?? '');
  const grids = d?.spec.grids;
  if (!grids) return { files: out, fixed };
  for (const [path, src] of files) {
    if (only && !only.has(path)) continue;
    if (!path.startsWith('src/') || !CODE_RE.test(path) || SKIP_RE.test(path) || typeof src !== 'string') continue;
    if (!/<(Gallery|CardGrid)[\s/>]/.test(src)) continue;
    let text = src;
    for (const tag of scanTags(src).reverse()) {
      const from = tag.start + 1 + tag.name.length;
      let attrs = tag.attrs;
      if (tag.name === 'Gallery') {
        const m = /\blayout=["'](\w+)["']/.exec(attrs);
        if (m?.[1] === grids.gallery) continue;
        attrs = ` layout="${grids.gallery}"` + attrs.replace(/\s*\blayout=(["'])\w+\1/, '');
      } else if (tag.name === 'CardGrid' && !grids.feature && /(^|\s)feature(?=[\s=/]|$)/.test(attrs)) {
        attrs = attrs.replace(/\s*\bfeature(=\{(true|false)\})?(?=[\s/]|$)/, '');
      } else continue;
      text = text.slice(0, from) + attrs + text.slice(from + tag.attrs.length);
      fixed++;
    }
    if (text !== src) out.set(path, text);
  }
  return { files: out, fixed };
}

/**
 * Arreglo sin IA (2026-10-18, 48516d06): el mapa con su marco dentro de
 * <SiteFactBlock field="address"> pintaba una caja vacía sin dirección real. Si
 * ese bloque no envuelve ningún otro dato, pasa a ser field="map".
 */
export function autoFixMapBlock(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = new Map(files);
  let fixed = 0;
  for (const [path, src] of files) {
    if (only && !only.has(path)) continue;
    if (!path.startsWith('src/') || !CODE_RE.test(path) || SKIP_RE.test(path) || typeof src !== 'string') continue;
    if (!/<SiteFact\s+field=["']map["']/.test(src)) continue;
    const starts = [];
    walk(jsxTree(blankComments(src)), (n) => {
      if (n.name !== 'SiteFact' || factFieldOf(n.attrs) !== 'map') return;
      let a = n.parent;
      while (a && a.name !== 'SiteFactBlock') a = a.parent;
      if (!a || factFieldOf(a.attrs) === 'map') return;
      const others = subtreeHas(a, (x) => (x.name === 'SiteFact' || x.name === 'SiteFactBlock') && x !== a && factFieldOf(x.attrs) !== 'map');
      if (!others) starts.push(a.start);
    });
    let text = src;
    for (const start of starts.sort((x, y) => y - x)) {
      const tagEnd = text.indexOf('>', start);
      const tag = text.slice(start, tagEnd);
      text = text.slice(0, start) + tag.replace(/field=(["'])\w+\1/, 'field="map"') + text.slice(tagEnd);
    }
    if (text !== src) { out.set(path, text); fixed += starts.length; }
  }
  return { files: out, fixed };
}

/**
 * Arreglo sin IA (K3d, Pan de Casa dd2205b3): `<SiteFact field="address">` ya
 * trae ciudad y país ("[Tu dirección], Puebla"); la ciudad aparte salía dos
 * veces. Se quita la de al lado (con su bloque, si lo tiene).
 */
export function autoFixDuplicateCity(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = new Map(files);
  let fixed = 0;
  for (const [path, src] of files) {
    if (only && !only.has(path)) continue;
    if (!path.startsWith('src/') || !CODE_RE.test(path) || SKIP_RE.test(path) || typeof src !== 'string') continue;
    if (!duplicateCity(blankComments(src))) continue;
    const next = src.replace(CITY_BLOCK_RE, '').replace(CITY_FACT_RE, '');
    if (next !== src) { out.set(path, next); fixed++; }
  }
  return { files: out, fixed };
}

/**
 * Arreglo sin IA (K3b): testimonios / equipo / preguntas frecuentes inventados
 * que viven solos en su archivo → el componente no pinta nada (mismas
 * exportaciones, así quien lo usa sigue compilando).
 */
export function autoFixOmittedSections(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = new Map(files);
  let fixed = 0;
  const site = parseSiteData(files.get(SITE_JSON));
  if (!site) return { files: out, fixed };
  for (const s of contentSections(files)) {
    if (!OMITTED_KINDS.includes(s.kind) || site.content?.[s.kind]) continue;
    if (only && !only.has(s.file)) continue;
    const src = files.get(s.file) ?? '';
    if ((src.match(/<section(?=[\s>])/g) ?? []).length !== 1) continue;
    const names = [...src.matchAll(/export\s+(?:default\s+)?(?:function|const)\s+(\w+)/g)].map((m) => m[1]);
    const hasDefault = /export\s+default\b/.test(src);
    if (names.length === 0) continue;
    const lines = [`// Wyrd: sección de ${s.kind} sin contenido del usuario — se omite (K3b).`];
    for (const n of new Set(names)) lines.push(`export function ${n}() {\n  return null;\n}`);
    if (hasDefault) lines.push(`export default ${names[0]};`);
    out.set(s.file, lines.join('\n\n') + '\n');
    fixed++;
  }
  return { files: out, fixed };
}

/**
 * Arreglo sin IA de las fotos apagadas (2026-10-15): se quita la clase de
 * opacidad menor a 50 % de <BrandPhoto>/<img>; el tema ya trata la foto.
 */
export function autoFixFadedPhotos(files, onlyPaths) {
  const only = onlyPaths ? new Set(onlyPaths) : null;
  const out = new Map(files);
  let fixed = 0;
  for (const [path, src] of files) {
    if (only && !only.has(path)) continue;
    if (!path.startsWith('src/') || !CODE_RE.test(path) || SKIP_RE.test(path)) continue;
    let text = src;
    const tags = scanTags(blankComments(src)).reverse();
    for (const tag of tags) {
      if (tag.name !== 'BrandPhoto' && !(tag.name === 'img' && !BRAND_ART_RE.test(path))) continue;
      const tokens = classTokens(tag.attrs);
      if (!tokens.some((t) => fadedClass(bare(t)))) continue;
      const seg = attrSegment(tag.attrs, 'className');
      if (!seg) continue;
      const newSeg = seg.text.replace(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g, (whole, q, body) =>
        `${q}${body.split(/\s+/).filter((p) => !fadedClass(bare(p))).join(' ')}${q}`);
      if (newSeg === seg.text) continue;
      const attrsStart = tag.start + 1 + tag.name.length;
      const absFrom = attrsStart + seg.from + `className=`.length;
      text = text.slice(0, absFrom) + newSeg + text.slice(absFrom + seg.text.length);
      fixed++;
    }
    if (text !== src) out.set(path, text);
  }
  return { files: out, fixed };
}

/** Qué pedirle a la IA para cada regla (en inglés, como el resto de reparaciones). */
export function lintRepairMessage(v) {
  const M = {
    'button-radius': 'Buttons take their corner radius from the theme: remove the borderRadius style.',
    'block-data': 'The client\'s repeated content (see "Repeating blocks" in DESIGN.md) comes ONLY from the data file Wyrd wrote: import the array and its fields from @/data/<block> and paint every field in the listed order (highlight in a box with an accent border, the long field in a closed accordion). Never retype, shorten or hand-write those texts.',
    'lead-form-handmade': 'This site\'s business function is lead_form: the form is the kit piece. Replace this hand-written <form> with <LeadForm> from @/kits/funcion/LeadForm (interests, need, onSubmit calling the site\'s rpc; privacyUrl from siteInfo) and delete the hand-written fields.',
    'lead-select': 'Options in a lead form are chips, never a <select>: use <ChoiceChips> (or <LeadForm>, which already includes them) from @/kits/funcion.',
    'dark-blocks': 'This site has a LIGHT base and at most 2 dark blocks (the footer and one emphasis section): make this section light (hsl(var(--brand-bg)) or hsl(var(--card))) and keep the brand color for small accents, buttons and the emphasis block.',
    rounded: 'This art direction has NO rounded corners on blocks, cards or images: remove rounded-* classes (square corners).',
    shadows: 'This art direction has NO shadows: remove shadow-*/drop-shadow-* classes and boxShadow here.',
    gradients: 'This art direction has NO gradients: use flat brand colors (hsl(var(--brand-*))).',
    fonts: 'Forbidden font (Inter / Space Grotesk): use only the project fonts (font-display, font-sans, font-mono).',
    emoji: 'No emojis as icons or markers: use a lucide-react icon or nothing.',
    'centered-heading': 'Headings are never centered in this art direction: align them left.',
    'accent-font': 'The handwritten font (font-mono) is only for short accents (a note, a label, a few words): never a headline or a paragraph. Use font-display / font-sans here.',
    'invented-drawing': 'Drawings, doodles and hand-made illustrations only exist if the client uploaded them: remove this inline SVG drawing and use a color field, a round shape or the client\'s photo instead.',
    'palette-class': 'Tailwind palette colors (gray-100, blue-600…) are not brand colors: use hsl(var(--brand-*)) tokens.',
    'pure-bw': 'Never pure white or black in this art direction: use hsl(var(--brand-fg)) / hsl(var(--brand-bg)).',
    'hand-color': 'Hard-coded color: use hsl(var(--brand-*)) tokens; brand colors live in DESIGN.md.',
    'header-top': 'Elements at the top of the first section must clear the fixed nav: use top-[var(--header-h)] or top-[calc(var(--header-h)+1rem)].',
    'header-height': 'The site header must use h-[var(--header-h)] so the rest of the page can clear it.',
    'simulated-data': 'Illustrations and notices are STYLIZED: remove realistic data (card digits, exact amounts, names, levels, spot or order numbers, times — no digits at all); use a short generic line instead.',
    'photo-faded': 'Photos stay visible: remove the low opacity from this photo; the art direction already treats it (BrandPhoto). To darken behind text, put a semi-transparent brand-bg overlay over part of it instead.',
    'section-form': 'This section was built in a different form than the one planned for it (SECTION FORM in the plan, "Section forms" in DESIGN.md): rebuild ONLY this section in the planned form, keeping its copy and data, and start the file with /* form: <planned form> */. The form must be an id of the SECTION FORMS box or "free".',
    'hero-form': 'The hero was built in a different form than the one chosen in DESIGN.md (Composition, "Hero form"): rebuild ONLY the hero in that exact form (see the rule in DESIGN.md); keep the copy, the photo and the action.',
    'hero-fit': 'The first screen must fit a 1366×768 laptop with its headline visible: size this visual against the viewport (max-h-[55svh] or h-[min(600px,55svh)]) instead of a fixed pixel height.',
    'illustration-feature': 'This ProductIllustration shows a feature the client did not state (or the product is not digital): remove it or tell the moment with typography / a Notice.',
    'fake-form': 'This form only pretends to send: insert the data into its table with supabase (the migration of this request) and show the real result; never setTimeout.',
    'scene-fixed': 'Scenes live INSIDE their section (ScrollScenes / position sticky), never in a position:fixed full-screen layer that covers the rest of the page after the hero.',
    'photo-treatment': 'Every photo goes through BrandPhoto from @/kits/escena/BrandPhoto (the art direction treatment): replace this <img> (keep src and alt).',
    'device-frame-src': 'DeviceFrame only shows a REAL screenshot the client uploaded (role "screenshot" in DESIGN.md) and has no children: if there is none, replace it with a Notice or big typography (tell it without showing it).',
    'pending-literal': 'A pending business fact written by hand: replace it with <SiteFact field="…" /> from @/components/SiteFact (it shows the placeholder itself, in the site language).',
    'fake-contact': 'Example/fake contact data (555 numbers, example.com, Your Company, lorem ipsum): remove it; business facts come ONLY from <SiteFact field="…" />, never invented.',
    'contact-link': 'Hand-written tel:/mailto:/WhatsApp link: render it with <SiteFact field="phone"|"email"|"whatsapp" label="…" /> from @/components/SiteFact instead (no link while the fact is pending).',
    'mono-brackets': 'MonoLabel adds its own brackets: write its text without [ ].',
    'scroll-hint': 'No scroll indicators anywhere on the site (bouncing arrows or chevrons, mouse icons, "scroll"/"desliza" text): remove the indicator (arrow, chevron, bounce animation, scroll text). If it was a link to a section that also serves as navigation, keep the link with its text, without the arrow or the animation.',
    'photo-veil': 'Text sits on this photo: pass veil to BrandPhoto on the side where the text is (veil="left" | "bottom" | "full") and color the text over it hsl(var(--on-veil)), labels included.',
    'fact-block': 'The owner can mark this business fact "not applicable": wrap its WHOLE line — icon, label, the <SiteFact> and any text next to it — in <SiteFactBlock field="…"> from @/components/SiteFact (same field), so everything disappears together.',
    'fact-block-loose': 'Something stays outside this <SiteFactBlock> (a label or text in the same line): move the block up so it wraps the whole line — icon, label, fact and accompanying text. With the fact removed nothing may dangle.',
    'contact-literal': 'A business fact written by hand: render it with <SiteFact field="…" /> (phone, whatsapp, email, address, city, country come only from the business data).',
    'invented-contact': 'Contact data that does not exist in the business data (src/data/site.json): it is invented — remove it. Contact facts only come from <SiteFact field="…" />.',
    'unrequested-claim': 'A claim the client never stated (a service, a health/diet/regulatory property, a figure, a price or a guarantee): rewrite ONLY this sentence without that claim, keeping its tone and length. Do not replace it with another factual claim (no other service, ingredient property, number or promise). Warm wording is fine.',
    'draft-catalog-size': 'An example product catalog (no products from the client) has at most 4 products: keep the first 4.',
    'invented-section': 'This section shows testimonials, team members or FAQ answers the client never gave (invented people or policies): remove the whole section and every place that renders it. Never fill it with examples.',
    'grid-layout': 'The gallery layout and the featured card follow the art direction: <Gallery layout="…"> as given, and no `feature` on <CardGrid> when the direction keeps equal cards.',
    'grid-spans': 'A grid of cards with sizes mixed by hand (col-span / row-span) leaves holes: use <CardGrid> from @/kits/escena/CardGrid for cards with text (equal cards, last row centered; `feature` only for a first card WITH a real photo) or <Gallery> from @/kits/escena/Gallery for photos only. Keep the cards\' content.',
    'card-uneven': 'Cards or photos of a list change size by their position (e.g. index === 0 ? one aspect : another): photos of different heights in the same row leave a gap. Give EVERY card the same structure and the same photo aspect; to make the first card larger, pass `feature` to <CardGrid> (Wyrd keeps it only where the art direction allows it).',
    'catalog-source': 'Products come ONLY from the catalog: `const { products, groups, formatPrice } = useCatalog()` from @/data/catalog (it returns the business\'s products, or the examples while there are none). Never import catalog.examples or another products file in a section, never write a product list inside a section. Example products go only in src/data/catalog.examples.ts.',
    'product-literal': 'A product name written by hand in a section: render it from useCatalog() (product.name) so the owner can change it in "Business data". Do not write product names, descriptions or prices in JSX.',
    'map-block': 'The map and its frame must be inside <SiteFactBlock field="map"> (not "address"): without a real address the whole frame hides instead of showing an empty box.',
    'duplicate-city': '<SiteFact field="address" /> already shows the city and country: remove the separate <SiteFact field="city" /> (and its <SiteFactBlock field="city">) next to it.',
    'draft-label': 'A "draft"/"example"/"sample" label or note is written into the site and would be published: remove that element (and any `draft`/`example` flag that only exists to show it). Wyrd marks drafts in the editor preview itself; the site never says it.',
  };
  const kind = ['pending-literal', 'fake-contact', 'contact-link', 'fact-block', 'fact-block-loose', 'contact-literal',
    'invented-contact', 'unrequested-claim', 'invented-section', 'draft-catalog-size', 'draft-label', 'duplicate-city', 'map-block'].includes(v.rule) ? 'Business facts rule' : 'Art direction rule';
  return `${kind} (${v.rule}): ${M[v.rule] ?? v.rule} Found: ${v.text}`;
}

/** Marca para el log del pedido: ` [DIRECCIÓN:n->m]` (sin contar avisos). '' si no hubo nada. */
export function directionTelemetry(report) {
  if (!report) return '';
  const sum = (o) => Object.entries(o ?? {}).filter(([k]) => k !== 'div-drawing').reduce((a, [, n]) => a + n, 0);
  const before = sum(report.found);
  return before ? ` [DIRECCIÓN:${before}->${sum(report.remaining)}]` : '';
}
