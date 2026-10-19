/**
 * K4 (2026-10-18, Samuel): los productos del negocio viven en site.json (los
 * escribe SÓLO Wyrd: formulario "Datos del negocio" o el chat con candado) y el
 * sitio los lee con UNA interfaz: `useCatalog()` de src/data/catalog.ts, que
 * genera Wyrd. Hoy lee de site.json al instante; mañana (panel con base de
 * datos) leerá de la base sin que ninguna sección cambie.
 *
 *  - Sin productos reales: `useCatalog()` entrega los de EJEMPLO que escribe la
 *    IA en src/data/catalog.examples.ts (máx. 4). Con el primero real, los
 *    ejemplos desaparecen todos: nunca mezclados.
 *  - Producto real sin foto propia: Wyrd le asigna una foto ILUSTRATIVA del
 *    grupo aprobado (DESIGN.md) al guardarlo; cuenta como pendiente.
 *  - Precio con la moneda del país de site.json; sin país, número sin símbolo.
 *  - Categorías opcionales: la sección agrupa sola.
 */

export const CATALOG_TS = 'src/data/catalog.ts';
export const CATALOG_EXAMPLES = 'src/data/catalog.examples.ts';
/** A partir de cuántos productos la sección muestra "Ver todos". */
export const CATALOG_PAGE = 8;

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const text = (v, max) => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return s ? s.slice(0, max) : null;
};
const url = (v) => (typeof v === 'string' && /^https?:\/\//.test(v.trim()) ? v.trim() : null);
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'producto';

/** Precio: número ≥ 0 (acepta "$15", "15.50", "1,200"); null si no hay o no se entiende. */
export function parsePrice(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
  if (typeof v !== 'string') return null;
  const t = v.replace(/[^\d.,]/g, '');
  if (!t) return null;
  // "1,200" / "1.200" de miles; "15,50" / "15.50" decimal.
  const decimal = /[.,]\d{1,2}$/.test(t) ? t.slice(-3).replace(/^[^.,]*/, '') : '';
  const whole = (decimal ? t.slice(0, t.length - decimal.length) : t).replace(/[.,]/g, '');
  const n = Number(whole + (decimal ? '.' + decimal.slice(1) : ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/** K5: tamaños o sabores de un producto ("Chocolate", "Grande" con su precio si cambia). */
export function cleanVariants(list) {
  const out = [];
  for (const v of Array.isArray(list) ? list : []) {
    const name = text(v?.name, 40);
    if (!name || out.some((o) => norm(o.name) === norm(name))) continue;
    out.push({ name, price: parsePrice(v.price) });
  }
  return out.slice(0, 12);
}

/**
 * K5: el envío que define el negocio. `cost` fijo (0 = gratis), `freeFrom` = gratis
 * desde ese monto; los dos null = "se confirma". Sin objeto = el negocio no dijo nada.
 */
export function cleanShipping(s) {
  if (!s || typeof s !== 'object') return null;
  return { cost: parsePrice(s.cost), freeFrom: parsePrice(s.freeFrom) };
}

/** Productos limpios (los del formulario o del chat): nombre obligatorio; ids únicos y estables. */
export function cleanProducts(list) {
  const out = [];
  const ids = new Set();
  for (const p of Array.isArray(list) ? list : []) {
    const name = text(p?.name, 80);
    if (!name) continue;
    let id = typeof p.id === 'string' && /^[\w-]{1,60}$/.test(p.id) ? p.id : slug(name);
    while (ids.has(id)) id = `${id}-${ids.size + 1}`;
    ids.add(id);
    const ill = p.illustration && url(p.illustration.src) ? { src: url(p.illustration.src), alt: text(p.illustration.alt, 160) ?? name } : null;
    const variants = cleanVariants(p.variants);
    out.push({
      id,
      name,
      description: text(p.description, 280),
      price: parsePrice(p.price),
      category: text(p.category, 40),
      photo: url(p.photo),
      ...(ill && !url(p.photo) ? { illustration: ill } : {}),
      ...(variants.length > 0 ? { variants } : {}),
    });
  }
  return out;
}

/** Moneda por país (el de site.json). Sin país o desconocido: null (número sin símbolo). */
const CURRENCIES = {
  mexico: ['$', 'es-MX'], mx: ['$', 'es-MX'], espana: ['€', 'es-ES'], spain: ['€', 'es-ES'],
  colombia: ['$', 'es-CO'], argentina: ['$', 'es-AR'], chile: ['$', 'es-CL'], peru: ['S/', 'es-PE'],
  ecuador: ['$', 'es-EC'], uruguay: ['$', 'es-UY'], paraguay: ['₲', 'es-PY'], bolivia: ['Bs', 'es-BO'],
  guatemala: ['Q', 'es-GT'], 'el salvador': ['$', 'es-SV'], honduras: ['L', 'es-HN'], nicaragua: ['C$', 'es-NI'],
  'costa rica': ['₡', 'es-CR'], panama: ['$', 'es-PA'], 'republica dominicana': ['RD$', 'es-DO'],
  'puerto rico': ['$', 'es-PR'], 'estados unidos': ['$', 'en-US'], usa: ['$', 'en-US'], eeuu: ['$', 'en-US'],
  'united states': ['$', 'en-US'], canada: ['$', 'en-CA'], venezuela: ['Bs', 'es-VE'], cuba: ['$', 'es-CU'],
};
export function currencyFor(country) {
  const c = CURRENCIES[norm(country).replace(/[.]/g, '')];
  return c ? { symbol: c[0], locale: c[1] } : null;
}

/**
 * 2026-10-19 (Samuel): la moneda es un dato propio (site.json `currency`): la que
 * el usuario ESCRIBIÓ junto a un precio ("$15", "15 pesos", "4,50 €"). Se guarda
 * su símbolo; los códigos y palabras se pasan a su símbolo (MXN/pesos → $, EUR/euros → €).
 */
const WRITTEN_CURRENCY = [
  [/€|\b(eur|euros?)\b/, '€'],
  [/s\/\s?\d|\b(pen|soles?)\b/, 'S/'],
  [/£|\b(gbp|libras?)\b/, '£'],
  [/\$|\b(mxn|cop|ars|clp|usd|uyu|pesos?|d[oó]lares?)\b/, '$'],
];
const AMOUNT_NEAR = /([$€£]|s\/)\s?\d|\d[\d.,]*\s?([$€£]|(mxn|cop|ars|clp|usd|uyu|pen|eur|gbp|pesos?|d[oó]lares?|euros?|soles?|libras?)\b)/i;

/** La moneda que el mensaje escribe junto a un monto, como símbolo; null si no hay. */
export function currencyStated(message) {
  const m = String(message ?? '').toLowerCase();
  const near = m.match(new RegExp(AMOUNT_NEAR.source, 'gi'));
  if (!near) return null;
  for (const [re, symbol] of WRITTEN_CURRENCY) if (near.some((x) => re.test(x))) return symbol;
  return null;
}

/** La moneda del sitio: la escrita por el usuario; si no, la de su país; si no, null (número solo). */
export function currencyOf(data) {
  const byCountry = currencyFor(data?.address?.country);
  const written = typeof data?.currency === 'string' && data.currency.trim() ? data.currency.trim().slice(0, 4) : null;
  return written ? { symbol: written, locale: byCountry?.locale ?? 'es' } : byCountry;
}

/** Un monto con la moneda del sitio (la misma regla que formatPrice de catalog.ts); sin moneda, sólo el número. */
export function formatMoney(n, country, currency = null) {
  const cur = currencyOf({ address: { country }, currency });
  const s = n.toLocaleString(cur?.locale ?? 'es', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  return cur ? cur.symbol + s : s;
}

/** El grupo de fotos aprobadas de DESIGN.md: [{ src, alt }] (sin la del hero). */
export function poolPhotos(designMd) {
  const md = String(designMd ?? '');
  const at = md.indexOf('## Approved Image Pool');
  if (at === -1) return [];
  const end = md.indexOf('\n## ', at + 5);
  const out = [];
  for (const line of md.slice(at, end === -1 ? md.length : end).split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (!/^https?:\/\//.test(cells[1] ?? '')) continue;
    if (/HERO/.test(cells[4] ?? '')) continue;
    out.push({ src: cells[1], alt: cells[2] || '' });
  }
  return out;
}

/** Palabras del negocio en español → inglés (las descripciones del grupo vienen en inglés). */
const BRIDGE = {
  pan: 'bread', panes: 'bread', hogaza: 'bread loaf', concha: 'pastry bun sweet', conchas: 'pastry bun sweet', dulce: 'sweet pastry',
  pastel: 'cake', pasteles: 'cake', galleta: 'cookie', galletas: 'cookie', cafe: 'coffee', te: 'tea', masa: 'dough',
  baguette: 'baguette bread', croissant: 'croissant', cuernito: 'croissant', tarta: 'tart cake', flor: 'flower', flores: 'flower',
  ramo: 'bouquet flower', taco: 'taco', tacos: 'taco', pizza: 'pizza', hamburguesa: 'burger', ensalada: 'salad',
  jugo: 'juice', vino: 'wine', cerveza: 'beer', queso: 'cheese', chocolate: 'chocolate', helado: 'ice cream',
};

/**
 * A cada producto real sin foto propia le asigna (si no tiene) una foto
 * ILUSTRATIVA del grupo aprobado: la que más palabras comparte con el producto
 * (puenteadas al inglés); si ninguna, la siguiente libre. Sin IA.
 */
export function assignIllustrations(data, designMd) {
  const pool = poolPhotos(designMd);
  const products = cleanProducts(data?.products);
  if (pool.length === 0 || products.length === 0) return { ...data, products };
  const inPool = new Set(pool.map((p) => p.src));
  const used = new Set(products.map((p) => p.illustration?.src).filter((s) => s && inPool.has(s)));
  const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const next = products.map((p) => {
    if (p.photo || (p.illustration && inPool.has(p.illustration.src))) return p;
    const want = new Set([...words(p.name), ...words(p.category), ...words(p.description)]
      .flatMap((w) => [w, ...words(BRIDGE[w] ?? '')]).map((w) => w.slice(0, 5)));
    const score = (ph) => words(ph.alt).filter((w) => want.has(w.slice(0, 5))).length;
    const free = pool.filter((ph) => !used.has(ph.src));
    const candidates = free.length > 0 ? free : pool;
    const best = candidates.reduce((a, b) => (score(b) > score(a) ? b : a), candidates[0]);
    used.add(best.src);
    return { ...p, illustration: { src: best.src, alt: best.alt || p.name } };
  });
  return { ...data, products: next };
}

/** Productos reales sin foto propia (llevan una ilustrativa): cuentan como pendiente. */
export function productsWithoutPhoto(data) {
  return (data?.products ?? []).filter((p) => !p.photo).length;
}

const lit = (v) => (v === null || v === undefined ? 'null' : JSON.stringify(v));

/** El archivo de ejemplos con el que nace un proyecto (lo llena la IA; nunca Wyrd). */
export const EMPTY_EXAMPLES_TS = [
  '// Productos de EJEMPLO: los escribe la IA sólo si el pedido no nombra ningún producto',
  '// (máximo 4). Con el primer producto real, el sitio deja de mostrarlos.',
  '// Las secciones NUNCA importan este archivo: leen useCatalog() de @/data/catalog.',
  'export interface ExampleProduct {',
  '  name: string;',
  '  description: string;',
  '  /** Dirección de la foto (del grupo aprobado de DESIGN.md). */',
  '  photo: string | null;',
  '  photoAlt?: string;',
  '  category?: string | null;',
  '}',
  '',
  'export const exampleProducts: ExampleProduct[] = [];',
  '',
].join('\n');

/** src/data/catalog.ts: el catálogo con su hook. Lo genera Wyrd desde site.json. */
export function renderCatalogTs(data) {
  const products = cleanProducts(data?.products);
  const cur = currencyOf(data);
  const rows = products.map((p) => {
    const photo = p.photo ? { src: p.photo, alt: p.name } : p.illustration ?? null;
    return `  { id: ${lit(p.id)}, name: ${lit(p.name)}, description: ${lit(p.description)}, price: ${lit(p.price)}, category: ${lit(p.category)}, ` +
      `photo: ${lit(photo?.src ?? null)}, photoAlt: ${lit(photo?.alt ?? p.name)}, illustrative: ${!p.photo && !!photo}, example: false, ` +
      `variants: ${JSON.stringify(p.variants ?? [])} },`;
  });
  return [
    '// GENERADO POR WYRD desde src/data/site.json — no se edita a mano ni con IA.',
    '// Los productos se cambian en "Datos del negocio" o pidiéndolo en el chat.',
    '// Las secciones leen el catálogo SIEMPRE con useCatalog(): mañana puede venir',
    '// de una base de datos sin que la sección cambie.',
    "import { useMemo, useState } from 'react';",
    "import { exampleProducts } from './catalog.examples';",
    '',
    'export interface Product {',
    '  id: string;',
    '  name: string;',
    '  description: string | null;',
    '  price: number | null;',
    '  category: string | null;',
    '  /** Dirección de la foto (úsala tal cual: <ProductPhoto product={p} /> o src={p.photo}). */',
    '  photo: string | null;',
    '  photoAlt: string;',
    '  /** La foto es ilustrativa (de banco), no la del producto real. */',
    '  illustrative: boolean;',
    '  /** Producto de ejemplo (el negocio aún no dio los suyos). */',
    '  example: boolean;',
    '  /** Tamaños o sabores; `price` null = el del producto. */',
    '  variants: { name: string; price: number | null }[];',
    '}',
    '',
    `const REAL: Product[] = ${rows.length ? `[\n${rows.join('\n')}\n]` : '[]'};`,
    '',
    `const CURRENCY: { symbol: string; locale: string } | null = ${cur ? `{ symbol: ${lit(cur.symbol)}, locale: ${lit(cur.locale)} }` : 'null'};`,
    '',
    '/** "$15" con la moneda del país del negocio; sin país, sólo el número. null si no hay precio. */',
    'export function formatPrice(price: number | null): string | null {',
    '  if (price === null || price === undefined) return null;',
    "  const n = price.toLocaleString(CURRENCY?.locale ?? 'es', { minimumFractionDigits: Number.isInteger(price) ? 0 : 2, maximumFractionDigits: 2 });",
    "  return CURRENCY ? CURRENCY.symbol + n : n;",
    '}',
    '',
    'const EXAMPLES: Product[] = exampleProducts.slice(0, 4).map((p, i) => ({',
    "  id: 'ejemplo-' + (i + 1), name: p.name, description: p.description ?? null, price: null,",
    "  category: p.category ?? null, photo: typeof p.photo === 'string' ? p.photo : null, photoAlt: p.photoAlt ?? p.name,",
    '  illustrative: !!p.photo, example: true, variants: [],',
    '}));',
    '',
    '/** El envío que definió el negocio (null = no dijo nada; cost y freeFrom null = se confirma). */',
    `export const SHIPPING: { cost: number | null; freeFrom: number | null } | null = ${cleanShipping(data?.shipping) ? JSON.stringify(cleanShipping(data.shipping)) : 'null'};`,
    '',
    '/** Un producto del negocio por su id (el carrito guarda ids, nunca precios). */',
    'export function productById(id: string): Product | undefined {',
    '  return REAL.find((p) => p.id === id);',
    '}',
    '',
    '/** Precio de un producto con la variante elegida (la variante sin precio usa el del producto). */',
    'export function unitPrice(p: Product, variant: string | null): number | null {',
    '  const v = variant ? p.variants.find((x) => x.name === variant) : undefined;',
    '  return v && v.price !== null ? v.price : p.price;',
    '}',
    '',
    '/** De dónde salen los productos que se ven: los del negocio o los de ejemplo. */',
    "export const catalogSource: 'site' | 'examples' = REAL.length > 0 ? 'site' : 'examples';",
    '',
    '/**',
    ' * El catálogo para una sección: `products` (los visibles), `groups` por categoría',
    ' * (una sola sin nombre si no hay categorías), y "Ver todos" a partir de `limit`.',
    ' */',
    `export function useCatalog(opts: { limit?: number } = {}) {`,
    `  const limit = opts.limit ?? ${CATALOG_PAGE};`,
    '  const all = REAL.length > 0 ? REAL : EXAMPLES;',
    '  const [showAll, setShowAll] = useState(false);',
    '  return useMemo(() => {',
    '    const products = showAll ? all : all.slice(0, limit);',
    '    const categories = [...new Set(all.map((p) => p.category).filter((c): c is string => !!c))];',
    '    const groups = categories.length === 0',
    '      ? [{ name: null as string | null, products }]',
    '      : [...categories.map((c) => ({ name: c as string | null, products: products.filter((p) => p.category === c) })),',
    '          { name: null as string | null, products: products.filter((p) => !p.category) }].filter((g) => g.products.length > 0);',
    '    return { products, all, categories, groups, hiddenCount: all.length - products.length, showAll, setShowAll, loading: false, formatPrice };',
    '  }, [all, limit, showAll]);',
    '}',
    '',
  ].join('\n');
}
