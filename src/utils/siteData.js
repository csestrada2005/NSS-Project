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

export const SITE_JSON = 'src/data/site.json';
export const SITE_TS = 'src/data/site.ts';
export const SITE_FACT = 'src/components/SiteFact.tsx';
/** Archivos que la IA no escribe (el plan los descarta; se regeneran). */
export const SITE_DATA_FILES = [SITE_JSON, SITE_TS, SITE_FACT];

export const SOCIAL_NETWORKS = ['instagram', 'facebook', 'tiktok', 'x', 'linkedin', 'youtube'];
/** Lo que todo negocio tiene: si falta, pendiente (placeholder + aviso). */
export const PENDING_FIELDS = ['name', 'phone', 'whatsapp', 'email', 'address', 'hours', 'social', 'logo'];

const PENDING_LABELS = {
  es: {
    name: 'Nombre de tu negocio', phone: 'Tu teléfono', whatsapp: 'Tu WhatsApp', email: 'Tu correo',
    address: 'Tu dirección', hours: 'Tu horario', social: 'Tus redes sociales', logo: 'Tu logo',
  },
  en: {
    name: 'Your business name', phone: 'Your phone', whatsapp: 'Your WhatsApp', email: 'Your email',
    address: 'Your address', hours: 'Your hours', social: 'Your social media', logo: 'Your logo',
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

/** Horario: el pedido trae al menos una hora ("9:00", "9 am", "10 a 18 h"). */
export function hoursStated(prompt) {
  return /\b\d{1,2}(:\d{2})\b|\b\d{1,2}\s?(am|pm|a\.m\.|p\.m\.|hrs?|h)\b/i.test(String(prompt ?? ''));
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
  const hours = Array.isArray(f.hours) && hoursStated(prompt)
    ? f.hours.filter((h) => h && str(h.days) && str(h.open) && str(h.close))
      .map((h) => ({ days: str(h.days), open: str(h.open), close: str(h.close) }))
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

/** Datos pendientes (sin los marcados "No aplica"), en el orden de PENDING_FIELDS. */
export function pendingFields(data) {
  if (!data) return [];
  const na = new Set(data.notApplicable ?? []);
  const missing = {
    name: !data.name,
    phone: !data.phone,
    whatsapp: !data.whatsapp,
    email: !data.email,
    address: !data.address?.street,
    hours: !data.hours || data.hours.length === 0,
    social: !SOCIAL_NETWORKS.some((n) => data.social?.[n]),
    logo: !data.logo,
  };
  return PENDING_FIELDS.filter((f) => missing[f] && !na.has(f));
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
import type { CSSProperties, ReactNode } from 'react';
import { siteInfo, siteLang, siteNotApplicable } from '@/data/site';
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
  es: { phone: 'Falta tu teléfono', whatsapp: 'Falta tu WhatsApp', email: 'Falta tu correo', social: 'Falta esta red social' },
  en: { phone: 'Your phone is missing', whatsapp: 'Your WhatsApp is missing', email: 'Your email is missing', social: 'This social account is missing' },
})};

/** La vista previa de Wyrd (iframe srcdoc) y sus copias de medición; el sitio publicado no. */
const IN_PREVIEW = typeof window !== 'undefined' && window.location.protocol === 'about:';

function Pending({ field, className }: { field: string; className?: string }) {
  const key = GROUP[field] === 'social' ? 'social' : field;
  return <span data-pending={key} className={className} style={pendingStyle}>{PENDING[siteLang][key] ?? '[…]'}</span>;
}

/**
 * Teléfono, WhatsApp, correo o red social: enlace real; si falta, el pendiente.
 * Con label es un botón/CTA: pendiente → vista previa con su texto y borde
 * punteado; publicado → nada (un botón muerto parece un sitio roto).
 */
function ContactLink({ field, href, value, label, variant, buttonVariant, className, external }: {
  field: string; href: string; value: string | null; label?: ReactNode; variant?: 'text' | 'button';
  buttonVariant?: 'default' | 'outline' | 'secondary'; className?: string; external?: boolean;
}) {
  const cls = cn(variant === 'button' && buttonVariants({ variant: buttonVariant ?? 'default' }), className);
  if (value) {
    return external
      ? <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{label ?? value}</a>
      : <a href={href} className={cls}>{label ?? value}</a>;
  }
  const key = GROUP[field] === 'social' ? 'social' : field;
  if (label !== undefined && label !== null) {
    if (!IN_PREVIEW) return null;
    return <span data-pending={key} title={MISSING[siteLang][key] ?? PENDING[siteLang][key]} className={cls} style={pendingCtaStyle}>{label}</span>;
  }
  return <Pending field={field} className={className} />;
}

const networkHref = (net: string, value: string) =>
  /^https?:\\/\\//i.test(value) ? value : NETWORK_URL[net] + value.replace(/^@/, '');

export interface SiteFactProps {
  field: SiteFactField;
  className?: string;
  /** Texto del enlace o botón (p. ej. "Hacer un pedido"). Con label, un dato pendiente no se publica. */
  label?: ReactNode;
  /** 'button': el estilo de botón del tema (Button de la plantilla), sin pasar clases. */
  variant?: 'text' | 'button';
  buttonVariant?: 'default' | 'outline' | 'secondary';
}

export function SiteFact({ field, className, label, variant, buttonVariant }: SiteFactProps) {
  const link = { label, variant, buttonVariant, className };
  if (!siteFactApplies(field)) return null;
  const s = siteInfo;
  switch (field) {
    case 'name':
      return s.name ? <span className={className}>{s.name}</span> : <Pending field="name" className={className} />;
    case 'tagline':
      return s.tagline ? <span className={className}>{s.tagline}</span> : null;
    case 'logo':
      // Sin logo: el nombre en texto (es un dato real), nunca un recuadro [Tu logo].
      if (s.logo) return <img src={s.logo} alt={s.name ?? ''} className={className} />;
      return s.name ? <span className={className}>{s.name}</span> : <Pending field="name" className={className} />;
    case 'phone':
      return <ContactLink field="phone" value={s.phone} href={'tel:' + (s.phone ?? '').replace(/[^\\d+]/g, '')} {...link} />;
    case 'whatsapp':
      return <ContactLink field="whatsapp" value={s.whatsapp} href={'https://wa.me/' + (s.whatsapp ?? '').replace(/\\D/g, '')} external {...link} />;
    case 'email':
      return <ContactLink field="email" value={s.email} href={'mailto:' + (s.email ?? '')} {...link} />;
    case 'city':
      return s.address.city ? <span className={className}>{s.address.city}</span> : null;
    case 'address': {
      const place = [s.address.city, s.address.country].filter(Boolean).join(', ');
      if (!s.address.street) {
        return <span className={className}><Pending field="address" />{place ? ', ' + place : ''}</span>;
      }
      return <span className={className}>{[s.address.street, place].filter(Boolean).join(', ')}</span>;
    }
    case 'map': {
      // Sin dirección real no hay mapa: nunca una ubicación aproximada.
      if (!s.address.street || !s.address.city) return null;
      const q = encodeURIComponent([s.address.street, s.address.city, s.address.country].filter(Boolean).join(', '));
      return (
        <iframe
          title={s.name ?? 'map'}
          src={'https://www.google.com/maps?q=' + q + '&output=embed'}
          className={className}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      );
    }
    case 'hours':
      if (!s.hours || s.hours.length === 0) return <Pending field="hours" className={className} />;
      return (
        <ul className={className}>
          {s.hours.map((h) => <li key={h.days}><span>{h.days}</span> <span>{h.open} – {h.close}</span></li>)}
        </ul>
      );
    case 'social': {
      const real = NETWORKS.filter((n) => s.social[n]);
      if (real.length === 0) return <Pending field="social" className={className} />;
      return (
        <span className={className}>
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
  for (const [path, content] of want) {
    const touched = out.has(path) ? out.get(path) : undefined;
    // Sin cambios que hacer: ni la IA lo tocó ni hace falta regenerarlo.
    if (original.get(path) === content && (touched === undefined || touched === content)) continue;
    if (touched !== undefined && touched !== content && touched !== original.get(path)) discarded.push(path);
    out.set(path, content);
  }
  return { files: out, discarded };
}

/** Los tres archivos de datos de un proyecto nuevo, desde su site.json. */
export function siteDataFiles(data) {
  return new Map([
    [SITE_JSON, JSON.stringify(data, null, 2) + '\n'],
    [SITE_TS, renderSiteTs(data)],
    [SITE_FACT, SITE_FACT_TSX],
  ]);
}
