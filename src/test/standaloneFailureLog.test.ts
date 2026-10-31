import { describe, it, expect, vi, afterEach } from 'vitest';
import { AIOrchestrator } from '@/services/AIOrchestrator';
import { SupabaseService } from '@/services/SupabaseService';

// Diagnóstico 2026-10-31 (DB principal): forge_intent_log.intent_type e intent_risk son NOT NULL sin default. La fila de «el brief se detuvo»
// (p. ej. MATERIAL_FAILED) no las mandaba: el POST daba 400 y el fallo se perdía.
describe('logStandaloneFailure', () => {
  afterEach(() => vi.restoreAllMocks());

  it('la fila del fallo lleva intent_type e intent_risk (las dos NOT NULL) y las marcas', async () => {
    const insert = vi.fn(async () => ({ error: null }));
    vi.spyOn(SupabaseService, 'getInstance').mockReturnValue({
      client: { from: (t: string) => { expect(t).toBe('forge_intent_log'); return { insert }; } },
      getSessionUser: async () => ({ id: 'u1' }),
    } as never);
    await AIOrchestrator.logStandaloneFailure('p1', 'Landing Priority', '[BRIEF_FAILED:material:stopped]', 'BRIEF_FAILED');
    expect(insert).toHaveBeenCalledTimes(1);
    const row = (insert.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(row.intent_type).toBe('new_feature');
    expect(row.intent_risk).toBe('low');
    expect(row.outcome).toBe('failed');
    expect(row.error_message).toBe('BRIEF_FAILED');
    expect(String(row.user_prompt)).toContain('[BRIEF_FAILED:material:stopped]');
    // Las columnas NOT NULL sin default que ya se mandaban siguen presentes.
    for (const k of ['project_id', 'user_prompt', 'affected_files']) expect(row[k]).not.toBeUndefined();
  });
});
