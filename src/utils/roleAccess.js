// Qué rutas del CRM (Nebu Studio) abre cada rol. Admin, dev y cliente no se restringen aquí: lo suyo lo limita la base
// (RLS). Los roles de equipo nuevos sólo ven lo que ya tiene panel; cada bloque del CRM agrega el suyo.
const OPEN = ['/', '/notifications', '/settings'];

const BY_ROLE = {
  vendedor: [...OPEN, '/contacts', '/deals', '/projects', '/finance', '/project'],
  marketing: OPEN,
  disenadora: OPEN,
  finanzas: OPEN,
  socio: OPEN,
};

/** ¿Puede este rol abrir esta ruta? Los roles sin lista (admin, dev, cliente) pasan. */
export function canAccess(role, pathname) {
  const allowed = BY_ROLE[role];
  if (!allowed) return true;
  return allowed.some((p) => (p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`)));
}

/** Los roles de equipo sólo se conceden a correos de este dominio (la pantalla de rol y la aprobación del servidor). */
export const TEAM_DOMAIN = 'nebustudio.com';
export const isTeamEmail = (email) => typeof email === 'string' && email.trim().toLowerCase().endsWith(`@${TEAM_DOMAIN}`);
