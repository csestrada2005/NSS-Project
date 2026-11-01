// 6D-3 (2026-10-28): composición del sitio. Antes de diseñar, el brief decide tres cosas de ESTE negocio: el protagonista de la portada, una
// firma hecha a la medida y la función que hace el trabajo del negocio, más las secciones que salen de ahí. Este archivo es la parte sin IA:
// valida la forma de lo que contesta la IA (parseComposition), lo contrasta con la realidad cuando ya se sabe qué subió el cliente
// (resolveComposition) y lo deja escrito en DESIGN.md (compositionMarkdown). Lo que no cumple se cambia por lo más seguro, nunca se inventa.

import { isInternalNote } from './sheetRefiner.js';

export const PROTAGONISTS = ['client_photo', 'product', 'illustration', 'logo', 'big_text', 'the_tool'];
// Solo lo que Wyrd ya sabe construir. Un cotizador, un asesor con IA o un cobro NO están aquí: van a `later` (pendientes).
export const FUNCTIONS = ['lead_form', 'whatsapp_order', 'catalog', 'contact_only'];
// Las firmas del catálogo (6D-3, decisión A): opcionales, solo si la firma las declara.
export const KIT_SIGNATURES = ['firma/Grain', 'firma/Cursor', 'firma/Intro', 'firma/GiantHeadline', 'firma/MonoLabel'];
const CATALOG_WORDS = /\b(grain|grano|noise|ruido|cursor|intro|giant\s?headline|titular\s+gigante|mono\s?label|etiqueta\s+mono)\b/i;
const MAX_SECTIONS = 8;
const MAX_LATER = 4;

// 6E-F · Y5: lo de `later` llega al dueño. Pasa por el filtro de notas internas de la ficha (regla 5), más las marcas de «lo hará el equipo».
const TEAM_NOTE = /equipo de desarrollo|development team|fase posterior|later phase|siguiente fase|next phase|pr[oó]xima fase/i;
// Lo que la función del negocio ya construye: un sitio con formulario de leads SIEMPRE lleva su panel de leads.
const LEAD_PANEL = /\bcrm\b|\b(panel|tablero|dashboard)\b[^.;]*\b(leads?|contactos|prospectos|administraci[oó]n|clientes)\b|\b(administraci[oó]n|gesti[oó]n) de (leads|contactos|prospectos)\b|\bleads? (panel|dashboard)\b/i;
const LATER_MAX = 100;

/** Recorta en el borde de una palabra (nunca a media palabra) y no deja un paréntesis abierto. */
function shortLater(v) {
  let s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (s.length > LATER_MAX) {
    s = s.slice(0, LATER_MAX);
    s = s.slice(0, Math.max(s.lastIndexOf(' '), 0)).trim();
  }
  const open = s.lastIndexOf('(');
  if (open > -1 && s.indexOf(')', open) === -1) s = s.slice(0, open);
  return s.replace(/[\s,;:\-–—]+$/, '');
}

/** Lo que Wyrd no construye aquí, sin notas internas, sin lo que la función ya trae y sin cortes a media palabra. */
export function cleanLater(list, functionKind) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const s = shortLater(raw);
    if (!s || isInternalNote(s) || TEAM_NOTE.test(s) || (functionKind === 'lead_form' && LEAD_PANEL.test(s))) continue;
    out.push(s);
  }
  return out;
}

const str = (v, max) => (typeof v === 'string' && v.trim().length > 0 ? v.trim().slice(0, max) : null);

/** Lo que la IA contestó → composición con la forma correcta, o null si no sirve. No mira la realidad del proyecto. */
export function parseComposition(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw.protagonist;
  const protagonist = PROTAGONISTS.includes(p?.kind) ? { kind: p.kind, why: str(p.why, 160) ?? '' } : null;
  if (!protagonist) return null;

  let signature = null;
  const sg = raw.signature;
  const idea = str(sg?.idea, 220);
  const source = str(sg?.source, 120);
  const kitPiece = KIT_SIGNATURES.includes(sg?.kit_piece) ? sg.kit_piece : null;
  // Sin origen dicho, la firma es genérica. Una del catálogo disfrazada (grano, cursor, etiqueta mono…) solo vale si la declara como pieza.
  if (idea && idea.length >= 15 && source && source.length >= 3 && (kitPiece || !CATALOG_WORDS.test(idea))) {
    signature = { idea, source, kit_piece: kitPiece };
  }

  const fn = raw.function;
  const kind = FUNCTIONS.includes(fn?.kind) ? fn.kind : 'contact_only';
  const area = kind === 'lead_form' ? str(fn?.area, 60) : null;

  const later = cleanLater(raw.later, kind).slice(0, MAX_LATER);
  const seen = new Set();
  const sections = (Array.isArray(raw.sections) ? raw.sections : [])
    .map((x) => str(x, 40))
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
    .slice(0, MAX_SECTIONS);

  return { protagonist, signature, function: { kind, area }, later, sections };
}

/**
 * Qué papeles tiene el material subido. `rolesPending`: al PROPONER, el usuario aún no marcó los papeles (lo hace en la pantalla de
 * estilos), así que una imagen sin papel cuenta como candidata; al ARMAR se exige el papel real.
 * @param {{ roles?: string[] }[] | undefined} photos
 * @param {{ rolesPending?: boolean }} [opts]
 */
export function materialRoles(photos, { rolesPending = false } = {}) {
  const list = photos ?? [];
  const has = (role) => list.some((p) => (p.roles ?? []).includes(role)) || (rolesPending && list.some((p) => !(p.roles ?? []).length));
  return { hasLogo: has('logo'), hasIllustration: has('illustration') };
}

/**
 * Contrasta con lo que el proyecto tiene de verdad. `ctx`: { hasClientPhotos, hasLogo, hasIllustration } (materialRoles los calcula).
 * Foto del cliente sin fotos, logo sin una imagen con papel «logo» o ilustración sin una con papel «illustration»
 * caen a texto grande (y queda dicho en `adjusted`). Antes bastaba con que existiera la ficha de marca.
 */
export function resolveComposition(comp, ctx = {}) {
  if (!comp) return null;
  const k = comp.protagonist.kind;
  // El logo es solo respaldo (6D-4b): con fotos del cliente, el protagonista es la foto.
  if (k === 'logo' && ctx.hasClientPhotos) return { ...comp, protagonist: { kind: 'client_photo', why: comp.protagonist.why }, adjusted: 'logo→client_photo' };
  const missing = (k === 'client_photo' && !ctx.hasClientPhotos) || (k === 'logo' && !ctx.hasLogo) || (k === 'illustration' && !ctx.hasIllustration);
  if (!missing) return { ...comp, adjusted: null };
  return { ...comp, protagonist: { kind: 'big_text', why: comp.protagonist.why }, adjusted: `${k}→big_text` };
}

const FUNCTION_TEXT = {
  lead_form: 'a contact / lead form (the visitor leaves their data). Build the form section ONLY with funcion/LeadForm from the kit (chips, WhatsApp / email, UTMs and consent line included): never a hand-written <form> or a <select>. Its `interests` come from ONE array in src/data/leadInterests.ts that the leads migration also uses for its allowed values.',
  whatsapp_order: 'orders and questions go to WhatsApp, through the business WhatsApp from SiteFact. No cart, no payment.',
  catalog: 'a catalog read from a data file (src/data/<domain>.ts) with a way to contact or order from each item.',
  contact_only: 'contact data only (SiteFact): no form, no migration, no booking.',
};

// Z3: a dónde va el botón principal de la portada, según lo que hace el negocio. WhatsApp solo si es la función o el dueño dio el número.
const BUTTON_TEXT = {
  lead_form: (wa) => 'the main hero button goes to the form (href="#contacto"). ' + (wa ? 'The client gave a WhatsApp number: it may be a secondary action.' : 'Do NOT point it at WhatsApp: the client gave no number, so a WhatsApp button would stay pending and dotted.'),
  whatsapp_order: () => 'the main hero button opens WhatsApp (SiteFact whatsapp).',
  contact_only: () => 'the main hero button goes to the contact section (href="#contacto").',
};

/** ¿El texto (la ficha aprobada) ya dice a dónde va el botón principal? Entonces la ficha manda y no se añade la línea. */
export const buttonTargetSaid = (text) =>
  String(text ?? '').split(/\r?\n/).some((l) => /bot[oó]n|button|\bcta\b/i.test(l) && /principal|primari[oa]|primary|hero|portada|\bcta\b/i.test(l) && /lleva|va a |va al |apunta|dirige|abre|goes to|links? to|opens|scrolls?/i.test(l));

/** El bloque «## Composition» de DESIGN.md. '' si no hay composición. `opts.sheetText`: la ficha aprobada; `opts.hasWhatsapp`: el dueño dio número. */
export function compositionMarkdown(comp, heroLine = '', opts = {}) {
  if (!comp) return '';
  const lines = [
    '## Composition', '',
    'Three decisions made for THIS business before designing. They win over generic recipes and over catalog defaults.', '',
    `- **Hero protagonist:** ${comp.protagonist.kind}${comp.protagonist.why ? ` — ${comp.protagonist.why}` : ''}. The first screen is dominated by it, not by decoration.` +
      (comp.adjusted ? ` (The brief asked for ${comp.adjusted.split('→')[0]}, but the client gave no such material: big text instead.)` : ''),
  ];
  if (heroLine) lines.push(heroLine);
  if (comp.signature) {
    lines.push(`- **Signature:** ${comp.signature.idea} (comes from: ${comp.signature.source}). Build it as ONE custom piece used with restraint; do not add other decorative signature effects.`);
    if (comp.signature.kit_piece) lines.push(`- **Signature kit piece:** ${comp.signature.kit_piece}`);
    // E-D: el archivo del cliente y, solo si el lector dio posiciones, los puntos tocables (nunca adivinados).
    if (comp.signature.file) lines.push(`- **Signature file:** ${comp.signature.file} — the client's own image; show it with ${comp.signature.kit_piece} exactly where the signature goes (it reveals itself once; do not wrap it in another animation).`);
    if (comp.signature.component) lines.push(`- **Signature art:** the client's SVG is already a component written by Wyrd: import { SignatureArt } from '@/components/SignatureArt' and show it as <StrokeDraw className="w-full"><SignatureArt className="h-auto w-full" /></StrokeDraw> where the signature goes (its strokes draw themselves once). Never redraw, trace or inline another SVG.`);
    if (comp.signature.points?.length) lines.push(`- **Signature points:** ${comp.signature.points.map((p) => `${p.label}@${p.x},${p.y}→${p.href}`).join('; ')} — pass them as the \`points\` prop (x, y in %, label, href); add no other points.`);
  } else {
    lines.push('- **Signature:** none (the material gives no distinctive element). Do NOT add grain, custom cursors, intros or mono labels as a substitute.');
  }
  lines.push(`- **Business function:** ${comp.function.kind}${comp.function.area ? ` (area: ${comp.function.area})` : ''} — ${FUNCTION_TEXT[comp.function.kind]}`);
  const button = BUTTON_TEXT[comp.function.kind];
  if (button && !buttonTargetSaid(opts.sheetText)) lines.push(`- **Primary button:** ${button(!!opts.hasWhatsapp)}`);
  if (comp.later.length > 0) {
    lines.push(`- **Not built here:** ${comp.later.join('; ')}. Do NOT build, mention as available, or fake these anywhere in the site.`);
  }
  if (comp.sections.length > 0) {
    lines.push(`- **Sections:** ${comp.sections.join(', ')}. The plan derives the pages and sections from this list (plus Header, Footer and contact); do not add a generic about / offers / testimonials set.`);
  }
  return [...lines, ''].join('\n');
}

/** E-A: la función del negocio que DESIGN.md declara (lead_form, whatsapp_order, catalog, contact_only), o null (también en un DESIGN.md anterior a 6D-3). */
export function functionKindOf(designMd) {
  const m = /\*\*Business function:\*\*\s*([a-z_]+)/.exec(designMd ?? '');
  return m && FUNCTIONS.includes(m[1]) ? m[1] : null;
}

/** La pieza de catálogo que la firma declaró en DESIGN.md, o null (también cuando el DESIGN.md es anterior a 6D-3). */
export function declaredSignaturePiece(designMd) {
  const m = /\*\*Signature kit piece:\*\*\s*(firma\/[A-Za-z]+)/.exec(designMd ?? '');
  return m ? m[1] : null;
}

/** ¿Este DESIGN.md ya trae composición? Los proyectos viejos no la tienen y no cambian. */
export function hasComposition(designMd) {
  return /^## Composition\s*$/m.test(designMd ?? '');
}
