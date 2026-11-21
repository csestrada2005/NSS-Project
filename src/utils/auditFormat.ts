// Texto legible de un renglón del historial (C4). Sólo imprime lo que la base ya entregó a quien lo pide.
export interface AuditEntry {
  id: string; at: string; actor_id: string | null; actor_name: string | null; action: string;
  old_value: Record<string, unknown> | null; new_value: Record<string, unknown> | null; reason: string | null;
  subject_type?: string; subject_id?: string; subject_label?: string | null;
}
type Lang = 'en' | 'es';

const STAGES: Record<string, Record<Lang, string>> = {
  proposal: { en: 'Proposal', es: 'Propuesta' }, negotiation: { en: 'Negotiation', es: 'Negociación' },
  closed_won: { en: 'Won', es: 'Ganado' }, closed_lost: { en: 'Lost', es: 'Perdido' },
};
const money = (v: unknown) => (v === null || v === undefined ? '—' : `$${Math.round(Number(v) || 0).toLocaleString('en-US')}`);
const str = (v: unknown, fallback = '—') => (typeof v === 'string' && v ? v : fallback);

/** Línea de texto del renglón, ej. «Ada lo pasó de Vera a Vic». */
export function describeAudit(e: AuditEntry, lang: Lang): string {
  const es = lang === 'es';
  const who = e.actor_name || (es ? 'Sistema' : 'System');
  const o = e.old_value ?? {};
  const n = e.new_value ?? {};
  switch (e.action) {
    case 'lead_reassigned': case 'deal_reassigned': {
      const from = str(o.owner_name, o.owner_id ? '—' : (es ? 'el Pool' : 'the Pool'));
      return es ? `${who} lo pasó de ${from} a ${str(n.owner_name)}` : `${who} moved it from ${from} to ${str(n.owner_name)}`;
    }
    case 'stage_changed': {
      const lab = (s: unknown) => (typeof s === 'string' ? STAGES[s]?.[lang] ?? s : null);
      return `${who}: ${es ? 'etapa' : 'stage'} ${lab(o.stage) ? `${lab(o.stage)} → ` : ''}${lab(n.stage)}`;
    }
    case 'deal_value_changed': return `${who}: ${es ? 'monto' : 'amount'} ${money(o.value)} → ${money(n.value)}`;
    case 'deal_monthly_changed': return `${who}: ${es ? 'mensualidad' : 'monthly fee'} ${money(o.monthly_amount)} → ${money(n.monthly_amount)}`;
    case 'charge_created': return `${who}: ${es ? 'cobro creado' : 'charge created'} «${str(n.concept)}» ${money(n.amount)}`;
    case 'charge_paid': return `${who}: ${es ? 'cobro pagado' : 'charge paid'} «${str(n.concept)}» ${money(n.amount)}`;
    case 'charge_changed': return `${who}: ${es ? 'cobro cambiado' : 'charge changed'} «${str(n.concept)}» ${money(o.amount)} → ${money(n.amount)}`;
    case 'charge_cancelled': return `${who}: ${es ? 'cobro cancelado' : 'charge cancelled'} «${str(o.concept)}» ${money(o.amount)}`;
    case 'payout_created': return `${who}: ${es ? 'pago al equipo creado' : 'team payout created'} ${money(n.amount)} (${str(n.status)})`;
    case 'payout_status_changed': return `${who}: ${es ? 'pago al equipo' : 'team payout'} ${str(o.status)} → ${str(n.status)} (${money(n.amount)})`;
    case 'payout_changed': return `${who}: ${es ? 'pago al equipo' : 'team payout'} ${money(o.amount)} → ${money(n.amount)}`;
    case 'payout_deleted': return `${who}: ${es ? 'pago al equipo borrado' : 'team payout deleted'} ${money(o.amount)}`;
    case 'role_granted': return `${who}: ${es ? 'rol' : 'role'} ${str(o.role, es ? 'sin rol' : 'no role')} → ${str(n.role)}`;
    case 'role_revoked': return `${who}: ${es ? 'quitó el acceso' : 'removed access'} (${str(o.role)})`;
    case 'role_approved': return `${who}: ${es ? 'aprobó el rol' : 'approved role'} ${str(n.role)}`;
    case 'impersonate_start': return `${who}: ${es ? 'entró como la cuenta de prueba' : 'entered as test account'} ${str(n.email)} (${str(n.role)})`;
    case 'role_rejected': return `${who}: ${es ? 'rechazó el rol pedido' : 'rejected requested role'} ${str(o.pending_role)}`;
    default: return `${who}: ${e.action}`;
  }
}
