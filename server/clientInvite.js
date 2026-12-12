// ---------------------------------------------------------------------------
// clientInvite — invitar a un cliente de Nebu a UN proyecto, siempre desde el servidor.
//
// El cliente no tiene correo @nebustudio.com y no se autoasigna nada: un admin lo invita, el servidor crea su
// usuario, le pone rol `cliente` y lo liga al proyecto con projects.client_profile_id (RLS ya lo limita a eso).
// La regla vive aquí (pura, testeable con `node --test`); server.js sólo lee, llama y escribe.
// ---------------------------------------------------------------------------

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Banda negra de los correos con el búho blanco (`public/logo.png`, servido por el propio sitio: Gmail sólo muestra imágenes con URL pública). */
export function emailBand(text) {
  const base = (process.env.APP_URL || 'https://nebustudio.app').replace(/\/+$/, '');
  return `<tr><td style="background:#0d0d0d;padding:16px 28px"><img src="${base}/logo.png" alt="NEBU" width="56" style="display:inline-block;vertical-align:middle;border:0;height:auto"><span style="vertical-align:middle;margin-left:12px;color:#fff;font-size:18px;font-weight:bold">${text}</span></td></tr>`;
}

export const normalizeEmail = (e) => (typeof e === 'string' ? e.trim().toLowerCase() : '');

/**
 * Decide qué hacer con una invitación.
 * @param {{ email: string, projectId: string }} input
 * @param {{ id: string, role: string|null }|null} profile  perfil existente con ese correo (o null)
 * @param {{ id: string, client_profile_id: string|null }|null} project
 * @returns {{ ok: true, email: string, linkType: 'invite'|'magiclink' } | { ok: false, status: number, error: string }}
 */
export function planClientInvite({ email, projectId }, profile, project) {
  const e = normalizeEmail(email);
  if (!EMAIL.test(e)) return { ok: false, status: 400, error: 'A valid email is required' };
  if (!projectId) return { ok: false, status: 400, error: 'projectId is required' };
  if (!project) return { ok: false, status: 404, error: 'Project not found' };
  // Nunca se convierte en cliente a alguien del equipo: perdería su rol.
  if (profile && profile.role && profile.role !== 'cliente') {
    return { ok: false, status: 409, error: 'That email belongs to a team member' };
  }
  if (project.client_profile_id && (!profile || project.client_profile_id !== profile.id)) {
    return { ok: false, status: 409, error: 'Project already has a different client' };
  }
  return { ok: true, email: e, linkType: profile ? 'magiclink' : 'invite' };
}

/**
 * Invitación a un DEAL GANADO (pestaña «Clientes»): mismas reglas que a un proyecto, y el deal tiene que estar en closed_won.
 * @param {{ email: string, dealId: string }} input
 * @param {{ id: string, stage: string, client_profile_id: string|null }|null} deal
 */
export function planDealInvite({ email, dealId }, profile, deal) {
  if (deal && deal.stage !== 'closed_won') return { ok: false, status: 409, error: 'Only a won deal can get a client' };
  const plan = planClientInvite({ email, projectId: dealId }, profile, deal);
  return plan.ok || plan.error !== 'projectId is required' ? plan : { ...plan, error: 'dealId is required' };
}

/**
 * Otra persona en el panel (socio, 2026-12-12): el deal ganado ya tiene cliente principal y este correo es de alguien más.
 * Mismas reglas de correo y de «nunca alguien del equipo». No toca deals.client_profile_id: va a crm_deal_partners.
 */
export function planPartnerInvite({ email, dealId }, profile, deal) {
  const plan = planDealInvite({ email, dealId }, profile, deal ? { ...deal, client_profile_id: null } : deal);
  if (!plan.ok) return plan;
  if (!deal.client_profile_id) return { ok: false, status: 409, error: 'Invite the main client first' };
  if (profile && profile.id === deal.client_profile_id) return { ok: false, status: 409, error: 'That email is already the main client' };
  return plan;
}

/** Correo de invitación con el estilo Nebu (banda oscura, acento rojo). */
export function inviteEmail({ name, projectName, link }) {
  const who = name ? `Hola ${esc(name)},` : 'Hola,';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4;font-family:Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:6px;overflow:hidden">
${emailBand('Nebu Studio')}
<tr><td style="padding:28px">
<p style="margin:0 0 12px;font-size:16px">${who}</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5">Te invitamos a seguir el desarrollo de <b>${esc(projectName || 'tu proyecto')}</b>: avances, pagos y mensajes en un solo lugar.</p>
<p style="margin:0 0 24px"><a href="${esc(link)}" style="background:#e0404f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:4px;font-weight:bold;display:inline-block">Entrar a mi proyecto</a></p>
<p style="margin:0;font-size:12px;color:#777">Si no esperabas este correo, puedes ignorarlo.</p>
</td></tr>
<tr><td style="padding:14px 28px;background:#fafafa;font-size:11px;color:#999">Enviado con Nebu Studio</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: `Te invitamos a ${projectName || 'tu proyecto'} en Nebu Studio`, html };
}
