// ---------------------------------------------------------------------------
// patternRouting — cada paso de la construcción recibe SÓLO sus patrones
// (2026-10-12, T3). Antes el bloque entero viajaba a cada paso, así que había
// que mantenerlo chico (tope de 3) y en la clínica dental se cayeron el
// formulario público, "el cliente ve lo suyo" y el alta de usuarios. Ahora el
// plan conserva todo lo que pidió el clasificador y cada paso recibe los que
// tocan a su archivo (ruta + descripción del paso), en orden de seguridad,
// bajo el mismo tope de caracteres por paso que ya usa el Implementer.
// ---------------------------------------------------------------------------

export const MAX_PATTERN_CHARS_PER_STEP = 7000;
/**
 * El paso de la MIGRACIÓN es el más delicado (políticas, funciones públicas, roles) y reúne varias recetas grandes. Con 7000 la
 * receta de la función de formulario (~4900) nunca cabía junto a roles + formulario y se SALTABA en silencio (Pilates Brisa,
 * 2026-10-22: "patrones para …create_pilates_brisa.sql → roles-has-role, public-form-safe, client-owned-rows"). Sólo para
 * migraciones; el resto de los pasos sigue en 7000.
 */
export const MAX_PATTERN_CHARS_FOR_MIGRATIONS = 12000;

const MIGRATION = /^supabase\/migrations\//;
const EDGE = /^supabase\/functions\//;
const ADMIN_UI = /(admin|panel|dashboard|backoffice)/;
const CLIENT_UI = /(cliente|client|paciente|patient|portal|cuenta|account|mi-?perfil)/;
const AUTH_UI = /(auth|login|signin|sign-in|session|require-?role|protected|reset-?password|password)/;
const FORM_UI = /(contact|contacto|form|solicitud|request|booking|reserva|cita|appointment|quote|cotiza|review|resena|testimonio|encuesta|survey)/;
const SHOP_UI = /(cart|carrito|checkout|pago|payment|order|pedido|tienda|shop|store|product|producto)/;
const FILES_UI = /(upload|subir|document|documento|archivo|file|attachment|adjunto)/;
const AI_UI = /(assistant|asistente|chatbot|chat|(^|[^a-z])(ai|ia|bot)([^a-z]|$))/;
const ROUTES = /^src\/(app|main)\.tsx$/i;
// Funciones del servidor: se decide por el NOMBRE de la función (la carpeta),
// no por la descripción ("handles the request" no la vuelve formulario). Caso
// real: contact-submit y submit-contact recibían el alta de usuarios.
const EDGE_FORM = /(contact|contacto|booking|reserva|cita|appointment|quote|cotiza|review|resena|encuesta|survey|solicitud|inquiry|lead|newsletter|(^|[-_])form)/;
const EDGE_USERS = /(user|usuario|account|cuenta|staff|equipo|member|miembro|invite|invita|role|admin)/;
// 2026-10-13 (Fisio Norte 9ff6c2da): `cancel-appointment` casaba "appointment"
// y recibía el formulario público. Una acción sobre filas propias no es un
// formulario de visitantes: recibe "el cliente ve lo suyo".
const EDGE_ACTION = /(cancel|update|actualiz|edit|delete|borra|elimin|approve|aprob|confirm|reschedul|reprogram|mark|marca)/;
const edgeName = (p) => (EDGE.test(p) ? p.slice('supabase/functions/'.length).split('/')[0].toLowerCase() : '');
const isEdgeForm = (p) => EDGE_FORM.test(edgeName(p)) && !EDGE_USERS.test(edgeName(p)) && !EDGE_ACTION.test(edgeName(p));
const isEdgeUsers = (p) => EDGE.test(p) && EDGE_USERS.test(edgeName(p));
const isEdgeClientAction = (p) => EDGE.test(p) && EDGE_ACTION.test(edgeName(p)) && !EDGE_USERS.test(edgeName(p));

/**
 * Dónde aplica cada patrón. `where(path, text)` recibe la ruta del archivo y la
 * ruta + descripción del paso en minúsculas. Sin entrada = patrón de interfaz
 * general: aplica a cualquier archivo de src/ (componentes, páginas, hooks).
 */
const SCOPES = {
  'nebu-roles-has-role': (p) => MIGRATION.test(p),
  'nebu-public-form-safe': (p, t) => MIGRATION.test(p) || isEdgeForm(p) || (p.startsWith('src/') && FORM_UI.test(t)),
  'nebu-public-form-function': (p, t) => MIGRATION.test(p) || isEdgeForm(p) || (p.startsWith('src/') && FORM_UI.test(t)),
  // Bloque 3: formulario por correo o WhatsApp — sólo la interfaz del formulario, nunca migraciones.
  'nebu-form-to-email': (p, t) => p.startsWith('src/') && FORM_UI.test(t),
  'nebu-form-to-whatsapp': (p, t) => p.startsWith('src/') && FORM_UI.test(t),
  // Pantalla: sólo archivos del panel de cliente (por ruta), no cualquier texto
  // que diga "pacientes", ni la pantalla del admin que gestiona pacientes.
  'nebu-client-owned-rows': (p) => MIGRATION.test(p) || isEdgeClientAction(p) || (p.startsWith('src/') && CLIENT_UI.test(p.toLowerCase()) && !ADMIN_UI.test(p.toLowerCase())),
  // Funciones del servidor: sólo las de usuarios/roles/admin (antes, toda función
  // que no fuera formulario; en una de cancelar empujaba a exigir rol admin).
  'nebu-admin-user-management': (p, t) => isEdgeUsers(p) || (p.startsWith('src/') && ADMIN_UI.test(t) && /(user|usuario|cuenta|account|staff|equipo)/.test(t)),
  'nebu-server-priced-order': (p, t) => (EDGE.test(p) || p.startsWith('src/')) && SHOP_UI.test(t),
  'nebu-audit-log': (p, t) => MIGRATION.test(p) || (p.startsWith('src/') && ADMIN_UI.test(t) && /(audit|bitacora|historial|log)/.test(t)),
  'nebu-private-files': (p, t) => MIGRATION.test(p) || (p.startsWith('src/') && FILES_UI.test(t)),
  'nebu-password-recovery': (p, t) => p.startsWith('src/') && !ROUTES.test(p) && /(login|signin|sign-in|reset-?password|password|contrasena|recuper|forgot|olvid)/.test(t),
  // Login: el contexto, la página de login, la guardia y las rutas — no cada pantalla del panel.
  'supabase-react-auth-context': (p) => ROUTES.test(p) || (p.startsWith('src/') && AUTH_UI.test(p.toLowerCase())),
  // Estructura del panel: rutas, layout y guardia — no cada pantalla ni la página de login.
  'saas-protected-dashboard-shell': (p) => {
    const lp = p.toLowerCase();
    return ROUTES.test(p) || (p.startsWith('src/') && (/(require-?role|protected|guard)/.test(lp) ||
      (/(layout|sidebar|shell)/.test(lp) && (ADMIN_UI.test(lp) || CLIENT_UI.test(lp)))));
  },
  'react-context-rbac': (p, t) => p.startsWith('src/') && (ADMIN_UI.test(t) || CLIENT_UI.test(t)),
  'supabase-entity-crm-pattern': (p, t) => p.startsWith('src/') && (/^src\/hooks\//.test(p) || ADMIN_UI.test(t)),
  'supabase-tanstack-query-setup': (p) => /^src\/main\.tsx$/.test(p) || /^src\/hooks\//.test(p),
  'supabase-realtime-subscription': (p, t) => MIGRATION.test(p) || /^src\/hooks\//.test(p) || (p.startsWith('src/') && ADMIN_UI.test(t)),
  'supabase-ecommerce-subscription': (p, t) => p.startsWith('src/') && SHOP_UI.test(t),
  'stripe-checkout-webhook': (p, t) => (EDGE.test(p) || p.startsWith('src/')) && SHOP_UI.test(t),
  'mercadopago-checkout': (p, t) => (EDGE.test(p) || p.startsWith('src/')) && SHOP_UI.test(t),
  'serverless-ai-integration-flow': (p, t) => (EDGE.test(p) || p.startsWith('src/')) && AI_UI.test(t),
};

/** Orden de seguridad: lo que protege datos va primero si no cabe todo. */
export const PATTERN_PRIORITY = [
  'nebu-roles-has-role',
  'nebu-public-form-safe',
  'nebu-public-form-function',
  'nebu-client-owned-rows',
  'nebu-admin-user-management',
  'nebu-server-priced-order',
  'supabase-react-auth-context',
  'nebu-password-recovery',
  'saas-protected-dashboard-shell',
  'nebu-private-files',
  'stripe-checkout-webhook',
  'mercadopago-checkout',
  'nebu-audit-log',
];

// 2026-10-14 (Samuel): donde hay inicio de sesión hay "¿Olvidaste tu
// contraseña?". En las dos generaciones de Fisio Norte el clasificador pidió
// login, roles y panel, pero NO nebu-password-recovery.
const LOGIN_PATTERNS = new Set([
  'supabase-react-auth-context', 'saas-protected-dashboard-shell', 'react-context-rbac',
  'nebu-roles-has-role', 'nebu-admin-user-management', 'nebu-client-owned-rows',
]);

/** Los patrones pedidos + los que siempre los acompañan (hoy: recuperar contraseña). */
export function withRequiredCompanions(ids) {
  const list = [...new Set(ids ?? [])];
  if (list.some((id) => LOGIN_PATTERNS.has(id)) && !list.includes('nebu-password-recovery')) {
    list.push('nebu-password-recovery');
  }
  return list;
}

/** Patrones de seguridad primero; el resto conserva el orden del clasificador. */
export function sortByPriority(ids) {
  const rank = (id) => {
    const i = PATTERN_PRIORITY.indexOf(id);
    return i < 0 ? PATTERN_PRIORITY.length : i;
  };
  return [...ids].map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
}

/** ¿Aplica el patrón a este paso? */
export function appliesTo(id, filePath, description = '') {
  const p = String(filePath ?? '');
  // Sin acentos: "botón" no debe partirse en "bot" + "ón".
  const t = `${p}\n${description ?? ''}`.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const scope = SCOPES[id];
  if (scope) return scope(p, t);
  // Patrón de interfaz general (animaciones, formularios rhf, etc.).
  return /^src\/.*\.(tsx|ts|jsx|js)$/.test(p);
}

/**
 * Bloques para un paso: los que aplican, en el orden recibido (ya priorizado),
 * cortando en el último bloque completo bajo `maxChars`.
 * @param {{ id: string, text: string }[]} blocks
 * @param {string} filePath
 * @param {string} [description]
 * @param {number} [maxChars]
 * @returns {{ text: string, ids: string[] }}
 */
export function patternsForStep(blocks, filePath, description = '', maxChars = /^supabase\/migrations\//.test(String(filePath ?? '')) ? MAX_PATTERN_CHARS_FOR_MIGRATIONS : MAX_PATTERN_CHARS_PER_STEP) {
  let text = '';
  const ids = [];
  for (const b of blocks ?? []) {
    if (!appliesTo(b.id, filePath, description)) continue;
    const sep = text ? '\n\n' : '';
    if (text.length + sep.length + b.text.length > maxChars) continue;
    text += sep + b.text;
    ids.push(b.id);
  }
  return { text, ids };
}
