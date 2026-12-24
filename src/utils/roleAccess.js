// Qué rutas del CRM (Nebu Studio) abre cada rol. Admin, dev y cliente no se restringen aquí: lo suyo lo limita la base
// (RLS). Los roles de equipo nuevos sólo ven lo que ya tiene panel; cada bloque del CRM agrega el suyo.
const OPEN = ['/', '/notifications', '/settings', '/tasks', '/groups', '/office', '/meetings'];

const BY_ROLE = {
  vendedor: [...OPEN, '/leads', '/deals', '/project', '/plans', '/finance'], // /finance = sólo lo que se le paga a él
  marketing: [...OPEN, '/leads', '/content'],
  disenadora: [...OPEN, '/content'],
  finanzas: [...OPEN, '/finanzas'],
  socio: OPEN,
  // El cliente sólo ve: Resumen, Mi proyecto, Pagos, Notificaciones y Propuesta (+ Ajustes y el estado de su proyecto).
  cliente: ['/', '/portal', '/finance', '/notifications', '/settings', '/project'],   // CP1: sin Juntas
};

// Rutas que ni siquiera los roles sin lista pueden abrir: los leads son del equipo comercial (el dev y el cliente no venden).
// Equipo y Roles son sólo del admin: los roles con lista ya no los traen; dev y cliente (sin lista) se niegan aquí.
const DENY = { dev: ['/leads', '/team', '/roles', '/clients', '/plans', '/content', '/finanzas', '/credits', '/analyst', '/audit', '/errors', '/sites', '/deals', '/projects', '/folders'] };

/** Forge (builder) es sólo de admin y dev; quien aún no tiene rol (cuenta nueva de Wyrd) sigue entrando. */
export const canUseForge = (role) => !role || role === 'admin' || role === 'dev';

/** ¿Puede este rol abrir esta ruta? Los roles sin lista (admin, dev, cliente) pasan. */
export function canAccess(role, pathname) {
  if (DENY[role]?.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return false;
  const allowed = BY_ROLE[role];
  if (!allowed) return true;
  return allowed.some((p) => (p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`)));
}

/** Los roles de equipo sólo se conceden a correos de este dominio (la pantalla de rol y la aprobación del servidor). */
export const TEAM_DOMAIN = 'nebustudio.com';
/**
 * ¿Se exige correo @nebustudio.com para recibir un rol de equipo? SÍ (2026-11-21, bloque B1): el admin sigue aprobando a mano cada solicitud.
 * correos del dominio para probar). Con esto apagado cualquier correo puede pedir rol; el admin sigue aprobando a mano cada solicitud.
 * Para volver a exigirlo: poner `true` (aplica a la pantalla de rol y a la aprobación del servidor).
 */
export const ENFORCE_TEAM_DOMAIN = true;
export const isTeamEmail = (email, enforce = ENFORCE_TEAM_DOMAIN) =>
  typeof email === 'string' && email.trim() !== '' && (!enforce || email.trim().toLowerCase().endsWith(`@${TEAM_DOMAIN}`));
