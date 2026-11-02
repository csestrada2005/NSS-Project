import { TEAM_DOMAIN, isTeamEmail } from '../src/utils/roleAccess.js';

// ---------------------------------------------------------------------------
// roleGrant — pantalla «Roles» del CRM (bloque 2c-1): el admin le otorga o cambia el rol de EQUIPO a otra persona.
// Regla pura (testeable); server.js sólo lee, llama y escribe con la llave de servidor, igual que roleDecision.js.
// Diferencia con roleDecision: aquí sí se puede dar `admin` y `socio` (no se piden en el onboarding).
// ---------------------------------------------------------------------------

export const GRANTABLE_ROLES = Object.freeze(['admin', 'socio', 'dev', 'vendedor', 'marketing', 'disenadora', 'finanzas']);

/**
 * @param {{ actorId: string, target: { id: string, email: string|null, role: string|null }|null, role: string }} input
 * @returns {{ ok: true, update: object, notification: object } | { ok: false, status: number, error: string }}
 */
export function planRoleGrant({ actorId, target, role, enforceDomain }) {
  if (!GRANTABLE_ROLES.includes(role)) return { ok: false, status: 400, error: 'role is not grantable' };
  if (!target) return { ok: false, status: 404, error: 'User not found' };
  // Nadie se cambia a sí mismo: evita que un admin se quite el acceso por un click (para eso está el SQL).
  if (target.id === actorId) return { ok: false, status: 400, error: 'You cannot change your own role' };
  // Los clientes entran por invitación y se quedan clientes: convertirlos en equipo les abriría el CRM completo.
  if (target.role === 'cliente') return { ok: false, status: 409, error: 'Clients cannot be changed here' };
  if (target.role === role) return { ok: false, status: 409, error: 'User already has that role' };
  if (!isTeamEmail(target.email, enforceDomain)) return { ok: false, status: 400, error: `Team roles require a @${TEAM_DOMAIN} email` };
  return {
    ok: true,
    update: { role, role_approved: true, pending_role: null },
    notification: {
      type: 'role_changed',
      title: 'Your access changed',
      body: `Your role is now ${role}.`,
    },
  };
}

/**
 * Quitar el acceso a alguien del equipo (queda sin rol: ve la pantalla de «pendiente» y puede volver a pedir uno).
 * Sus leads y deals se quedan a su nombre: el admin los reasigna aparte.
 * @param {{ actorId: string, target: { id: string, role: string|null }|null }} input
 */
export function planRoleRevoke({ actorId, target }) {
  if (!target) return { ok: false, status: 404, error: 'User not found' };
  if (target.id === actorId) return { ok: false, status: 400, error: 'You cannot change your own role' };
  if (target.role === 'cliente') return { ok: false, status: 409, error: 'Clients cannot be changed here' };
  if (!target.role) return { ok: false, status: 409, error: 'User has no role' };
  return {
    ok: true,
    update: { role: null, role_approved: false, pending_role: null },
    notification: { type: 'role_revoked', title: 'Your access was removed', body: 'Contact your administrator if this is a mistake.' },
  };
}
