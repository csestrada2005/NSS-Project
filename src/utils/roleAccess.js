// Qué rutas del CRM (Nebu Studio) abre cada rol. Admin, dev y cliente no se restringen aquí: lo suyo lo limita la base
// (RLS). Los roles de equipo nuevos sólo ven lo que ya tiene panel; cada bloque del CRM agrega el suyo.
const OPEN = ['/', '/notifications', '/settings', '/tasks', '/groups', '/office'];

const BY_ROLE = {
  vendedor: [...OPEN, '/leads', '/deals', '/projects', '/finance', '/project'],
  marketing: [...OPEN, '/leads', '/content'],
  disenadora: [...OPEN, '/content'],
  finanzas: [...OPEN, '/finanzas'],
  socio: OPEN,
};

// Rutas que ni siquiera los roles sin lista pueden abrir: los leads son del equipo comercial (el dev y el cliente no venden).
// Equipo y Roles son sólo del admin: los roles con lista ya no los traen; dev y cliente (sin lista) se niegan aquí.
const DENY = { dev: ['/approvals', '/leads', '/team', '/roles', '/content', '/finanzas', '/credits', '/analyst'], cliente: ['/approvals', '/leads', '/team', '/roles', '/tasks', '/groups', '/my-projects', '/content', '/finanzas', '/credits', '/office', '/analyst'] };

/** ¿Puede este rol abrir esta ruta? Los roles sin lista (admin, dev, cliente) pasan. */
export function canAccess(role, pathname) {
  if (DENY[role]?.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return false;
  const allowed = BY_ROLE[role];
  if (!allowed) return true;
  return allowed.some((p) => (p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`)));
}

/** Los roles de equipo sólo se conceden a correos de este dominio (la pantalla de rol y la aprobación del servidor). */
export const TEAM_DOMAIN = 'nebustudio.com';
export const isTeamEmail = (email) => typeof email === 'string' && email.trim().toLowerCase().endsWith(`@${TEAM_DOMAIN}`);
