/**
 * K4b (2026-10-18, Samuel): todo lo que hace el formulario de productos se puede
 * hacer hablando — agregar, editar, quitar, reordenar, foto adjunta, categoría —
 * con el MISMO candado de los datos: el clasificador PROPONE operaciones y Wyrd
 * las verifica contra ESE mensaje. Los valores salen literales del mensaje; la
 * edición encuentra el producto por su nombre y, si hay más de uno posible,
 * pregunta en vez de adivinar. "Escríbeme descripciones" es un pedido explícito:
 * la IA las redacta (con el nivel 1 aplicando) y se guardan.
 */
import { cleanProducts, cleanVariants, parsePrice } from './catalog.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const said = (message, value) => {
  const v = norm(value);
  return v.length >= 2 && norm(message).includes(v);
};
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Un precio dicho en el mensaje: sus dígitos tienen que estar tal cual. */
function priceSaid(message, raw) {
  const price = parsePrice(raw);
  if (price === null) return null;
  const digits = String(raw).replace(/[^\d]/g, '');
  return digits && String(message).replace(/[^\d]/g, ' ').split(/\s+/).includes(digits) || String(message).includes(String(raw).trim())
    ? price : null;
}

/**
 * El producto al que se refiere `match`: mismo nombre, o el único cuyo nombre
 * contiene todas sus palabras. Varios → ambiguo (se pregunta).
 * @returns {{ product?: object, candidates: object[] }}
 */
export function findProduct(products, match) {
  const m = norm(match);
  if (!m) return { candidates: [] };
  const exact = products.filter((p) => norm(p.name) === m);
  if (exact.length === 1) return { product: exact[0], candidates: exact };
  const words = m.split(' ').filter((w) => w.length >= 3);
  const partial = products.filter((p) => {
    const n = norm(p.name);
    return words.length > 0 && words.every((w) => n.includes(w.replace(/s$/, '')));
  });
  return partial.length === 1 ? { product: partial[0], candidates: partial } : { candidates: exact.length ? exact : partial };
}

const DESCRIBE_RE = /\b(escrib\w*|redact\w*|genera\w*|crea\w*|haz\w*|pon\w*|agrega\w*|write|draft|create|add)\b.{0,40}\bdescripci\w*|\bdescribe\w*|\bdescriptions?\b/;

/**
 * Las operaciones del clasificador que el mensaje respalda.
 * @returns {{ ops: object[], ambiguous: { match: string, names: string[] }[], notFound: string[], describe: string[] | null }}
 */
export function verifyProductOps(message, raw, products, opts = {}) {
  const list = Array.isArray(raw) ? raw : [];
  const ops = [];
  const ambiguous = [];
  const notFound = [];
  let describe = null;
  const resolve = (match) => {
    if (!str(match) || !said(message, match)) return null;
    const { product, candidates } = findProduct(products, match);
    if (product) return product;
    if (candidates.length > 1) ambiguous.push({ match, names: candidates.map((c) => c.name) });
    else notFound.push(match);
    return null;
  };
  const fields = (o) => ({
    ...(str(o.name) && said(message, o.name) ? { name: str(o.name) } : {}),
    ...(o.price !== undefined && o.price !== null && priceSaid(message, o.price) !== null ? { price: priceSaid(message, o.price) } : {}),
    ...(str(o.category) && said(message, o.category) ? { category: str(o.category) } : {}),
    ...(str(o.description) && said(message, o.description) ? { description: str(o.description) } : {}),
    // K5: tamaños o sabores dichos en el mensaje; un precio de variante, sólo si está tal cual.
    ...variantsOf(o.variants),
    ...(Array.isArray(o.remove_variants) && o.remove_variants.some((n) => str(n) && said(message, n))
      ? { removeVariants: o.remove_variants.filter((n) => str(n) && said(message, n)).map((n) => str(n)) } : {}),
  });
  function variantsOf(list) {
    const kept = (Array.isArray(list) ? list : [])
      .filter((v) => v && str(v.name) && said(message, v.name))
      .map((v) => ({ name: str(v.name), price: v.price !== undefined && v.price !== null ? priceSaid(message, v.price) : null }));
    return kept.length > 0 ? { variants: kept } : {};
  }
  for (const o of list) {
    if (!o || typeof o !== 'object') continue;
    switch (o.op) {
      case 'add': {
        const f = fields(o);
        if (f.name) ops.push({ op: 'add', ...f });
        break;
      }
      case 'edit': {
        const p = resolve(o.match);
        const f = fields(o);
        if (p && Object.keys(f).length > 0) ops.push({ op: 'edit', id: p.id, ...f });
        break;
      }
      case 'remove': {
        const p = resolve(o.match);
        if (p) ops.push({ op: 'remove', id: p.id });
        break;
      }
      case 'move': {
        const p = resolve(o.match);
        const to = o.to === 'first' || o.to === 'last' ? o.to : Number.isInteger(o.to) && o.to >= 1 ? o.to : null;
        if (p && to !== null) ops.push({ op: 'move', id: p.id, to });
        break;
      }
      case 'photo': {
        const p = resolve(o.match);
        if (p && opts.photoUrl) ops.push({ op: 'photo', id: p.id, photo: opts.photoUrl });
        break;
      }
      case 'describe': {
        // Pedido explícito ("escríbeme descripciones", o "sí" justo después de que Wyrd lo
        // ofreció): la IA escribe; sin pedido, nada.
        // describeAnswered: "sí" a esa pregunta de la cola ("las dos", "la 2").
        if (!DESCRIBE_RE.test(norm(message)) && !(opts.describeOffered && isAffirmative(message)) && !opts.describeAnswered) break;
        if (str(o.match)) {
          const p = resolve(o.match);
          if (p) describe = [...(describe ?? []), p.id];
        } else {
          describe = products.map((p) => p.id);
        }
        break;
      }
      default:
        break;
    }
  }
  return { ops, ambiguous, notFound, describe };
}

/**
 * Aplica las operaciones verificadas. Devuelve la lista nueva y lo que cambió
 * (para el mensaje "Guardé…" y Deshacer).
 * @returns {{ products: object[], changes: { op: string, name: string, detail?: object }[] }}
 */
export function applyProductOps(products, ops) {
  let next = products.map((p) => ({ ...p }));
  const changes = [];
  const byId = (id) => next.findIndex((p) => p.id === id);
  for (const o of ops) {
    if (o.op === 'add') {
      const exists = next.find((p) => norm(p.name) === norm(o.name));
      if (exists) continue;
      next.push({ id: undefined, name: o.name, description: o.description ?? null, price: o.price ?? null, category: o.category ?? null, photo: null, variants: o.variants ?? [] });
      next = cleanProducts(next);
      changes.push({ op: 'add', name: o.name });
      continue;
    }
    const i = byId(o.id);
    if (i === -1) continue;
    const name = next[i].name;
    if (o.op === 'edit') {
      const { op: _op, id: _id, variants, removeVariants, ...patch } = o;
      // K5: las variantes nuevas se SUMAN (la misma con otro precio la actualiza); quitar es aparte.
      let v = [...(next[i].variants ?? [])];
      for (const nv of variants ?? []) {
        const at = v.findIndex((x) => norm(x.name) === norm(nv.name));
        if (at === -1) v.push(nv);
        else v[at] = { ...v[at], price: nv.price ?? v[at].price };
      }
      v = cleanVariants(v);
      if (removeVariants) v = v.filter((x) => !removeVariants.some((r) => norm(r) === norm(x.name)));
      next[i] = { ...next[i], ...patch, variants: v };
      changes.push({ op: 'edit', name, detail: patch });
    } else if (o.op === 'remove') {
      next.splice(i, 1);
      changes.push({ op: 'remove', name });
    } else if (o.op === 'move') {
      const [item] = next.splice(i, 1);
      const at = o.to === 'first' ? 0 : o.to === 'last' ? next.length : Math.min(next.length, o.to - 1);
      next.splice(at, 0, item);
      changes.push({ op: 'move', name, detail: { to: o.to } });
    } else if (o.op === 'photo') {
      const { illustration: _ill, ...rest } = next[i];
      next[i] = { ...rest, photo: o.photo };
      changes.push({ op: 'photo', name });
    }
  }
  return { products: cleanProducts(next), changes };
}

/** "¿Mensaje sólo de productos?" — entonces no se gasta una generación. */
export function productsOnly(verified, intentFactsOnly) {
  return intentFactsOnly === true && (verified.ops.length > 0 || verified.describe !== null);
}

// Palabras de construir/diseñar: si aparecen, el mensaje también pide cambiar el sitio.
const SITE_WORK_RE = /\b(sitio\w*|web\w*|seccion\w*|pagina\w*|disen\w*|redisen\w*|color\w*|fuente\w*|tipografi\w*|boton\w*|menu|hero|portada|banner|estilo\w*|layout|galeria|plantilla|animaci\w*|fondo|tamano|grande|pequen\w*|section|page|design|colou?rs?|font|button|style|bigger|smaller)\b/;

/**
 * Cinturón sin IA (como factsOnlyMessage de K3b): un mensaje que sólo cambia
 * productos no gasta una generación aunque el clasificador diga otra cosa. Se
 * equivoca hacia construir: ante palabras de diseño o una pregunta, construye.
 */
export function productsOnlyMessage(message) {
  const m = norm(message);
  return !!m && !m.includes('?') && !SITE_WORK_RE.test(m);
}

const AFFIRM_RE = /^(si|claro|dale|va|ok|okay|sale|por favor|porfa|yes|sure|please|adelante|hazlo|de acuerdo)\b/;

/** "Sí", "claro", "dale"… (la respuesta a un ofrecimiento de Wyrd). */
export function isAffirmative(message) {
  return AFFIRM_RE.test(norm(message).replace(/^[¡!.,\s]+/, ''));
}

const NEGATIVE_RE = /^(no|nop|nel|no gracias|ahorita no|despues|luego|mejor no|no thanks|nope|not now|later)\b/;

/**
 * Una sola pregunta abierta por mensaje (2026-10-18, Samuel): un mensaje CORTO de
 * sí o no se resuelve contra ella sin IA. Más de 4 palabras ("sí, y además cambia
 * el color") ya es un pedido: va normal.
 * @returns {'yes' | 'no' | null}
 */
export function shortReply(message) {
  const m = norm(message).replace(/^[¡!.,\s]+|[!.,\s]+$/g, '');
  if (!m || m.split(' ').length > 4) return null;
  if (NEGATIVE_RE.test(m)) return 'no';
  return isAffirmative(m) ? 'yes' : null;
}

