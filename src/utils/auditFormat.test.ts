import { describe, it, expect } from 'vitest';
import { describeAudit, type AuditEntry } from './auditFormat';

const e = (p: Partial<AuditEntry>): AuditEntry => ({ id: '1', at: '2026-11-21T10:00:00Z', actor_id: 'a', actor_name: 'Ada', action: 'x', old_value: null, new_value: null, reason: null, ...p });

describe('describeAudit', () => {
  it('reasignar: de quién a quién; sin dueño anterior dice Pool', () => {
    expect(describeAudit(e({ action: 'lead_reassigned', old_value: { owner_id: 'v1', owner_name: 'Vera' }, new_value: { owner_id: 'v2', owner_name: 'Vic' } }), 'es')).toBe('Ada lo pasó de Vera a Vic');
    expect(describeAudit(e({ action: 'lead_reassigned', old_value: null, new_value: { owner_id: 'v2', owner_name: 'Vic' } }), 'es')).toBe('Ada lo pasó de el Pool a Vic');
  });
  it('monto y mensualidad con valor anterior y nuevo', () => {
    expect(describeAudit(e({ action: 'deal_monthly_changed', old_value: { monthly_amount: 500 }, new_value: { monthly_amount: 700 } }), 'es')).toBe('Ada: mensualidad $500 → $700');
    expect(describeAudit(e({ action: 'deal_value_changed', old_value: { value: 10000 }, new_value: { value: 12000 } }), 'en')).toBe('Ada: amount $10,000 → $12,000');
  });
  it('sin actor es el Sistema; etapa traducida; acción desconocida no truena', () => {
    expect(describeAudit(e({ actor_name: null, action: 'stage_changed', old_value: { stage: 'proposal' }, new_value: { stage: 'closed_won' } }), 'es')).toBe('Sistema: etapa Propuesta → Ganado');
    expect(describeAudit(e({ action: 'otra' }), 'es')).toBe('Ada: otra');
  });
  it('rol otorgado desde «sin rol»', () => {
    expect(describeAudit(e({ action: 'role_granted', old_value: { role: null }, new_value: { role: 'finanzas' } }), 'es')).toBe('Ada: rol sin rol → finanzas');
  });
});

describe('impersonate_start', () => {
  it('se lee como «entró como la cuenta de prueba»', () => {
    expect(describeAudit(e({ action: 'impersonate_start', old_value: null, new_value: { email: 'p+dev@x.com', role: 'dev' } }), 'es')).toBe('Ada: entró como la cuenta de prueba p+dev@x.com (dev)');
  });
});
