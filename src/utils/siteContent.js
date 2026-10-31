/**
 * K3b (2026-10-18, Samuel): lo que el sitio AFIRMA del negocio.
 *
 * Pan de Casa (aa560f0c) salió con un negocio de ficción: entregas, "sin
 * conservadores", "fermentación de 18 horas", historia familiar y 4 panes que
 * nadie nombró. La pregunta no es "¿lo dijo el usuario?" sino "¿puede dañar a
 * alguien si es falso?". Dos niveles:
 *
 *  - NIVEL 1 (nunca sin evidencia; recortado 2026-10-18, Samuel): servicios que el
 *    cliente solicita (entrega, envíos, reservas, citas, 24 horas), dinero (precios,
 *    promociones, formas de pago, garantías), salud/regulación y prueba social (años,
 *    clientes, premios). Lo demás —proceso, historia, tono— lo escribe la IA libre.
 *    Lista corta de FRASES (no verbos sueltos: "entregamos
 *    con cariño" es tono). La evidencia son claves sacadas de lo que el usuario
 *    escribió, guardadas en site.json (`stated`) — nunca su texto.
 *  - NIVEL 2 (borrador marcado): catálogo de productos e historia. La IA los
 *    escribe para que el sitio se vea terminado; Wyrd los marca por SECCIÓN
 *    ("Borrador: revisa que sea cierto") hasta que el usuario confirma o los
 *    llena. Testimonios, equipo y preguntas frecuentes NO son borrador: sin
 *    contenido del usuario se omiten (gente y políticas inventadas).
 */

import { sheetFacts, clientSheetText } from './clientSheet.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------------------------------------------------------------------------
// Sólo datos (cinturón sin IA)
// ---------------------------------------------------------------------------

const FACT_FIELD = '(telefono|tel|cel|celular|whats\\w*|wasap|correo|e-?mail|mail|direccion|domicilio|horario|instagram|insta|facebook|face|tiktok|linkedin|youtube|pais|ciudad|phone|address|hours|country|city)';
const FACT_SHAPE = [
  new RegExp(`\\b(mi|mis|nuestro|nuestra|nuestros|el|la|my|our)\\s+${FACT_FIELD}\\b`),
  /\b(tambien|igual)\s+es\s+(mi|el|nuestro)\b/,
  /^\s*no\s*,?\s*(es|son|era)\b/,
  /\b(abrimos|abre|cerramos|atendemos|we open|open from)\b/,
  /\b(estamos en|nos ubicamos en|we are (at|in)|we're (at|in))\b/,
];
// "pon / cambia / actualiza MI teléfono…" es dar un dato, no construir.
const FACT_VERB_RE = new RegExp(`\\b(pon|ponle|cambia|actualiza|agrega|anade|corrige|set|update|change)\\s+(mi|mis|nuestro|nuestra|el|la|my|our)\\s+${FACT_FIELD}\\b`, 'g');
const BUILD_RE = /\b(agrega|anade|pon|quita|elimina|borra|cambia|mueve|haz|crea|disena|redisena|construye|genera|reemplaza|seccion|pagina|color|colores|foto|fotos|imagen|imagenes|boton|texto|titulo|fuente|tipografia|menu|galeria|logo|banner|hero|portada|estilo|grande|pequeno|chico|tamano|negrita|centrado|centra|alinea|resalta|destaca|visible|debe|deberia|quiero que|add|remove|delete|move|make|create|design|build|replace|section|page|button|image|photo|font|style|bigger|smaller|larger|center|align|bold|size|should|want)\b/;
const PROBLEM_RE = /\b(no se ve|no aparece|no sale|no funciona|no abre|error|falla|roto|rota|mal|bug|broken|not working|doesn'?t work|missing)\b/;

/**
 * ¿El mensaje sólo da datos del negocio? Se equivoca hacia el lado seguro: un
 * mensaje dudoso cae en construir (como antes), y sus datos se guardan igual.
 */
export function factsOnlyMessage(message) {
  const m = norm(message).trim();
  if (!m || m.includes('?') || PROBLEM_RE.test(m)) return false;
  if (!FACT_SHAPE.some((re) => re.test(m))) return false;
  return !BUILD_RE.test(m.replace(FACT_VERB_RE, ' '));
}

// ---------------------------------------------------------------------------
// Nivel 1: afirmaciones que necesitan evidencia
// ---------------------------------------------------------------------------

/**
 * `claim`: la FRASE que afirma (en el texto del sitio). `said`: lo que en un
 * mensaje del usuario cuenta como evidencia. Las cifras llevan su número en la
 * clave ("years:20"): "20 años" sólo vale si el usuario dijo 20.
 */
export const CLAIMS = [
  // Servicios
  { key: 'delivery', kind: 'service', label: { es: 'entregas', en: 'delivery' },
    claim: /\b(entregas?\s+(a domicilio|local(es)?|gratis|en toda|el mismo dia)|hacemos entregas|servicio de entrega|(la|tu|su) entrega\b|a domicilio|envios?\b|enviamos|te lo llevamos|llevamos tu pedido|home delivery|we deliver|free delivery|shipping|we ship)/,
    said: /entrega|domicilio|envio|enviamos|llevamos|deliver|shipping|ship\b/ },
  { key: 'orders', kind: 'service', label: { es: 'pedidos', en: 'orders' },
    claim: /\b(hacer (un|tu) pedido|haz tu pedido|pedidos?\s+(especiales|personalizados|por whatsapp|en linea|anticipados?|por encargo)|tomamos pedidos|recibimos pedidos|por encargo|encargos?\b|ordena (ya|ahora|en linea)|pedir (por|tu|el|la|un|una|su|a domicilio)\b|(para|quieres|puedes) pedir\b|list[oa] para pedir|te avisamos cuando (este|estara|esta) list[oa]|\bapart(a|ar|alo|ala|alos|alas|amos|as|en)\b|encarga (tu|el|la|un|una|ya)\b|place an order|order (now|online)|custom orders?)/,
    // K3d: un botón corto que empieza con el verbo ("Pedir pan", "Ordena hoy") es una promesa de pedidos.
    cta: /^(pide|pedir|ordena|ordenar|encarga|encargar|order)\s+\S+(\s+\S+){0,3}$/,
    said: /pedido|encargo|encarga|ordenar|ordena\b|order|pedir|aparta/ },
  { key: 'reservations', kind: 'service', label: { es: 'reservaciones', en: 'reservations' },
    claim: /\b(reserva (tu|una)|reservaciones|haz tu reserva|reservar mesa|book (a|your) table|reservations?)\b/,
    cta: /^(reserva|reservar|book)\s+\S+(\s+\S+){0,3}$/,
    said: /reserva|book|reservation/ },
  { key: 'appointments', kind: 'service', label: { es: 'citas', en: 'appointments' },
    claim: /\b(agenda (tu|una) cita|haz tu cita|citas? (en linea|disponibles)|book (an|your) appointment|appointments?)\b/,
    said: /cita|agenda|appointment/ },
  { key: 'catering', kind: 'service', label: { es: 'catering y eventos', en: 'catering and events' },
    claim: /\b(catering|banquetes|servicio para eventos|para tus eventos|event catering)\b/,
    said: /catering|banquete|evento|event/ },
  { key: 'invoice', kind: 'service', label: { es: 'facturación', en: 'invoicing' },
    claim: /\b(facturamos|facturacion|emitimos factura|we invoice)\b/, said: /factura|invoice/ },
  { key: 'response', kind: 'service', label: { es: 'tiempo de respuesta', en: 'response time' },
    claim: /\b((te )?(respondemos|contestamos) en (minutos|menos de|\d+)|respuesta inmediata|we (reply|respond) (within|in) (minutes|\d+))/,
    said: /respond|contest|reply|minutos|minutes/ },
  { key: 'allday', kind: 'service', label: { es: '24 horas', en: '24 hours' },
    claim: /\b(24\/7|24 horas|abierto todo el dia|open 24)/, said: /\b24\s*(horas|hrs|h\b|hours|\/\s*7)|todo el dia|all day|around the clock/ },
  // Dinero (2026-10-18): promociones y envío gratis.
  { key: 'promo', kind: 'price', label: { es: 'promociones', en: 'promotions' },
    claim: /\b(2x1|3x2|promocion(es)?|descuentos?|envio gratis|gratis|free shipping|discounts?|promotions?|on sale)\b/,
    said: /2x1|3x2|promo|descuento|gratis|free|discount|sale/ },
  { key: 'payment-methods', kind: 'price', label: { es: 'formas de pago', en: 'payment methods' },
    claim: /\b(aceptamos (tarjeta|transferencia|efectivo|pagos)|pago con tarjeta|we accept (cards|cash|card))/,
    said: /tarjeta|transferencia|efectivo|card|cash/ },
  // Salud, dieta y regulación
  { key: 'no-preservatives', kind: 'health', label: { es: '"sin conservadores"', en: '"no preservatives"' },
    claim: /\b(sin conservadores|no preservatives|preservative[- ]free)\b/, said: /conservador|preservative/ },
  { key: 'gluten-free', kind: 'health', label: { es: '"sin gluten"', en: '"gluten-free"' },
    claim: /\b(sin gluten|gluten[- ]free|libre de gluten)\b/, said: /gluten/ },
  { key: 'vegan', kind: 'health', label: { es: '"vegano"', en: '"vegan"' },
    claim: /\b(vegan[oa]s?|vegan|vegetarian[oa]s?|plant[- ]based)\b/, said: /vegan|vegetarian|plant/ },
  { key: 'organic', kind: 'health', label: { es: '"orgánico"', en: '"organic"' },
    claim: /\b(organic[oa]s?|organic)\b/, said: /organic/ },
  { key: 'sugar-free', kind: 'health', label: { es: '"sin azúcar"', en: '"sugar-free"' },
    claim: /\b(sin azucar|sugar[- ]free|bajo en azucar)\b/, said: /azucar|sugar/ },
  { key: 'lactose-free', kind: 'health', label: { es: '"sin lactosa"', en: '"lactose-free"' },
    claim: /\b(sin lactosa|lactose[- ]free|deslactosad[oa])\b/, said: /lactosa|lactose/ },
  { key: 'natural', kind: 'health', label: { es: '"100 % natural"', en: '"all natural"' },
    claim: /\b(100\s?% natural|todo natural|all[- ]natural)\b/, said: /natural/ },
  { key: 'certified', kind: 'health', label: { es: 'certificaciones', en: 'certifications' },
    claim: /\b(certificad[oa]s?|certified|kosher|halal)\b/, said: /certific|kosher|halal/ },
  { key: 'allergens', kind: 'health', label: { es: 'alérgenos', en: 'allergens' },
    claim: /\b(libre de (alergenos|nueces|cacahuate)|nut[- ]free|allergen[- ]free)\b/, said: /alergen|nuez|nueces|cacahuate|nut|allergen/ },
  // Garantías y premios
  { key: 'guarantee', kind: 'price', label: { es: 'garantías y devoluciones', en: 'guarantees and refunds' },
    claim: /\b(garantia|garantizad[oa]|guarantee|devoluciones?|reembolso|refunds?)\b/, said: /garant|guarantee|devoluc|reembols|refund/ },
  { key: 'awards', kind: 'number', label: { es: 'premios', en: 'awards' },
    claim: /\b(premiad[oa]s?|galardonad[oa]|award[- ]winning|premios?\b)/, said: /premi|galardon|award/ },
];

/** Cifras: el número va en la clave. */
const NUMBER_CLAIMS = [
  { kind: 'years', label: { es: 'años', en: 'years' },
    re: /\b(?:mas de |over |more than )?(\d{1,3})\s+(?:anos|years)\b|\b(?:desde|since)\s+((?:19|20)\d\d)\b/g },
  { kind: 'count', label: { es: 'clientes', en: 'customers' },
    re: /\+?\s?(\d[\d,.]*)\s*(?:clientes|clients|customers|familias|families|pedidos entregados|orders delivered)\b/g },
  // "N horas" de proceso salió del nivel 1 (2026-10-18, Samuel): es creativo. Sólo queda "abierto 24 horas" (servicio).
  { kind: 'percent', label: { es: 'porcentajes', en: 'percentages' },
    re: /\b(\d{1,3})\s?%/g },
  { kind: 'price', label: { es: 'precios', en: 'prices' },
    re: /[$€]\s?(\d[\d,.]*)|\b(\d[\d,.]*)\s?(?:mxn|pesos|usd|dolares|dollars|eur|euros)\b/g },
];

const numberKey = (kind, raw) => `${kind}:${String(raw).replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '')}`;

/** Claves de evidencia de un mensaje del usuario (nunca su texto). */
export function statedClaimKeys(message) {
  const m = norm(message);
  const keys = new Set();
  for (const c of CLAIMS) if (c.said.test(m)) keys.add(c.key);
  for (const n of NUMBER_CLAIMS) {
    for (const x of m.matchAll(n.re)) {
      const num = x.slice(1).find(Boolean);
      if (num) keys.add(numberKey(n.kind, num));
    }
  }
  // Un año que el usuario escriba ("abrimos en 2006") respalda "desde 2006".
  for (const y of m.matchAll(/\b((?:19|20)\d\d)\b/g)) keys.add(numberKey('years', y[1]));
  // Quien hace entregas recibe pedidos.
  if (keys.has('delivery')) keys.add('orders');
  return [...keys];
}

// Z1: de la ficha, las cuatro promesas de servicio solo cuentan con la frase que de verdad promete («Enviar» o
// «derechos reservados» no son promesas). El resto de claves se lee igual que un mensaje, pero solo desde los Hechos.
const SHEET_PROMISES = {
  delivery: /entregas? a domicilio|hacemos entregas|servicio de entrega|enviamos|envios? (a domicilio|a todo|nacionales)|home delivery|we deliver/,
  orders: /tomamos pedidos|recibimos pedidos|haz tu pedido|pedidos por (whatsapp|encargo)|place an order|custom orders?/,
  'payment-methods': /aceptamos (tarjeta|efectivo|transferencia|pagos)|formas? de pago|payment methods|we accept (card|cash)/,
  reservations: /reserva tu|haz tu reserva|reservar mesa|reservaciones? (por|en linea|abiertas)|book (a|your) table/,
};

/** Claves de evidencia que aporta la ficha aprobada ([] sin ficha). */
export function sheetStatedKeys(designMd) {
  const facts = sheetFacts(designMd).join('\n');
  if (!facts) return [];
  const m = norm(facts);
  const keys = statedClaimKeys(facts).filter((k) => !(k in SHEET_PROMISES));
  for (const [k, re] of Object.entries(SHEET_PROMISES)) if (re.test(m)) keys.push(k);
  if (keys.includes('delivery') && !keys.includes('orders')) keys.push('orders');
  return keys;
}

/**
 * Afirmaciones de nivel 1 dentro de un texto del sitio que no tienen evidencia.
 * @returns {{ key: string, kind: string, label: {es:string,en:string}, match: string }[]}
 */
export function unstatedClaims(text, stated) {
  const ok = new Set(stated ?? []);
  const t = norm(text);
  const out = [];
  for (const c of CLAIMS) {
    const m = c.claim.exec(t) ?? c.cta?.exec(t.trim());
    if (m && !ok.has(c.key)) out.push({ key: c.key, kind: c.kind, label: c.label, match: m[0].trim() });
  }
  for (const n of NUMBER_CLAIMS) {
    n.re.lastIndex = 0;
    for (const x of t.matchAll(n.re)) {
      const num = x.slice(1).find(Boolean);
      if (num && !ok.has(numberKey(n.kind, num))) out.push({ key: numberKey(n.kind, num), kind: 'number', label: n.label, match: x[0].trim() });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Texto visible del código (para el candado y los borradores)
// ---------------------------------------------------------------------------

/** Textos que un visitante puede leer: texto de JSX y cadenas (sin URLs ni clases). */
export function visibleTexts(src) {
  const out = [];
  const code = String(src ?? '');
  for (const m of code.matchAll(/>([^<>{}]+)</g)) {
    const t = m[1].trim();
    if (/\p{L}/u.test(t)) out.push({ text: t, index: m.index + 1 });
  }
  for (const m of code.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    const t = m[2];
    if (!/\p{L}{3}/u.test(t) || /:\/\/|^[@./]|^[\w-]+(\/[\w.-]+)+$/.test(t)) continue;
    // className y similares: sólo fichas sin espacios entre letras y dígitos.
    if (/^[\w:/[\]().%#-]+(\s+[\w:/[\]().%#-]+)*$/.test(t) && /[-:[]/.test(t) && !/\s[a-záéíóúñ]{4,}\s/i.test(` ${t} `)) continue;
    out.push({ text: t, index: m.index });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Secciones de contenido
// ---------------------------------------------------------------------------

/** Secciones que sin contenido del usuario se OMITEN (gente y políticas inventadas). */
export const OMITTED_KINDS = ['testimonials', 'team', 'faq'];
const OMITTED_RE = {
  testimonials: /(testimon|resena|review|opinion|clientes dicen|what (our )?(clients|customers) say)/,
  team: /(team|equipo|nuestro personal|staff|quienes trabajan)/,
  faq: /(faq|preguntas frecuentes|frequently asked)/,
};
const STORY_RE = /(about|nosotros|quienes[- ]?somos|historia|story|acerca)/;

const SECTION_FILE_RE = /^src\/(components|pages|sections)\/.*\.(tsx|jsx)$/;
// K4: catalog.ts son los productos del NEGOCIO (los escribe Wyrd), nunca un catálogo de ejemplo.
const DATA_FILE_RE = /^src\/data\/(?!site\.|catalog\.ts$)[^/]+\.(ts|js)$/;

function closeOf(src, from, name) {
  // Cierre que corresponde (cuenta anidados del mismo nombre).
  const open = new RegExp(`<${name}(?=[\\s>/])`, 'g');
  const close = new RegExp(`</${name}\\s*>`, 'g');
  let depth = 1;
  let i = from;
  for (;;) {
    open.lastIndex = i; close.lastIndex = i;
    const o = open.exec(src);
    const c = close.exec(src);
    if (!c) return src.length;
    if (o && o.index < c.index) { depth++; i = o.index + 1; continue; }
    depth--;
    i = c.index + c[0].length;
    if (depth === 0) return i;
  }
}

/** Los <section> de un archivo: posición, fin, id y primer título. */
export function sectionsOf(src) {
  const out = [];
  for (const m of String(src).matchAll(/<section(?=[\s>])([^>]*)>/g)) {
    const end = closeOf(src, m.index + m[0].length, 'section');
    const body = src.slice(m.index, end);
    const id = /\bid=["']([^"']+)["']/.exec(m[1])?.[1] ?? '';
    const heading = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/.exec(body)?.[1]?.replace(/<[^>]+>|\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim() ?? '';
    out.push({ start: m.index, end, id, heading, body });
  }
  return out;
}

/**
 * Huella del CONTENIDO de una sección: sólo su texto visible (clases, espaciado
 * y estructura no cuentan). Un arreglo de diseño no vuelve a marcar como
 * borrador lo confirmado; una reescritura del texto sí.
 */
export function contentHash(src) {
  return hashText(visibleTexts(src).map((t) => t.text.replace(/\s+/g, ' ').trim()).join('|'));
}

/** Hash corto y estable (djb2) para saber si una sección se reescribió. */
export function hashText(s) {
  let h = 5381;
  const str = String(s);
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Archivos de datos con una lista de productos (nombre + descripción) y cuántos tienen. */
function catalogData(files) {
  const out = [];
  for (const [path, src] of files) {
    if (!DATA_FILE_RE.test(path) || typeof src !== 'string') continue;
    const exp = /export\s+const\s+(\w+)\s*(?::[^=]+)?=\s*\[/.exec(src);
    if (!exp) continue;
    // Valores (cadenas), no la definición del tipo (`name: string`).
    const names = (src.match(/\b(name|title|nombre)\s*:\s*['"`]/g) ?? []).length;
    const descs = (src.match(/\b(description|descripcion|desc)\s*:\s*['"`]/g) ?? []).length;
    if (names >= 2 && descs >= 2) out.push({ path, ident: exp[1], items: Math.min(names, descs), content: src });
  }
  return out;
}

const slugOf = (path) => path.replace(/\.[^.]+$/, '');
const kindOfSection = (text) => {
  const t = norm(text);
  for (const k of OMITTED_KINDS) if (OMITTED_RE[k].test(t)) return k;
  return STORY_RE.test(t) ? 'story' : null;
};

/**
 * Secciones de contenido del sitio: borradores (catálogo, historia) y
 * secciones que deberían omitirse (testimonios, equipo, preguntas frecuentes).
 * La sección se ubica por archivo + número de <section> (el mismo `data-oid`
 * del compilador la encuentra en la vista previa), nunca por archivo entero.
 */
export function contentSections(files) {
  const catalogs = catalogData(files);
  const out = [];
  for (const [path, src] of files) {
    if (!SECTION_FILE_RE.test(path) || typeof src !== 'string' || /\/ui\//.test(path)) continue;
    const sections = sectionsOf(src);
    const file = path.split('/').pop().replace(/\.[^.]+$/, '');
    // K4: una sección que lee useCatalog() de @/data/catalog muestra los ejemplos de catalog.examples.ts.
    const viaHook = /from\s+['"][^'"]*data\/catalog['"]/.test(src);
    const imported = catalogs.filter((c) => new RegExp(`from\\s+['"][^'"]*data/${c.path.split('/').pop().replace(/\.[^.]+$/, '')}['"]`).test(src) ||
      (viaHook && c.path === 'src/data/catalog.examples.ts'));
    sections.forEach((s, index) => {
      const label = s.heading || file.replace(/Section$/, '');
      const cat = imported.find((c) => s.body.includes(c.ident) || /\.map\(/.test(s.body));
      if (cat) {
        out.push({ kind: 'catalog', file: path, slug: slugOf(path), section: index, label, items: cat.items, data: cat.path, hash: contentHash(s.body + '\n' + cat.content) });
        return;
      }
      const kind = kindOfSection(`${s.id} ${s.heading} ${sections.length === 1 ? file : ''}`);
      if (kind) out.push({ kind, file: path, slug: slugOf(path), section: index, label, hash: contentHash(s.body) });
    });
  }
  return out;
}

/**
 * Catálogo e historia de ejemplo (sin contenido del usuario), calculados en vivo
 * desde el código: las secciones SIN una confirmación con la misma huella. Desde
 * el 2026-10-18 no hay franja: sólo la línea del mensaje final de la generación.
 */
export function openDrafts(files, data) {
  if (!data) return [];
  const ok = new Set((data.confirmed ?? []).map((c) => `${c.kind}|${c.file}|${c.section}|${c.hash}`));
  // K4: con productos reales, useCatalog() ya no muestra los ejemplos.
  const real = (data.products ?? []).length > 0;
  // Z4: un archivo de datos cuyos nombres están todos en la ficha aprobada (las áreas de Priority) es del dueño, no un ejemplo.
  const sheet = clientSheetText(files.get('DESIGN.md'));
  const ownedBySheet = (s) => !!sheet && s.kind === 'catalog' && !!s.data && catalogNamedByUser(files.get(s.data), sheet);
  return contentSections(files)
    .filter((s) => s.kind === 'catalog' || s.kind === 'story')
    .filter((s) => !ownedBySheet(s))
    .filter((s) => !(real && s.kind === 'catalog' && s.data === 'src/data/catalog.examples.ts'))
    .filter((s) => !ok.has(`${s.kind}|${s.file}|${s.section}|${s.hash}`));
}

/** site.json con estas secciones confirmadas (reemplaza la confirmación anterior de la misma sección). */
export function confirmSections(data, sections) {
  const key = (c) => `${c.kind}|${c.file}|${c.section}`;
  const replaced = new Set(sections.map(key));
  const kept = (data.confirmed ?? []).filter((c) => !replaced.has(key(c)));
  return { ...data, confirmed: [...kept, ...sections.map(({ kind, file, section, hash }) => ({ kind, file, section, hash }))] };
}

const NAME_STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'con', 'y', 'en', 'al', 'of', 'the', 'and', 'with', 'nuestro', 'nuestra', 'casa']);

/** Nombres de producto (valores de name/title/nombre) de un archivo de datos. */
export function catalogNames(src) {
  return [...String(src ?? '').matchAll(/\b(?:name|title|nombre)\s*:\s*(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map((m) => m[2]);
}

/**
 * K3d: "Vendemos pan de caja y conchas" nombra tipos de pan, no un catálogo: la
 * IA inventó "Concha de fresa" y "Pan de campo". El catálogo es del usuario sólo
 * si CADA producto lleva sólo palabras que el usuario escribió (raíz de 5
 * letras: "conchas" respalda "concha"); si no, sigue siendo borrador (con tope).
 */
export function catalogNamedByUser(dataSrc, message) {
  const words = new Set(norm(message).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 3).map((w) => w.slice(0, 5)));
  const names = catalogNames(dataSrc);
  if (names.length === 0) return false;
  return names.every((n) => {
    const own = norm(n).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 3 && !NAME_STOP.has(w));
    return own.length > 0 && own.every((w) => words.has(w.slice(0, 5)));
  });
}

/** Contenido que el usuario dio, citado por el clasificador: sólo si la cita está tal cual y es sustancial. */
export function verifiedContentKinds(message, claims) {
  const m = norm(message);
  return (Array.isArray(claims) ? claims : [])
    .filter((c) => c && typeof c.kind === 'string' && typeof c.quote === 'string')
    .filter((c) => ['catalog', 'story', ...OMITTED_KINDS].includes(c.kind))
    .filter((c) => norm(c.quote).trim().length >= 12 && m.includes(norm(c.quote).trim()))
    .map((c) => c.kind);
}

// ---------------------------------------------------------------------------
// K3c (2026-10-18): el PLAN no construye testimonios / equipo / preguntas sin
// contenido del usuario (antes se construían y el lint los apagaba: se pagaban).
// ---------------------------------------------------------------------------

const componentOf = (path) => String(path).split('/').pop().replace(/\.[^.]+$/, '');

/**
 * Quita del plan los pasos que crean o reescriben una sección que se omite y
 * avisa a los demás pasos que no la usen. Si no queda nada que construir,
 * `nothingLeft` (Wyrd contesta en el chat que necesita el contenido real).
 * @returns {{ steps: object[], dropped: { file: string, kind: string }[], nothingLeft: boolean }}
 */
export function dropOmittedSteps(steps, allowedKinds = []) {
  const dropped = [];
  const kept = [];
  for (const step of steps ?? []) {
    const name = norm(componentOf(step.file_path));
    const kind = step.action !== 'delete' && /^src\/(components|sections|pages)\//.test(step.file_path)
      ? OMITTED_KINDS.find((k) => OMITTED_RE[k].test(name) && !allowedKinds.includes(k)) : null;
    if (kind) dropped.push({ file: step.file_path, kind, order: step.order });
    else kept.push(step);
  }
  if (dropped.length === 0) return { steps: steps ?? [], dropped, nothingLeft: false };
  const names = dropped.map((d) => componentOf(d.file));
  const droppedOrders = new Set(dropped.map((d) => d.order));
  const mentions = (st) => names.some((n) => String(st.description ?? '').includes(n) || String(st.description ?? '').includes(n.replace(/Section$/, '')));
  const nothingLeft = kept.length === 0 || kept.every(mentions);
  const out = nothingLeft ? [] : kept.map((st) => ({
    ...st,
    requires_steps: (st.requires_steps ?? []).filter((o) => !droppedOrders.has(o)),
    description: mentions(st)
      ? `${st.description} Do NOT import or render ${names.join(', ')}: that section was removed from the plan because the user gave no real content for it.`
      : st.description,
  }));
  return { steps: out, dropped: dropped.map(({ file, kind }) => ({ file, kind })), nothingLeft };
}

// ---------------------------------------------------------------------------
// K3c: un catálogo de EJEMPLO tiene 4 productos como máximo (Samuel): cada
// producto inventado es algo más que revisar y más superficie para una
// afirmación. Con productos del usuario no hay tope.
// ---------------------------------------------------------------------------

export const DRAFT_CATALOG_MAX = 4;

/** Posiciones [inicio, fin) de los objetos de primer nivel del arreglo exportado. */
function arrayItems(src) {
  const start = /export\s+const\s+\w+\s*(?::[^=]+)?=\s*\[/.exec(src);
  if (!start) return null;
  const items = [];
  let depth = 0;
  let quote = null;
  let itemStart = -1;
  for (let i = start.index + start[0].length; i < src.length; i++) {
    const ch = src[i];
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{' || ch === '[' || ch === '(') { if (depth === 0 && ch === '{') itemStart = i; depth++; continue; }
    if (ch === '}' || ch === ']' || ch === ')') {
      if (depth === 0 && ch === ']') return { items, close: i };
      depth--;
      if (depth === 0 && ch === '}' && itemStart >= 0) { items.push([itemStart, i + 1]); itemStart = -1; }
    }
  }
  return null;
}

/** Cuántos productos tiene el arreglo de un archivo de datos (o null si no se entiende). */
export function catalogItemCount(src) {
  return arrayItems(String(src ?? ''))?.items.length ?? null;
}

/** El archivo de datos con sólo los primeros `max` productos (mismo formato). */
export function truncateCatalog(src, max = DRAFT_CATALOG_MAX) {
  const parsed = arrayItems(String(src));
  if (!parsed || parsed.items.length <= max) return src;
  const cutFrom = parsed.items[max - 1][1];
  return src.slice(0, cutFrom) + ',\n' + src.slice(parsed.close).replace(/^\]/, ']');
}
