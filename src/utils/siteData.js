/**
 * Datos del negocio: reales o pendientes, nunca inventados (K2, 2026-10-16).
 *
 * Antes el brief le pedía a la IA "datos de contacto que suenen reales" y la
 * plantilla rellenaba lo que faltara con '+1 (555)…' / 'hello@example.com'; en
 * Pan de Casa (7aee7aa7) salieron calle, teléfono, horario y un WhatsApp falsos.
 * Ahora:
 *  - `src/data/site.json` es la fuente y SÓLO la escribe Wyrd (brief, formulario
 *    de pendientes). `src/data/site.ts` y `src/components/SiteFact.tsx` se
 *    generan de él después de cada respuesta de la IA (como theme.css).
 *  - Candado sin IA: un dato sólo queda si está en el pedido del usuario.
 *  - Lo que falta queda `null` = pendiente; `<SiteFact field>` lo muestra como
 *    `[Tu teléfono]` sin enlace, en el idioma del sitio. "No aplica" lo quita.
 */

import { unstatedClaims, visibleTexts } from './siteContent.js';
import { functionKindOf } from './briefComposition.js';
import { effectivePrivacyUrl } from './privacyNotice.js';
import { CATALOG_TS, CATALOG_EXAMPLES, EMPTY_EXAMPLES_TS, renderCatalogTs, cleanProducts, cleanShipping, parsePrice, currencyFor, currencyOf, productsWithoutPhoto } from './catalog.js';
import { CART_TSX_PATH, CHECKOUT_PATH, CART_TSX, CHECKOUT_TS } from './cart.js';

export const SITE_JSON = 'src/data/site.json';
export const SITE_TS = 'src/data/site.ts';
export const SITE_FACT = 'src/components/SiteFact.tsx';
/** Datos que el dueño puede marcar "No aplica": su línea va dentro de <SiteFactBlock>. */
export const BLOCK_FIELDS = ['phone', 'whatsapp', 'email', 'address', 'city', 'map', 'hours', 'social',
  'instagram', 'facebook', 'tiktok', 'x', 'linkedin', 'youtube'];

/** Archivos que la IA no escribe (el plan los descarta; se regeneran). */
// K4: catalog.ts también es de Wyrd (la IA no lo escribe); catalog.examples.ts sí lo escribe la IA.
export const SITE_DATA_FILES = [SITE_JSON, SITE_TS, SITE_FACT, CATALOG_TS, CART_TSX_PATH, CHECKOUT_PATH];

export const SOCIAL_NETWORKS = ['instagram', 'facebook', 'tiktok', 'x', 'linkedin', 'youtube'];
/** Lo que todo negocio tiene: si falta, pendiente (placeholder + aviso). */
export const PENDING_FIELDS = ['name', 'phone', 'whatsapp', 'email', 'address', 'hours', 'social', 'logo'];

const PENDING_LABELS = {
  es: {
    name: 'Nombre de tu negocio', phone: 'Tu teléfono', whatsapp: 'Tu WhatsApp', email: 'Tu correo',
    address: 'Tu dirección', hours: 'Tu horario', social: 'Tus redes sociales', logo: 'Tu logo',
    hoursDays: 'Qué días abres', country: 'Tu país', waCode: 'El código de país de tu WhatsApp',
  },
  en: {
    name: 'Your business name', phone: 'Your phone', whatsapp: 'Your WhatsApp', email: 'Your email',
    address: 'Your address', hours: 'Your hours', social: 'Your social media', logo: 'Your logo',
    hoursDays: 'Which days you open', country: 'Your country', waCode: 'Your WhatsApp country code',
  },
};

/** Nombre legible de un dato pendiente, en el idioma del sitio. */
export function pendingLabel(field, lang = 'es') {
  return (PENDING_LABELS[lang] ?? PENDING_LABELS.es)[field] ?? field;
}

// ---------------------------------------------------------------------------
// Candado: el dato sólo queda si el pedido lo dice
// ---------------------------------------------------------------------------

const onlyDigits = (s) => String(s ?? '').replace(/\D/g, '');
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Teléfono / WhatsApp: sus últimos 8 dígitos (o todos, si tiene menos) están seguidos en el pedido. */
export function phoneStated(value, prompt) {
  const d = onlyDigits(value);
  if (d.length < 7) return false;
  const tail = d.slice(-Math.min(8, d.length));
  // Los dígitos del pedido, uniendo los separadores típicos dentro de un número.
  const runs = String(prompt ?? '').match(/\+?\d[\d\s().-]{5,}\d/g) ?? [];
  return runs.some((r) => onlyDigits(r).includes(tail));
}

export function emailStated(value, prompt) {
  const v = norm(value).trim();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) && norm(prompt).includes(v);
}

/** Red social: el usuario (handle) aparece en el pedido. */
export function socialStated(value, prompt) {
  const v = String(value ?? '').trim();
  if (!v) return false;
  const handle = v.replace(/^https?:\/\/(www\.)?[^/]+\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');
  if (handle.length < 2) return false;
  return norm(prompt).includes(norm(handle));
}

/** Calle: su número y alguna palabra de 4+ letras aparecen en el pedido. */
export function streetStated(value, prompt) {
  const p = norm(prompt);
  const v = norm(value);
  if (!v.trim()) return false;
  const nums = v.match(/\d+/g) ?? [];
  const words = (v.match(/[a-z]{4,}/g) ?? []).filter((w) => !['calle', 'avenida', 'street', 'colonia', 'local'].includes(w));
  return nums.length > 0 && nums.every((n) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(p)) && words.some((w) => p.includes(w));
}

/** Ciudad / país: aparece tal cual (sin acentos) en el pedido. */
export function placeStated(value, prompt) {
  const v = norm(value).trim();
  return v.length >= 3 && norm(prompt).includes(v);
}

/** Horario: el pedido trae al menos una hora ("9:00", "9 am", "10 a 18 h", "de 9 a 6"). */
export function hoursStated(prompt) {
  return /\b\d{1,2}(:\d{2})\b|\b\d{1,2}\s?(am|pm|a\.m\.|p\.m\.|hrs?|h)\b|\b(de|from)\s+\d{1,2}\s+(a|to)\s+\d{1,2}\b/i.test(String(prompt ?? ''));
}

/** Una hora del horario ("18:00"): su número está en el pedido ("a las 6" vale por 18). */
export function timeStated(value, prompt) {
  const m = /^\s*(\d{1,2})/.exec(String(value ?? ''));
  if (!m) return false;
  const h = Number(m[1]);
  const alts = new Set([h, h > 12 ? h - 12 : h + 12]);
  return [...alts].some((n) => new RegExp(`(^|\\D)0?${n}(\\D|$)`).test(String(prompt ?? '')));
}

const DAY_TOKEN_RE = /\b(lun|mar|mie|jue|vie|sab|dom|mon|tue|wed|thu|fri|sat|sun|diario|daily|todos los dias|every ?day|entre semana|weekdays?|fines? de semana|weekends?)/g;

/** Los días del horario: cada día que nombra está en el pedido (si no, el horario va sin días). */
export function daysStated(value, prompt) {
  const v = norm(value).trim();
  if (!v) return false;
  const p = norm(prompt);
  const tokens = v.match(DAY_TOKEN_RE) ?? [];
  if (tokens.length === 0) return p.includes(v);
  return tokens.every((tok) => (tok.length <= 3 ? new RegExp(`\\b${tok}`).test(p) : p.includes(tok)));
}

/** Nombres de proyecto que no son una marca. */
const GENERIC_NAME_RE = /^(prueba|test|demo|ejemplo|example|sample|mi (sitio|web|pagina|proyecto|negocio|tienda|empresa)|my (site|website|page|project|business|shop|company)|proyecto( nuevo)?|nuevo proyecto|new project|untitled|sin titulo|sitio( web)?|website|landing( page)?|pagina|borrador|draft|asdf+|qwerty|xxx+|aaa+)(\s*[-_#]?\s*\d+)?$/i;

export function isGenericName(name) {
  const n = norm(name).trim().replace(/\s+/g, ' ');
  return !n || n.length < 2 || GENERIC_NAME_RE.test(n) || /^\d+$/.test(n);
}

/**
 * Nombre de la marca: el que el pedido escribe (si la IA lo extrajo y aparece
 * literal), si no el del proyecto; si el del proyecto es genérico → null (pendiente).
 */
export function brandNameFor({ prompt, aiName, projectName }) {
  if (aiName && placeStated(aiName, prompt) && !isGenericName(aiName)) return String(aiName).trim();
  if (projectName && !isGenericName(projectName)) return String(projectName).trim();
  return null;
}

/**
 * Lo que la IA propuso (facts del brief), filtrado por el candado. Todo lo que
 * el pedido no respalda queda null. `raw` puede venir incompleto o mal formado.
 */
export function factsStatedIn(prompt, raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const str = (x) => (typeof x === 'string' && x.trim() ? x.trim() : null);
  const keep = (x, ok) => (str(x) && ok(str(x)) ? str(x) : null);
  const addr = f.address && typeof f.address === 'object' ? f.address : {};
  // Las horas deben estar en el pedido; días que el pedido no nombra → sin días
  // ("Abrimos de 8 a 19" no dice "Lun–Sáb": eso lo inventaría la IA).
  const hours = Array.isArray(f.hours) && hoursStated(prompt)
    ? f.hours.filter((h) => h && str(h.open) && str(h.close) && timeStated(h.open, prompt) && timeStated(h.close, prompt))
      .map((h) => ({ days: str(h.days) && daysStated(h.days, prompt) ? str(h.days) : '', open: str(h.open), close: str(h.close) }))
    : [];
  const social = {};
  const rawSocial = f.social && typeof f.social === 'object' ? f.social : {};
  for (const net of SOCIAL_NETWORKS) social[net] = keep(rawSocial[net], (v) => socialStated(v, prompt));
  return {
    phone: keep(f.phone, (v) => phoneStated(v, prompt)),
    whatsapp: keep(f.whatsapp, (v) => phoneStated(v, prompt)),
    email: keep(f.email, (v) => emailStated(v, prompt)),
    address: {
      street: keep(addr.street, (v) => streetStated(v, prompt)),
      city: keep(addr.city, (v) => placeStated(v, prompt)),
      country: keep(addr.country, (v) => placeStated(v, prompt)),
    },
    hours: hours.length > 0 ? hours : null,
    social,
  };
}

/** Qué quitó el candado (para la consola): campos que la IA llenó y no estaban en el pedido. */
export function droppedFacts(raw, kept) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const out = [];
  const had = (x) => typeof x === 'string' && x.trim();
  if (had(f.phone) && !kept.phone) out.push('phone');
  if (had(f.whatsapp) && !kept.whatsapp) out.push('whatsapp');
  if (had(f.email) && !kept.email) out.push('email');
  if (had(f.address?.street) && !kept.address.street) out.push('street');
  if (Array.isArray(f.hours) && f.hours.length > 0 && !kept.hours) out.push('hours');
  for (const net of SOCIAL_NETWORKS) if (had(f.social?.[net]) && !kept.social[net]) out.push(net);
  return out;
}

// ---------------------------------------------------------------------------
// Enlace de WhatsApp (2026-10-17, Samuel): wa.me necesita el código de país.
// Se normaliza al GENERAR el enlace (site.ts), no al guardar: el número se sigue
// mostrando como el usuario lo escribió. Sin país (y sin "+código") → no hay
// enlace: el botón cuenta como pendiente, nunca un enlace roto.
// ---------------------------------------------------------------------------

/** País (como lo escriba el usuario, sin acentos) → [código, dígitos del número nacional]. */
const COUNTRY_DIAL = {
  mexico: ['52', 10], mx: ['52', 10],
  'estados unidos': ['1', 10], eeuu: ['1', 10], 'ee uu': ['1', 10], usa: ['1', 10], us: ['1', 10], 'united states': ['1', 10],
  canada: ['1', 10], 'puerto rico': ['1', 10], 'republica dominicana': ['1', 10], 'dominican republic': ['1', 10],
  espana: ['34', 9], spain: ['34', 9], argentina: ['54', 10], colombia: ['57', 10], chile: ['56', 9], peru: ['51', 9],
  ecuador: ['593', 9], venezuela: ['58', 10], uruguay: ['598', 8], paraguay: ['595', 9], bolivia: ['591', 8],
  guatemala: ['502', 8], 'el salvador': ['503', 8], honduras: ['504', 8], nicaragua: ['505', 8], 'costa rica': ['506', 8],
  panama: ['507', 8], cuba: ['53', 8],
};

/** Los dígitos para wa.me (con código de país), o null si no se puede saber. */
export function whatsappNumber(raw, country) {
  const text = String(raw ?? '').trim();
  const d = onlyDigits(text);
  if (d.length < 7) return null;
  if (text.startsWith('+')) return d;
  if (text.startsWith('00')) return d.slice(2);
  const dial = COUNTRY_DIAL[norm(country).replace(/[.]/g, '').trim()];
  if (!dial) return null;
  const [code, national] = dial;
  if (d.length === national) return code + d;
  if (d.length === code.length + national && d.startsWith(code)) return d;
  return null;
}

// ---------------------------------------------------------------------------
// site.json
// ---------------------------------------------------------------------------

/** El site.json de un proyecto nuevo, desde el brief ya pasado por el candado. */
export function buildSiteData({ name, tagline, facts, lang }) {
  const f = facts ?? factsStatedIn('', {});
  return {
    version: 1,
    lang: lang === 'en' ? 'en' : 'es',
    name: name ?? null,
    tagline: tagline ?? null,
    phone: f.phone ?? null,
    whatsapp: f.whatsapp ?? null,
    email: f.email ?? null,
    address: { street: f.address?.street ?? null, city: f.address?.city ?? null, country: f.address?.country ?? null },
    hours: f.hours ?? null,
    social: Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, f.social?.[n] ?? null])),
    logo: null,
    notApplicable: [],
  };
}

/** Lee site.json; null si no existe o no se entiende (proyecto viejo: no se toca). */
export function parseSiteData(json) {
  if (typeof json !== 'string' || !json.trim()) return null;
  try {
    const d = JSON.parse(json);
    return d && typeof d === 'object' && d.version === 1 ? d : null;
  } catch {
    return null;
  }
}

/**
 * Pendientes en orden. Además de los campos: 'hoursDays' (hay hora pero no qué
 * días) y, cuando el WhatsApp no puede tener enlace, 'country' (falta el país —
 * pendiente con nombre propio, 2026-10-17 Samuel) o 'waCode' (hay país pero no
 * se reconoce: hay que escribir el número con +código). Son parte de su campo
 * para "No aplica".
 */
const PENDING_ORDER = ['name', 'phone', 'whatsapp', 'country', 'waCode', 'email', 'address', 'hours', 'hoursDays', 'social', 'logo'];
const PENDING_GROUP = { country: 'whatsapp', waCode: 'whatsapp', hoursDays: 'hours' };

/** Datos pendientes (sin los marcados "No aplica"). */
export function pendingFields(data) {
  if (!data) return [];
  const na = new Set(data.notApplicable ?? []);
  const hasHours = !!data.hours && data.hours.length > 0;
  const needsCode = !!data.whatsapp && !whatsappNumber(data.whatsapp, data.address?.country);
  // K4: con precios, el país da la moneda ($ en México, € en España).
  const needsCurrency = (data.products ?? []).some((p) => p && p.price !== null && p.price !== undefined) && !currencyOf(data);
  const missing = {
    name: !data.name,
    phone: !data.phone,
    whatsapp: !data.whatsapp,
    country: (needsCode || needsCurrency) && !String(data.address?.country ?? '').trim(),
    waCode: needsCode && !!String(data.address?.country ?? '').trim(),
    email: !data.email,
    address: !data.address?.street,
    hours: !hasHours,
    hoursDays: hasHours && data.hours.some((h) => !String(h.days ?? '').trim()),
    social: !SOCIAL_NETWORKS.some((n) => data.social?.[n]),
    logo: !data.logo,
  };
  return PENDING_ORDER.filter((f) => missing[f] && !na.has(PENDING_GROUP[f] ?? f));
}

// ---------------------------------------------------------------------------
// Archivos generados
// ---------------------------------------------------------------------------

const lit = (v) => (v === null || v === undefined ? 'null' : JSON.stringify(v));

/** src/data/site.ts: espejo de site.json para que el código lo importe con tipos. */
export function renderSiteTs(data) {
  const hours = data.hours && data.hours.length > 0
    ? `[\n${data.hours.map((h) => `    { days: ${lit(h.days)}, open: ${lit(h.open)}, close: ${lit(h.close)} },`).join('\n')}\n  ]`
    : 'null';
  return [
    '// GENERADO POR WYRD desde src/data/site.json — no se edita a mano ni con IA:',
    '// cualquier cambio aquí se pierde. Los datos de contacto se muestran con',
    '// <SiteFact field="…" /> (src/components/SiteFact.tsx). null = dato pendiente.',
    'export interface SiteHours { days: string; open: string; close: string }',
    '',
    'export const siteInfo = {',
    `  name: ${lit(data.name)} as string | null,`,
    `  tagline: ${lit(data.tagline)} as string | null,`,
    `  phone: ${lit(data.phone)} as string | null,`,
    `  whatsapp: ${lit(data.whatsapp)} as string | null,`,
    `  email: ${lit(data.email)} as string | null,`,
    '  address: {',
    `    street: ${lit(data.address?.street)} as string | null,`,
    `    city: ${lit(data.address?.city)} as string | null,`,
    `    country: ${lit(data.address?.country)} as string | null,`,
    '  },',
    `  hours: ${hours} as readonly SiteHours[] | null,`,
    '  social: {',
    ...SOCIAL_NETWORKS.map((n) => `    ${n}: ${lit(data.social?.[n])} as string | null,`),
    '  },',
    `  logo: ${lit(data.logo)} as string | null,`,
    `  privacyUrl: ${lit(data.privacyUrl ?? null)} as string | null,`,
    '};',
    '',
    '/** Enlaces armados por Wyrd (WhatsApp con código de país); null = no se puede armar. */',
    'export const siteLinks = {',
    `  whatsapp: ${lit(data.whatsapp && whatsappNumber(data.whatsapp, data.address?.country) ? 'https://wa.me/' + whatsappNumber(data.whatsapp, data.address?.country) : null)} as string | null,`,
    '};',
    '',
    `export const siteLang: 'es' | 'en' = ${lit(data.lang === 'en' ? 'en' : 'es')};`,
    `export const siteNotApplicable: readonly string[] = ${JSON.stringify(data.notApplicable ?? [])};`,
    `export const sitePending: readonly string[] = ${JSON.stringify(pendingFields(data))};`,
    '',
    'export type SiteInfo = typeof siteInfo;',
    '',
  ].join('\n');
}

/** src/components/SiteFact.tsx: el único sitio que muestra datos de contacto. */
export const SITE_FACT_TSX = `// GENERADO POR WYRD — no se edita. Muestra un dato del negocio: el real con su
// enlace, o un pendiente visible ([Tu teléfono]) SIN enlace. "No aplica" → nada.
// Un botón (label) con el dato pendiente: en la vista previa se ve con su texto,
// borde punteado y "Falta tu WhatsApp"; en el sitio publicado NO se muestra.
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { siteInfo, siteLang, siteNotApplicable, siteLinks } from '@/data/site';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type SiteFactField =
  | 'name' | 'tagline' | 'phone' | 'whatsapp' | 'email' | 'address' | 'city' | 'hours'
  | 'social' | 'instagram' | 'facebook' | 'tiktok' | 'x' | 'linkedin' | 'youtube' | 'map' | 'logo';

const PENDING: Record<'es' | 'en', Record<string, string>> = ${JSON.stringify(
  Object.fromEntries(Object.entries(PENDING_LABELS).map(([l, m]) => [l, Object.fromEntries(Object.entries(m).map(([k, v]) => [k, `[${v}]`]))])),
)};
const NETWORKS = ['instagram', 'facebook', 'tiktok', 'x', 'linkedin', 'youtube'] as const;
const NETWORK_LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube' };
const NETWORK_URL: Record<string, string> = {
  instagram: 'https://instagram.com/', facebook: 'https://facebook.com/', tiktok: 'https://tiktok.com/@',
  x: 'https://x.com/', linkedin: 'https://linkedin.com/in/', youtube: 'https://youtube.com/@',
};

/** El grupo de un campo para "No aplica" (city/map dependen de la dirección). */
const GROUP: Record<string, string> = { city: 'address', map: 'address', instagram: 'social', facebook: 'social', tiktok: 'social', x: 'social', linkedin: 'social', youtube: 'social' };

/** false si el dueño marcó "No aplica": la sección o línea de ese dato no se construye. */
export function siteFactApplies(field: SiteFactField): boolean {
  return !siteNotApplicable.includes(GROUP[field] ?? field);
}

/** ¿El dato es real (no pendiente)? Para decidir layouts; el texto siempre con <SiteFact>. */
export function siteFactIsReal(field: SiteFactField): boolean {
  switch (field) {
    case 'address': return !!siteInfo.address.street;
    case 'map': return !!(siteInfo.address.street && siteInfo.address.city);
    case 'city': return !!siteInfo.address.city;
    case 'hours': return !!(siteInfo.hours && siteInfo.hours.length > 0);
    case 'social': return NETWORKS.some((n) => !!siteInfo.social[n]);
    case 'instagram': case 'facebook': case 'tiktok': case 'x': case 'linkedin': case 'youtube':
      return !!siteInfo.social[field];
    default: return !!(siteInfo as unknown as Record<string, unknown>)[field];
  }
}

// Sin opacidad: el pendiente se lee con el mismo contraste que el texto de alrededor.
const pendingStyle: CSSProperties = { borderBottom: '1px dashed currentColor', fontStyle: 'italic' };
// El aviso va DENTRO del botón (borde del color de su texto): se ve igual sobre fondo claro, oscuro o foto.
const pendingCtaStyle: CSSProperties = { outline: '1.5px dashed currentColor', outlineOffset: -5, cursor: 'help' };
const MISSING: Record<'es' | 'en', Record<string, string>> = ${JSON.stringify({
  es: { phone: 'Falta tu teléfono', whatsapp: 'Falta tu WhatsApp', country: 'Falta tu país para el enlace de WhatsApp', waCode: 'Falta el código de país de tu WhatsApp', email: 'Falta tu correo', social: 'Falta esta red social' },
  en: { phone: 'Your phone is missing', whatsapp: 'Your WhatsApp is missing', country: 'Your country for the WhatsApp link is missing', waCode: 'Your WhatsApp country code is missing', email: 'Your email is missing', social: 'This social account is missing' },
})};

/** La vista previa de Wyrd (iframe srcdoc) y sus copias de medición; el sitio publicado no. */
const IN_PREVIEW = typeof window !== 'undefined' && window.location.protocol === 'about:';

/** Atributos nativos (id, style, aria-*, data-*, onClick…) que pasan al elemento que se pinta. */
type Attrs = Omit<HTMLAttributes<HTMLElement>, 'children' | 'className'>;

function Pending({ field, className, attrs }: { field: string; className?: string; attrs?: Attrs }) {
  const key = GROUP[field] === 'social' ? 'social' : field;
  return <span {...attrs} data-pending={key} className={className} style={{ ...attrs?.style, ...pendingStyle }}>{PENDING[siteLang][key] ?? '[…]'}</span>;
}

/**
 * Teléfono, WhatsApp, correo o red social: enlace real; si falta, el pendiente.
 * Con label es un botón/CTA: pendiente → vista previa con su texto y borde
 * punteado; publicado → nada (un botón muerto parece un sitio roto).
 */
function ContactLink({ field, href, value, label, variant, buttonVariant, className, external, noLinkReason, attrs }: {
  field: string; href: string; value: string | null; label?: ReactNode; variant?: 'text' | 'button';
  buttonVariant?: 'default' | 'outline' | 'secondary'; className?: string; external?: boolean;
  /** Hay dato pero no se puede armar el enlace (WhatsApp sin país): texto sin enlace; botón pendiente. */
  noLinkReason?: string;
  attrs?: Attrs;
}) {
  const cls = cn(variant === 'button' && buttonVariants({ variant: buttonVariant ?? 'default' }), className);
  const ctaStyle = { ...attrs?.style, ...pendingCtaStyle };
  if (value && noLinkReason) {
    if (label === undefined || label === null) return <span {...attrs} className={className}>{value}</span>;
    if (!IN_PREVIEW) return null;
    return <span {...attrs} data-pending={noLinkReason} data-pending-cta="1" title={MISSING[siteLang][noLinkReason]} className={cls} style={ctaStyle}>{label}</span>;
  }
  if (value) {
    return external
      ? <a {...attrs} href={href} target="_blank" rel="noopener noreferrer" className={cls}>{label ?? value}</a>
      : <a {...attrs} href={href} className={cls}>{label ?? value}</a>;
  }
  const key = GROUP[field] === 'social' ? 'social' : field;
  if (label !== undefined && label !== null) {
    if (!IN_PREVIEW) return null;
    return <span {...attrs} data-pending={key} data-pending-cta="1" title={MISSING[siteLang][key] ?? PENDING[siteLang][key]} className={cls} style={ctaStyle}>{label}</span>;
  }
  return <Pending field={field} className={className} attrs={attrs} />;
}

const networkHref = (net: string, value: string) =>
  /^https?:\\/\\//i.test(value) ? value : NETWORK_URL[net] + value.replace(/^@/, '');

// Atributos nativos (2026-10-18, check de 8815b525): la IA le pasa className,
// style, id… como a cualquier elemento; si la pieza no los acepta, Publicar
// fallaba por tipos y la IA no podía arreglarlo (la pieza es de Wyrd).
export interface SiteFactProps extends Attrs {
  field: SiteFactField;
  className?: string;
  /** Texto del enlace o botón (p. ej. "Hacer un pedido"). Con label, un dato pendiente no se publica. */
  label?: ReactNode;
  /** 'button': el estilo de botón del tema (Button de la plantilla), sin pasar clases. */
  variant?: 'text' | 'button';
  buttonVariant?: 'default' | 'outline' | 'secondary';
}

export function SiteFact({ field, className, label, variant, buttonVariant, ...attrs }: SiteFactProps) {
  const link = { label, variant, buttonVariant, className, attrs };
  if (!siteFactApplies(field)) return null;
  const s = siteInfo;
  switch (field) {
    case 'name':
      return s.name ? <span {...attrs} className={className}>{s.name}</span> : <Pending field="name" className={className} attrs={attrs} />;
    case 'tagline':
      return s.tagline ? <span {...attrs} className={className}>{s.tagline}</span> : null;
    case 'logo':
      // Sin logo: el nombre en texto (es un dato real), nunca un recuadro [Tu logo].
      if (s.logo) return <img {...attrs} src={s.logo} alt={s.name ?? ''} className={className} />;
      return s.name ? <span {...attrs} className={className}>{s.name}</span> : <Pending field="name" className={className} attrs={attrs} />;
    case 'phone':
      return <ContactLink field="phone" value={s.phone} href={'tel:' + (s.phone ?? '').replace(/[^\\d+]/g, '')} {...link} />;
    case 'whatsapp':
      return <ContactLink field="whatsapp" value={s.whatsapp} href={siteLinks.whatsapp ?? ''}
        noLinkReason={s.whatsapp && !siteLinks.whatsapp ? (s.address.country ? 'waCode' : 'country') : undefined} external {...link} />;
    case 'email':
      return <ContactLink field="email" value={s.email} href={'mailto:' + (s.email ?? '')} {...link} />;
    case 'city':
      return s.address.city ? <span {...attrs} className={className}>{s.address.city}</span> : null;
    case 'address': {
      const place = [s.address.city, s.address.country].filter(Boolean).join(', ');
      if (!s.address.street) {
        return <span {...attrs} className={className}><Pending field="address" />{place ? ', ' + place : ''}</span>;
      }
      return <span {...attrs} className={className}>{[s.address.street, place].filter(Boolean).join(', ')}</span>;
    }
    case 'map': {
      // Sin dirección real no hay mapa: nunca una ubicación aproximada.
      if (!s.address.street || !s.address.city) return null;
      const q = encodeURIComponent([s.address.street, s.address.city, s.address.country].filter(Boolean).join(', '));
      return (
        <iframe
          {...attrs}
          title={s.name ?? 'map'}
          src={'https://www.google.com/maps?q=' + q + '&output=embed'}
          className={className}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      );
    }
    case 'hours':
      if (!s.hours || s.hours.length === 0) return <Pending field="hours" className={className} attrs={attrs} />;
      return (
        <ul {...attrs} className={className}>
          {s.hours.map((h, i) => (
            <li key={i}>{h.days ? <span>{h.days}</span> : <Pending field="hoursDays" />} <span>{h.open} – {h.close}</span></li>
          ))}
        </ul>
      );
    case 'social': {
      const real = NETWORKS.filter((n) => s.social[n]);
      if (real.length === 0) return <Pending field="social" className={className} attrs={attrs} />;
      return (
        <span {...attrs} className={className}>
          {real.map((n) => (
            <a key={n} href={networkHref(n, s.social[n] as string)} target="_blank" rel="noopener noreferrer" aria-label={NETWORK_LABEL[n]}>
              {NETWORK_LABEL[n]}
            </a>
          ))}
        </span>
      );
    }
    default: {
      const value = s.social[field as (typeof NETWORKS)[number]];
      return <ContactLink field={field} value={value ? (label === undefined ? NETWORK_LABEL[field] : value) : null}
        href={value ? networkHref(field, value) : ''} external {...link} />;
    }
  }
}

/**
 * La LÍNEA entera de un dato (ícono, etiqueta, dato y texto que lo acompaña):
 * si el dueño marcó "No aplica", desaparece completa — nada queda colgando.
 * Sin atributos no agrega nada al HTML; con className, style… es un <div> con ellos.
 * El del mapa tampoco se pinta mientras no haya dirección real (su marco quedaba vacío).
 */
export function SiteFactBlock({ field, children, ...attrs }: { field: SiteFactField; children?: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  if (!siteFactApplies(field) || (field === 'map' && !siteFactIsReal('map'))) return null;
  return Object.keys(attrs).length > 0 ? <div {...attrs}>{children}</div> : <>{children}</>;
}

export default SiteFact;
`;

/**
 * Después de cada respuesta de la IA (como withDesignTheme): site.json se queda
 * como estaba ANTES (la IA no lo escribe) y site.ts / SiteFact.tsx se regeneran
 * de él. Proyecto sin site.json (viejo): no se toca nada.
 * @returns {{ files: Map<string,string>, discarded: string[] }}
 */
export function withSiteData(modified, original) {
  const json = original.get(SITE_JSON) ?? modified.get(SITE_JSON);
  const data = parseSiteData(json);
  if (!data) return { files: modified, discarded: [] };
  const out = new Map(modified);
  const discarded = [];
  const want = new Map([[SITE_JSON, json], [SITE_TS, renderSiteTs(data)], [SITE_FACT, SITE_FACT_TSX]]);
  // K4: sólo los proyectos que nacieron con catálogo (sin migrar los viejos, Samuel).
  if (original.has(CATALOG_TS)) {
    want.set(CATALOG_TS, renderCatalogTs(data));
    // catalog.ts importa los ejemplos: si nadie los escribió, el archivo nace vacío.
    if (!out.has(CATALOG_EXAMPLES) && !original.has(CATALOG_EXAMPLES)) out.set(CATALOG_EXAMPLES, EMPTY_EXAMPLES_TS);
    // K5: el carrito por WhatsApp (sólo si el negocio dijo que sí).
    if (data.cart === 'yes') {
      want.set(CART_TSX_PATH, CART_TSX);
      want.set(CHECKOUT_PATH, CHECKOUT_TS);
    }
  }
  for (const [path, content] of want) {
    const touched = out.has(path) ? out.get(path) : undefined;
    // Sin cambios que hacer: ni la IA lo tocó ni hace falta regenerarlo.
    if (original.get(path) === content && (touched === undefined || touched === content)) continue;
    if (touched !== undefined && touched !== content && touched !== original.get(path)) discarded.push(path);
    out.set(path, content);
  }
  return { files: out, discarded };
}

/** Los archivos de datos de un proyecto, desde su site.json (K4: + el catálogo). */
export function siteDataFiles(data, opts = {}) {
  return new Map([
    [SITE_JSON, JSON.stringify(data, null, 2) + '\n'],
    [SITE_TS, renderSiteTs(data)],
    [SITE_FACT, SITE_FACT_TSX],
    [CATALOG_TS, renderCatalogTs(data)],
    // Sólo en un proyecto nuevo: después, los ejemplos son de la IA.
    ...(opts.withExamples ? [[CATALOG_EXAMPLES, EMPTY_EXAMPLES_TS]] : []),
    ...(data.cart === 'yes' ? [[CART_TSX_PATH, CART_TSX], [CHECKOUT_PATH, CHECKOUT_TS]] : []),
  ]);
}

// ---------------------------------------------------------------------------
// K3 (2026-10-17): llenar los pendientes — formulario, chat y aviso al publicar.
// Wyrd escribe site.json; la IA a lo más PROPONE un dato del chat y el candado
// lo verifica contra el mensaje.
// ---------------------------------------------------------------------------

/** Formas de contacto: si TODAS quedan "No aplica", el sitio no tiene cómo contactar al negocio. */
export const CONTACT_FIELDS = ['phone', 'whatsapp', 'email', 'address', 'social'];
/** Lo que se puede marcar "No aplica": todo menos el nombre (un sitio sin nombre no tiene sentido). */
export const NOT_APPLICABLE_FIELDS = PENDING_FIELDS.filter((f) => f !== 'name');

export function noContactLeft(data) {
  const na = new Set(data?.notApplicable ?? []);
  return CONTACT_FIELDS.every((f) => na.has(f));
}

/** Validación simple del formulario: null si está bien (o vacío = pendiente). */
export function validateFact(kind, value) {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (kind === 'phone') {
    const d = onlyDigits(v);
    return d.length >= 7 && d.length <= 15 && /^[\d\s+().-]+$/.test(v) ? null : 'phone';
  }
  if (kind === 'email') return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v) ? null : 'email';
  if (kind === 'social') return /^@?[\w.-]{2,}$/.test(v) || /^https?:\/\/\S+\.\S+/i.test(v) ? null : 'social';
  return null;
}

const blank = (v) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s : null;
};

/** site.json limpio: textos recortados, vacío = pendiente, "No aplica" sólo donde se permite. */
export function cleanSiteData(data) {
  const hours = Array.isArray(data.hours)
    ? data.hours.filter((h) => h && blank(h.open) && blank(h.close))
      .map((h) => ({ days: blank(h.days) ?? '', open: blank(h.open), close: blank(h.close) }))
    : [];
  return {
    version: 1,
    lang: data.lang === 'en' ? 'en' : 'es',
    name: blank(data.name),
    tagline: blank(data.tagline),
    phone: blank(data.phone),
    whatsapp: blank(data.whatsapp),
    email: blank(data.email),
    address: { street: blank(data.address?.street), city: blank(data.address?.city), country: blank(data.address?.country) },
    hours: hours.length > 0 ? hours : null,
    social: Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, blank(data.social?.[n])])),
    logo: blank(data.logo),
    // E-A: el aviso de privacidad del cliente (enlace); lo pide cualquier sitio que recoja datos de personas.
    ...(blank(data.privacyUrl) ? { privacyUrl: blank(data.privacyUrl) } : {}),
    notApplicable: [...new Set((data.notApplicable ?? []).filter((f) => NOT_APPLICABLE_FIELDS.includes(f)))],
    // K4: los productos del negocio (formulario o chat con candado).
    ...(Array.isArray(data.products) ? { products: cleanProducts(data.products) } : {}),
    // K5: envío (formulario o chat) y la respuesta a la pregunta del carrito.
    ...(cleanShipping(data.shipping) ? { shipping: cleanShipping(data.shipping) } : {}),
    ...(data.cart === 'offered' || data.cart === 'yes' ? { cart: data.cart } : {}),
    // 2026-10-19: la moneda que el usuario escribió (símbolo), aparte del país.
    ...(typeof data.currency === 'string' && data.currency.trim() ? { currency: data.currency.trim().slice(0, 4) } : {}),
    // K3b: no son del formulario; se conservan tal cual.
    ...(data.stated ? { stated: data.stated } : {}),
    ...(data.confirmed ? { confirmed: data.confirmed } : {}),
    ...(data.content ? { content: data.content } : {}),
  };
}

/** K3b: lo que el usuario dijo (claves de afirmaciones) y el contenido que dio, sumado a site.json. */
export function withStated(data, keys, contentKinds = []) {
  const stated = [...new Set([...(data.stated ?? []), ...keys])].sort();
  const content = { ...(data.content ?? {}) };
  for (const k of contentKinds) if (k === 'testimonials' || k === 'team' || k === 'faq' || k === 'catalog') content[k] = true;
  const sameStated = JSON.stringify(stated) === JSON.stringify([...(data.stated ?? [])].sort());
  const sameContent = JSON.stringify(content) === JSON.stringify(data.content ?? {});
  if (sameStated && sameContent) return data;
  return { ...data, stated, ...(Object.keys(content).length ? { content } : {}) };
}

/** Qué cambió entre dos site.json (para la consola): campos llenados/cambiados y "No aplica" nuevos. */
export function siteDataChanges(before, after) {
  const filled = [];
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const f of ['name', 'tagline', 'phone', 'whatsapp', 'email', 'logo']) if (!same(before?.[f], after[f])) filled.push(f);
  if (!same(before?.address, after.address)) filled.push('address');
  if (!same(before?.hours, after.hours)) filled.push('hours');
  if (!same(before?.social, after.social)) filled.push('social');
  const na = after.notApplicable.filter((f) => !(before?.notApplicable ?? []).includes(f));
  return { filled, notApplicable: na };
}

// --- Datos dichos en el chat -------------------------------------------------

/** Las piezas que el chat puede llenar, en orden fijo. */
export const CHAT_FACT_KEYS = ['phone', 'whatsapp', 'email', 'street', 'city', 'country', 'hours', ...SOCIAL_NETWORKS];
const FACT_GROUP = Object.fromEntries([
  ['street', 'address'], ['city', 'address'], ['country', 'address'], ...SOCIAL_NETWORKS.map((n) => [n, 'social']),
]);

function getFact(data, key) {
  if (key === 'street' || key === 'city' || key === 'country') return data.address?.[key] ?? null;
  if (SOCIAL_NETWORKS.includes(key)) return data.social?.[key] ?? null;
  return data[key] ?? null;
}

function setFact(data, key, value) {
  if (key === 'street' || key === 'city' || key === 'country') return { ...data, address: { ...data.address, [key]: value } };
  if (SOCIAL_NETWORKS.includes(key)) return { ...data, social: { ...data.social, [key]: value } };
  return { ...data, [key]: value };
}

const sameFact = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// "También es mi WhatsApp" (2026-10-17, Samuel): copiar un dato YA guardado a
// otro campo no es inventar. Sólo teléfono ↔ WhatsApp, y el mensaje debe nombrar
// el campo destino, referirse al dato ("también", "mismo"…) y no traer otro número.
const COPY_PAIRS = { whatsapp: 'phone', phone: 'whatsapp' };
const FIELD_NAMED = {
  whatsapp: /whats|\bwa\b|wasap|guasap/,
  phone: /telefono|\btel\b|llamar|\bphone\b|\bcall\b/,
};
const REFERS_RE = /\b(tambien|mismo|misma|igual|ese|esa|same|also|too|that)\b/;
const hasOwnNumber = (message) =>
  (String(message ?? '').match(/\d[\d\s().-]{5,}\d/g) ?? []).some((r) => onlyDigits(r).length >= 7);

/** La copia que pide el clasificador ({ same_as: 'phone' }), si el mensaje la respalda. */
function copyRequests(message, raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const m = norm(message);
  const out = [];
  for (const [target, source] of Object.entries(COPY_PAIRS)) {
    const v = f[target];
    if (!v || typeof v !== 'object' || v.same_as !== source) continue;
    if (!FIELD_NAMED[target].test(m) || !REFERS_RE.test(m) || hasOwnNumber(message)) continue;
    out.push({ target, source });
  }
  return out;
}

/**
 * Lo que el clasificador propuso del mensaje (forma plana: street/city/country
 * sueltos), pasado por el MISMO candado que el brief contra ESE mensaje. Con
 * `current` (el site.json de hoy), también la copia teléfono ↔ WhatsApp.
 * @returns {{ field: string, value: unknown, copiedFrom?: string }[]}
 */
export function verifiedChatFacts(message, raw, current = null) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const kept = factsStatedIn(message, {
    phone: typeof f.phone === 'string' ? f.phone : null, whatsapp: typeof f.whatsapp === 'string' ? f.whatsapp : null, email: f.email,
    address: { street: f.street, city: f.city, country: f.country },
    hours: f.hours, social: f.social,
  });
  const flat = { ...kept, street: kept.address.street, city: kept.address.city, country: kept.address.country, ...kept.social };
  const facts = CHAT_FACT_KEYS.filter((k) => flat[k] !== null && flat[k] !== undefined).map((k) => ({ field: k, value: flat[k] }));
  for (const { target, source } of copyRequests(message, raw)) {
    const value = current?.[source];
    if (value && !facts.some((x) => x.field === target)) facts.push({ field: target, value, copiedFrom: source });
  }
  const shipping = shippingStated(message, f.shipping);
  if (shipping) facts.push({ field: 'shipping', value: shipping });
  return facts;
}

/** Un monto dicho en el mensaje: sus dígitos tienen que estar tal cual. */
function amountSaid(message, raw) {
  const n = parsePrice(raw);
  if (n === null) return null;
  const digits = String(raw).replace(/[^\d]/g, '');
  return (digits && String(message ?? '').replace(/[^\d]/g, ' ').split(/\s+/).includes(digits)) || String(message ?? '').includes(String(raw).trim())
    ? n : null;
}

/**
 * K5: el envío que propone el clasificador ({ cost?, free_from?, confirm? }),
 * sólo con lo que el mensaje dice: montos tal cual, "gratis" escrito, "se
 * confirma/acuerda/cotiza" escrito. null si el mensaje no lo respalda.
 */
export function shippingStated(message, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const m = norm(message);
  if (!/envio|entrega|domicilio|shipping|delivery/.test(m)) return null;
  const free = /gratis|sin costo|free/.test(m);
  const cost = raw.cost === 0 || raw.cost === '0' ? (free ? 0 : null) : amountSaid(message, raw.cost);
  const freeFrom = free ? amountSaid(message, raw.free_from) : null;
  const confirm = raw.confirm === true && /confirm|acuerd|cotiz|depende|varia|to be confirmed|depends/.test(m);
  if (cost === null && freeFrom === null && !confirm) return null;
  return { cost, freeFrom };
}

/** Copias respaldadas por el mensaje cuyo dato de origen aún no está guardado ("aún no tengo tu teléfono"). */
export function missingCopySources(message, raw, current) {
  return copyRequests(message, raw).filter(({ source }) => !current?.[source]).map(({ source }) => source);
}

/**
 * Escribe los datos en site.json. Un dato dado quita su "No aplica". Devuelve lo
 * guardado con su valor anterior (para Deshacer); lo que ya era igual no cuenta.
 */
export function applyFacts(data, facts) {
  let next = { ...data, notApplicable: [...(data.notApplicable ?? [])] };
  const saved = [];
  for (const fact of facts) {
    const { field, value } = fact;
    const previous = getFact(next, field);
    const group = FACT_GROUP[field] ?? field;
    const wasNotApplicable = next.notApplicable.includes(group);
    if (sameFact(previous, value) && !wasNotApplicable) continue;
    next = setFact(next, field, value);
    if (wasNotApplicable) next.notApplicable = next.notApplicable.filter((g) => g !== group);
    saved.push({ field, value, previous, wasNotApplicable, ...(fact.copiedFrom ? { copiedFrom: fact.copiedFrom } : {}) });
  }
  return { data: next, saved };
}

/**
 * Deshacer lo que guardó un mensaje: cada dato vuelve a su valor anterior sólo si
 * sigue siendo el que se guardó (si después se cambió, no se pisa).
 */
export function undoFacts(data, saved) {
  let next = { ...data, notApplicable: [...(data.notApplicable ?? [])] };
  const restored = [];
  const skipped = [];
  for (const s of saved) {
    if (!sameFact(getFact(next, s.field), s.value)) { skipped.push(s.field); continue; }
    next = setFact(next, s.field, s.previous ?? null);
    const group = FACT_GROUP[s.field] ?? s.field;
    if (s.wasNotApplicable && !next.notApplicable.includes(group)) next.notApplicable.push(group);
    restored.push(s.field);
  }
  return { data: next, restored, skipped };
}

// --- Horario por días (formulario) ---------------------------------------------

const WEEKDAYS = {
  es: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
};
const DAY_PREFIX = [['lun', 'mon'], ['mar', 'tue'], ['mie', 'wed'], ['jue', 'thu'], ['vie', 'fri'], ['sab', 'sat'], ['dom', 'sun']];

export function weekdayNames(lang) {
  return WEEKDAYS[lang === 'en' ? 'en' : 'es'];
}

/** "9:00", "09:00", "9 am", "6pm" → "09:00" (para <input type=time>); null si no se entiende. */
export function toInputTime(value) {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i.exec(String(value ?? ''));
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ?? '00';
  const ap = (m[3] ?? '').toLowerCase().replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 24 || Number(min) > 59) return null;
  return `${String(h).padStart(2, '0')}:${min}`;
}

const fromInputTime = (v) => String(v).replace(/^0(\d)/, '$1');

function dayIndexOf(token) {
  const t = norm(token).trim();
  return DAY_PREFIX.findIndex((pair) => pair.some((p) => t.startsWith(p)));
}

/**
 * El horario guardado → siete días (lunes a domingo) para el formulario.
 * null si algún renglón no se entiende (el formulario lo muestra tal cual).
 */
export function hoursToWeek(hours) {
  const week = Array.from({ length: 7 }, () => ({ closed: true, open: '09:00', close: '18:00' }));
  if (!hours || hours.length === 0) return week;
  for (const h of hours) {
    const open = toInputTime(h.open);
    const close = toInputTime(h.close);
    if (!open || !close) return null;
    const days = norm(h.days).trim();
    // Hora sin días (pendiente "qué días abres"): las horas puestas, los días
    // cerrados — el dueño marca los que abre.
    if (!days) {
      for (const d of week) if (d.closed) { d.open = open; d.close = close; }
      continue;
    }
    const idx = [];
    if (/^(diario|daily|todos los dias|every ?day)$/.test(days)) idx.push(0, 1, 2, 3, 4, 5, 6);
    else {
      for (const part of days.split(/\s*(?:,|\by\b|\band\b|&)\s*/)) {
        if (!part) continue;
        const range = part.split(/\s*(?:\ba\b|\bto\b|-|–|—)\s*/).filter(Boolean);
        if (range.length === 2) {
          const a = dayIndexOf(range[0]);
          const b = dayIndexOf(range[1]);
          if (a < 0 || b < 0 || b < a) return null;
          for (let i = a; i <= b; i++) idx.push(i);
        } else if (range.length === 1) {
          const a = dayIndexOf(range[0]);
          if (a < 0) return null;
          idx.push(a);
        } else return null;
      }
    }
    if (idx.length === 0) return null;
    for (const i of idx) week[i] = { closed: false, open, close };
  }
  return week;
}

/**
 * Siete días → el horario que se guarda, juntando días seguidos iguales
 * ("Lunes a viernes 9:00–18:00", "Sábado 10:00–14:00"). Días cerrados no salen.
 */
export function weekToHours(week, lang) {
  const en = lang === 'en';
  const names = weekdayNames(lang);
  const out = [];
  let i = 0;
  while (i < 7) {
    const d = week[i];
    if (d.closed || !d.open || !d.close) { i++; continue; }
    let j = i;
    while (j + 1 < 7 && !week[j + 1].closed && week[j + 1].open === d.open && week[j + 1].close === d.close) j++;
    const last = en ? names[j] : names[j].toLowerCase();
    const days = j === i ? names[i]
      : j === i + 1 ? `${names[i]} ${en ? 'and' : 'y'} ${last}`
      : `${names[i]} ${en ? 'to' : 'a'} ${last}`;
    out.push({ days, open: fromInputTime(d.open), close: fromInputTime(d.close) });
    i = j + 1;
  }
  return out.length > 0 ? out : null;
}

// --- Antes de publicar ----------------------------------------------------------

/** Valores de ejemplo conocidos (proyectos de antes de site.json). */
const EXAMPLE_PATTERNS = [
  /(?<!\d)(?:\+?1[\s.-]?)?\(?555\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g,
  /(?<!\d)\(?000\)?[\s.-]?000[\s.-]?0000(?!\d)/g,
  /[\w.+-]+@(?:example|ejemplo|yourcompany|yourdomain|yourbusiness|tuempresa|tudominio|tunegocio|company|empresa|domain|dominio)\.(?:com|org|net|mx)\b/gi,
  /\b123 Main St(?:reet)?\b/gi,
  /\bCalle (?:Falsa|Principal|Ejemplo) 123\b/gi,
  /\bLorem ipsum\b/gi,
  /\b(?:Your Company|Tu Empresa|Your Business|Tu Negocio|Company Name|Nombre de (?:la empresa|tu negocio))\b/g,
];
const EXAMPLE_SCAN_RE = /^(src\/.*\.(tsx|ts|jsx|js)|index\.html)$/;
const EXAMPLE_SKIP_RE = /^src\/components\/ui\/|^src\/data\/site\.ts$|^src\/components\/SiteFact\.tsx$|\.test\.|\.d\.ts$/;

/** Los valores de ejemplo que aparecen en el código (máx. 5, sin repetir). */
export function exampleValuesIn(files) {
  // Un mismo teléfono en el enlace (tel:+15550000000) y en el texto cuenta una vez.
  const found = new Map();
  for (const [path, content] of files) {
    if (!EXAMPLE_SCAN_RE.test(path) || EXAMPLE_SKIP_RE.test(path) || typeof content !== 'string') continue;
    for (const re of EXAMPLE_PATTERNS) {
      re.lastIndex = 0;
      for (const m of content.matchAll(re)) {
        const sample = m[0].trim();
        const key = /^[\d\s+().-]+$/.test(sample) ? sample.replace(/\D/g, '') : sample.toLowerCase();
        if (!found.has(key)) found.set(key, sample);
        if (found.size >= 5) return [...found.values()];
      }
    }
  }
  return [...found.values()];
}

// El aviso de privacidad y los términos hablan de datos («envío del enlace»), no de promesas del negocio: no se revisan como afirmaciones.
const CLAIM_SCAN_SKIP_RE = /(?:^|\/)(?:Privacy|Privacidad|Legal|Terms|Terminos|Aviso)\w*\.(?:tsx|jsx)$|^src\/(kits\/|components\/ui\/|main\.tsx$|components\/SiteFact\.tsx$|components\/Cart\.tsx$|data\/checkout\.ts$|data\/site\.ts$)|\.test\.|\.d\.ts$/;

/** Afirmaciones de nivel 1 sin evidencia que siguen en el sitio (frases, sin repetir). */
export function publishedClaims(files, data) {
  const out = new Set();
  for (const [path, src] of files) {
    if (typeof src !== 'string') continue;
    const texts = path === 'index.html'
      ? [...src.matchAll(/<meta[^>]+content="([^"]*)"/g)].map((m) => m[1])
      : /^src\/.*\.(tsx|jsx|ts|js)$/.test(path) && !CLAIM_SCAN_SKIP_RE.test(path) ? visibleTexts(src).map((t) => t.text) : [];
    for (const t of texts) for (const c of unstatedClaims(t, data.stated)) out.add(c.match);
  }
  return [...out].slice(0, 8);
}

/**
 * Lo que el aviso de Publicar muestra (sólo avisa; no bloquea):
 *  - 'pending': site.json con datos pendientes (y si ya no queda forma de contacto);
 *  - 'examples': proyecto viejo (sin site.json) con valores de ejemplo;
 *  - null: nada que avisar.
 */
const PUBLIC_FORM_CODE = /^src\/(components\/(?!ui\/)|pages\/[^/]+\.(tsx|jsx)$)/;
/** E-A: ¿el sitio recoge datos de personas? Función lead_form, un <LeadForm> o un <form> en una página pública (no en el panel ni en la zona de clientes). */
export function collectsPersonalData(files) {
  if (functionKindOf(files.get('DESIGN.md')) === 'lead_form') return true;
  for (const [path, src] of files) {
    if (typeof src !== 'string' || !PUBLIC_FORM_CODE.test(path) || /\/(admin|cliente)\b|\.test\./.test(path)) continue;
    if (/<form[\s>]|<LeadForm\b/.test(src)) return true;
  }
  return false;
}

export function prePublishCheck(files) {
  const data = parseSiteData(files.get(SITE_JSON));
  if (data) {
    const fields = pendingFields(data);
    const noContact = noContactLeft(data);
    // K3b: afirmaciones de nivel 1 que la reparación no quitó (los borradores ya
    // no se avisan aquí: 2026-10-18, los dice el mensaje final de la generación).
    const claims = publishedClaims(files, data);
    // K4: productos reales con foto ilustrativa (no la suya).
    const productPhotos = productsWithoutPhoto(data);
    // E-A: un sitio que recoge datos de personas NO se publica sin el aviso de privacidad del cliente (la vista previa funciona igual).
    const privacyMissing = !effectivePrivacyUrl(data.privacyUrl, files) && collectsPersonalData(files);
    return fields.length > 0 || noContact || claims.length > 0 || productPhotos > 0 || privacyMissing
      ? { kind: 'pending', fields, noContact, claims, productPhotos, ...(privacyMissing ? { privacyMissing: true } : {}) }
      : null;
  }
  const samples = exampleValuesIn(files);
  return samples.length > 0 ? { kind: 'examples', samples } : null;
}
