/**
 * Candado de infraestructura (2026-10-16, tras Pan de Casa). Sin IA.
 *
 * Base de datos, cuentas, pagos, archivos, IA y correo sólo se construyen si
 * el usuario los pidió o el proyecto ya los tiene. El clasificador (que sí
 * entiende que "paneles solares" no es un panel de admin) CITA la frase exacta
 * del pedido que justifica cada tipo; aquí sólo se verifica que esa cita esté
 * tal cual en lo que escribió el usuario — mismo patrón que featuresStatedIn.
 * Las palabras sueltas ("roles", "cuenta", "registro") no deciden nada.
 */

import { MODULES, MODULE_MANIFEST_PATH } from '../services/modules/catalog.js';
import { readModuleManifest, installedKinds, ADMIN_ONLY } from './moduleMaterialize.js';

export { ADMIN_ONLY };

export const INFRA_KINDS = ['data', 'auth', 'payments', 'files', 'ai', 'email'];

/** Qué infraestructura trae cada receta (las que no están aquí son sólo interfaz). */
export const PATTERN_KIND = {
  'nebu-public-form-safe': 'data',
  'nebu-public-form-function': 'data',
  'supabase-realtime-subscription': 'data',
  'supabase-tanstack-query-setup': 'data',
  'tanstack-query-optimistic-update': 'data',
  'supabase-react-auth-context': 'auth',
  'saas-protected-dashboard-shell': 'auth',
  'react-context-rbac': 'auth',
  'nebu-roles-has-role': 'auth',
  'nebu-client-owned-rows': 'auth',
  'nebu-admin-user-management': 'auth',
  'nebu-password-recovery': 'auth',
  'nebu-audit-log': 'auth',
  'supabase-entity-crm-pattern': 'auth',
  'shopify-storefront-cart-flow': 'payments',
  'supabase-ecommerce-subscription': 'payments',
  'stripe-checkout-webhook': 'payments',
  'nebu-server-priced-order': 'payments',
  'nebu-private-files': 'files',
  'supabase-pgvector-rag-storage': 'ai',
  'secure-ai-sse-stream': 'ai',
  'serverless-ai-integration-flow': 'ai',
  'integrated-conversational-ai-agent': 'ai',
};

/** Recetas del panel de cliente: no entran en la modalidad solo-admin. */
const CLIENT_ONLY_PATTERNS = new Set(['nebu-client-owned-rows']);

/** Etiqueta para la consola y los mensajes. */
export const KIND_LABEL = {
  es: { data: 'guardar datos', auth: 'cuentas y panel', payments: 'pagos', files: 'archivos', ai: 'IA', email: 'correo' },
  en: { data: 'saving data', auth: 'accounts and panel', payments: 'payments', files: 'files', ai: 'AI', email: 'email' },
};

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[“”«»"']/g, '').replace(/\s+/g, ' ').trim();

/** ¿La cita está tal cual (sin acentos ni mayúsculas) en el texto del usuario? */
export function quotedIn(quote, text) {
  const q = norm(quote);
  return q.length >= 4 && /[a-z]/.test(q) && norm(text).includes(q);
}

/**
 * Lo que el proyecto YA tiene (no hace falta volver a pedirlo para editarlo).
 *
 * 2026-10-20: en un proyecto armado por Wyrd (con src/modules/manifest.json) las
 * cuentas salen SÓLO de lo que Wyrd instaló. Antes bastaba que una migración
 * mencionara user_roles o has_role: una migración escrita por la IA se
 * autorizaba sola y el siguiente pedido ya daba las cuentas por permitidas.
 * Proyectos viejos (sin manifiesto) siguen con la deducción por palabras.
 *
 * Y sólo cuenta lo que ya está EN LA BASE: un módulo con el código instalado pero
 * su SQL pendiente de aplicar (`sql: 'pending'`) no es infraestructura existente.
 */
export function existingInfra(files) {
  const have = new Set();
  const manifest = readModuleManifest(files, MODULE_MANIFEST_PATH);
  for (const kind of installedKinds(manifest, MODULES)) have.add(kind);
  for (const [path, raw] of files ?? []) {
    if (typeof raw !== 'string') continue;
    if (/^supabase\/migrations\//.test(path)) {
      have.add('data');
      if (!manifest && /\b(user_roles|has_role|auth\.uid\(\))/i.test(raw)) have.add('auth');
      if (/storage\.(buckets|objects)/i.test(raw)) have.add('files');
    }
    if (/^supabase\/functions\//.test(path)) {
      have.add('data');
      if (/stripe/i.test(raw)) have.add('payments');
      if (/openai|anthropic|gemini|perplexity/i.test(raw)) have.add('ai');
      if (/resend|sendgrid|\/api\/email\//i.test(raw)) have.add('email');
    }
    if (!manifest && (/(^|\/)(AuthContext|auth-context)\.tsx?$/.test(path) || /signInWithPassword/.test(raw))) have.add('auth');
  }
  return have;
}

/**
 * K3d (2026-10-18, Pan de Casa dd2205b3): el clasificador citó "Vendemos pan de
 * caja y conchas" como pedido de base de datos. La cita existía, pero no pide
 * nada. Además de estar tal cual, la cita tiene que nombrar algo de su tipo
 * (lista generosa: ante la duda, se permite; sin ninguna, no).
 */
export const INFRA_CUES = {
  data: /guard|registr|formulario|\bforms?\b|base de datos|database|reserv|cita|agenda|pedido|ordenes|inventario|stock|panel|admin|mensaje|suscri|newsletter|lista de|coment|resena|review|\bsave|\bstore\b|book|appointment|submit|track|seguimiento|cotiza|quote|carrito|\bcart\b|tienda en linea|online store|login|cuenta|usuario|clientes? (puedan?|pueden)|historial|dashboard|crm|administr|subir|upload|captur|recib|envi[ae]n?\b/,
  auth: /login|inici[ae]n? sesion|sesion|cuenta|usuario|registr|panel|admin|acceso|contrasena|password|sign|account|member|miembro|portal|clientes? (puedan?|pueden)|roles?\b|permiso/,
  payments: /pag[aou]|cobr|tarjeta|stripe|checkout|compra|carrito|\bcart\b|\bpay|\bbuy|tienda en linea|online store|suscripcion|subscription|mercado ?pago|paypal|oxxo/,
  files: /subir|sub[ae]n?\b|archivo|foto|imagen|document|pdf|upload|\bfiles?\b|\bcv\b|adjunt|descarg/,
  ai: /\bia\b|inteligencia artificial|\bai\b|chatbot|\bbot\b|asistente|gpt|claude|gemini|assistant|genera|recomiend/,
  email: /correo|e-?mail|\bmail|newsletter|notific|avis|boletin/,
};

/**
 * K5 (2026-10-18): el carrito por WhatsApp no tiene base ni cobro. Una cita que
 * habla de WhatsApp y cuya única pista es "carrito" / "pedido(s)" / "recibir" /
 * "enviar" no pide datos ni pagos ("Sí, agrega el carrito para recibir pedidos
 * por WhatsApp"). Con otra pista de verdad ("pagar con tarjeta", "guardar los
 * pedidos") sí cuenta.
 */
function whatsappOnly(kind, quote) {
  const q = norm(quote);
  if ((kind !== 'data' && kind !== 'payments') || !/whats\s?app|wasap|guasap/.test(q)) return false;
  const rest = q.replace(/carritos?|\bcart\b|pedidos?|ordenes|recib\w*|envi\w*|mand\w*|mensajes?|compr\w*/g, ' ');
  return !INFRA_CUES[kind].test(rest);
}

/**
 * Qué infraestructura queda permitida.
 * @param {{ claims?: {kind:string, quote:string}[], request: string, files?: Map<string,string> }} input
 * @returns {{ allowed: Set<string>, quoted: {kind:string,quote:string}[], rejected: {kind:string,quote:string}[], existing: Set<string> }}
 */
export function allowedInfra({ claims, request, files }) {
  const existing = existingInfra(files);
  const allowed = new Set(existing);
  const quoted = [];
  const rejected = [];
  for (const c of Array.isArray(claims) ? claims : []) {
    if (!c || !INFRA_KINDS.includes(c.kind)) continue;
    if (!quotedIn(c.quote, request)) {
      rejected.push({ kind: c.kind, quote: String(c.quote ?? ''), reason: 'not-in-request' });
    } else if (!INFRA_CUES[c.kind].test(norm(c.quote))) {
      rejected.push({ kind: c.kind, quote: String(c.quote), reason: 'no-cue' });
    } else if (whatsappOnly(c.kind, c.quote)) {
      rejected.push({ kind: c.kind, quote: String(c.quote), reason: 'whatsapp' });
    } else {
      allowed.add(c.kind);
      quoted.push({ kind: c.kind, quote: String(c.quote) });
    }
  }
  // Modalidad del módulo de cuentas. Sin bajar nunca de «clientes» a «solo-admin».
  const installedMode = readModuleManifest(files, MODULE_MANIFEST_PATH)?.modules?.accounts?.mode;
  const explicitAuth = quoted.some((c) => c.kind === 'auth');
  let accountsMode = null;
  if (explicitAuth) accountsMode = 'clientes';
  else if (installedMode) accountsMode = installedMode;
  else if (allowed.has('auth')) accountsMode = 'clientes';
  else if (quoted.some((c) => c.kind === 'data')) accountsMode = 'admin';
  if (accountsMode === 'admin') { allowed.add('auth'); allowed.add(ADMIN_ONLY); }
  return { allowed, quoted, rejected, existing, accountsMode };
}

/** Recetas sin su infraestructura permitida fuera; las de interfaz pasan siempre. */
export function filterPatterns(ids, allowed) {
  const kept = [];
  const removed = [];
  for (const id of ids ?? []) {
    const kind = PATTERN_KIND[id];
    if (kind && (!allowed.has(kind) || (allowed.has(ADMIN_ONLY) && CLIENT_ONLY_PATTERNS.has(id)))) removed.push({ id, kind });
    else kept.push(id);
  }
  return { kept, removed };
}

/** ¿El plan escribe infraestructura (migraciones o funciones de servidor)? */
export function planInfraPaths(steps) {
  return (steps ?? [])
    .map((s) => String(s?.file_path ?? ''))
    .filter((p) => /^supabase\/(migrations|functions)\//.test(p));
}

/** Nota para UN reintento del plan cuando trae infraestructura que nadie pidió. */
export function unrequestedInfraNote(paths) {
  return 'The user did NOT ask to save data, accounts, payments, files or AI, and this project has none: remove these steps ' +
    `(${paths.join(', ')}) and anything that depends on them. Actions like "Book", "Order", "Get a quote" or "Contact" link to ` +
    'the business contact instead (<SiteFact field="whatsapp" label="…" />, phone or email) — never a form that saves nothing.';
}

/** `[INFRA_UNREQUESTED:p1,p2]` para forge_intent_log; '' si no hay. */
export function infraUnrequestedTelemetry(paths) {
  return paths.length > 0 ? `[INFRA_UNREQUESTED:${paths.map((p) => p.split('/').pop()).join(',').slice(0, 120)}]` : '';
}

// ---------------------------------------------------------------------------
// Funciones de roles que la migración usa sin que existan (Pan de Casa: una
// política has_role(...) en un proyecto sin roles → la migración falla).
// ---------------------------------------------------------------------------

const ROLE_FNS = ['has_role', 'cliente_de'];

/** Funciones de rol definidas en algún SQL del proyecto. */
function definedFunctions(sqls) {
  const out = new Set();
  for (const sql of sqls) {
    for (const m of String(sql ?? '').matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\(/gi)) {
      out.add(m[1].toLowerCase());
    }
  }
  return out;
}

/**
 * Quita de `sql` las políticas que llaman a una función de rol que ningún SQL
 * del proyecto (`allSql`, incluido éste) define.
 * @returns {{ sql: string, removed: string[] }}
 */
export function dropPoliciesWithUndefinedRoleFns(sql, allSql) {
  if (typeof sql !== 'string') return { sql, removed: [] };
  const defined = definedFunctions([...(allSql ?? []), sql]);
  const missing = ROLE_FNS.filter((f) => !defined.has(f));
  if (missing.length === 0) return { sql, removed: [] };
  const fnRe = new RegExp(`\\b(?:public\\.)?(${missing.join('|')})\\s*\\(`, 'i');
  const removed = [];
  const out = sql.replace(/(?:^[ \t]*--[^\n]*\n)*[ \t]*create\s+policy\s+("[^"]*"|\w+)[\s\S]*?;[ \t]*\n?/gim, (stmt, name) => {
    if (!fnRe.test(stmt)) return stmt;
    removed.push(name.replace(/"/g, ''));
    return '';
  });
  return { sql: out, removed };
}
