/**
 * serverLogicSignals — cinturón DETERMINISTA e independiente del clasificador
 * (Haiku) para needs_server.
 *
 * POR QUÉ EXISTE
 * --------------
 * IntentClassifier.classify ya le pide al LLM que marque needs_server cuando
 * la petición necesita lógica que no puede vivir en el navegador. Pero un
 * LLM puede fallar (timeout, respuesta inválida, JSON.parse roto) y en ese
 * caso classify() devuelve DEFAULT_INTENT — needs_server=false sin haber
 * mirado el prompt. Este módulo es el cinturón que sigue funcionando aunque
 * Haiku muera: detecta por texto crudo las peticiones que casi con certeza
 * necesitan servidor, en español e inglés, sin llamar a ningún modelo.
 *
 * No sustituye al LLM — se suma con OR. El LLM puede detectar casos que el
 * cinturón no cubre (frases sin ninguna de estas palabras clave); el cinturón
 * cubre los casos obvios incluso cuando el LLM no respondió nada útil.
 */

// 2026-10-16: frases, no palabras sueltas. 'roles' casaba con "roles de canela",
// 'permiso' con "permisos de construcción", 'dar de baja' con "date de baja
// cuando quieras" — y cada una planeaba una función de servidor y una base.
// Además el candado de infraestructura (infraLock.js) exige una cita del pedido.
const TRIGGERS = [
  // (1) roles/permisos/administración de usuarios
  'asignar roles', 'asignar rol', 'rol de administrador', 'roles de usuario', 'user roles', 'assign roles',
  'panel de administrador', 'panel de admin', 'panel de administración', 'admin panel', 'admin dashboard',
  'permisos de usuario', 'permiso de administrador', 'user permissions', 'permission check', 'change user roles',
  'invitar usuario', 'invitar usuarios', 'invite user', 'invite users',
  'dar de baja usuarios', 'dar de baja a un usuario', 'deshabilitar usuarios', 'deshabilitar la cuenta', 'disable user', 'disable users',
  // (2) API keys de terceros
  'api key', 'clave de api',
  // (3) envío de email/notificaciones
  'enviar correo', 'enviar email', 'send email',
  // (4) agregación/resúmenes de datos almacenados
  'resumen mensual', 'monthly summary', 'reporte automático',
  // (5) moderación/filtrado de contenido
  'moderar', 'filtrar comentarios', 'moderate', 'profanity', 'spam filter',
];

function escapeRegExp(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Un patrón por disparador, anclado a límites de palabra (\b) en vez de
 * substring crudo. `includes()` hacía falsos positivos: 'rol' —pensado para
 * cazar "rol"/"role"/"roles"— también aparece dentro de "control", "patrol",
 * "enrolled"... Con \b, 'rol' sólo casa cuando aparece como palabra propia
 * ("el rol de administrador"), no enterrado dentro de otra palabra. Los
 * disparadores de varias palabras ('invitar usuario', 'api key'...) llevan
 * el mismo ancla en sus dos extremos.
 */
const TRIGGER_PATTERNS = TRIGGERS.map(
  trigger => new RegExp(`\\b${escapeRegExp(trigger)}\\b`, 'i')
);

/**
 * ¿El prompt crudo del usuario menciona, en español o inglés, alguno de los
 * disparadores deterministas de lógica de servidor?
 *
 * @param {unknown} prompt Texto crudo del usuario. Cualquier valor no-string
 *   (null, número, array...) es basura de entrada y se trata como "no hay
 *   señal" — no falla, no lanza.
 * @returns {boolean}
 */
export function promptNeedsServer(prompt) {
  if (typeof prompt !== 'string' || prompt.length === 0) return false;
  return TRIGGER_PATTERNS.some(pattern => pattern.test(prompt));
}
