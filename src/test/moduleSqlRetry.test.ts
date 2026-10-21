import { describe, it, expect, vi, afterEach } from 'vitest';
import { platformService } from '../services/PlatformService';
import { AIOrchestrator } from '../services/AIOrchestrator';
import { MODULES, MODULE_MANIFEST_PATH } from '../services/modules/catalog.js';
import { moduleSqlRetryPaths } from '../utils/moduleMaterialize.js';

// 2026-10-21 — B5: si el SQL de un módulo ya se propuso y no se aplicó, se pregunta en la cola; el "sí" escrito
// vuelve a proponerlo SIN IA.
const SQL = MODULES[0].sql[0].path;
const manifest = (sql: 'pending' | 'applied') => JSON.stringify({ version: 1, modules: { accounts: { version: MODULES[0].version, hash: 'x', sql } } });
const files = (sql: 'pending' | 'applied' = 'pending') => new Map<string, string>([
  [MODULE_MANIFEST_PATH, manifest(sql)],
  [SQL, MODULES[0].sql[0].content],
]);

afterEach(() => vi.restoreAllMocks());

describe('moduleSqlRetryPaths', () => {
  const m = (sql: 'pending' | 'applied') => JSON.parse(manifest(sql));
  it('sólo si está pendiente, existe, ya se propuso y hoy no es ejecutable', () => {
    expect(moduleSqlRetryPaths(m('pending'), MODULES, files(), { executable: null, unapplied: [SQL] })).toEqual([SQL]);
    // nunca se propuso (primera vez): no es un reintento
    expect(moduleSqlRetryPaths(m('pending'), MODULES, files(), { executable: null, unapplied: [] })).toEqual([]);
    // se puede aplicar ahora mismo
    expect(moduleSqlRetryPaths(m('pending'), MODULES, files(), { executable: [SQL], unapplied: [SQL] })).toEqual([]);
    // ya aplicada
    expect(moduleSqlRetryPaths(m('applied'), MODULES, files('applied'), { executable: null, unapplied: [SQL] })).toEqual([]);
    // el archivo no está
    expect(moduleSqlRetryPaths(m('pending'), MODULES, new Map([[MODULE_MANIFEST_PATH, manifest('pending')]]), { unapplied: [SQL] })).toEqual([]);
  });
});

describe('parseUserCommand: reintentar el SQL de un módulo', () => {
  const run = (input: string, f: Map<string, string>, unapplied: string[]) =>
    AIOrchestrator.parseUserCommand(input, f, null, undefined, undefined, undefined, undefined, [], undefined, undefined, false, null, unapplied);

  it('la pregunta aparece en la cola y el "sí" escrito vuelve a proponer la migración sin llamar a la IA', async () => {
    const ai = vi.spyOn(platformService, 'callForgeChat');
    AIOrchestrator.setOpenQuestions([{ id: 'module-sql', text: 'q', action: 'a', short: 's' }]);
    const r = await run('sí', files(), [SQL]);
    expect(r.modifiedFiles).toEqual([SQL]);
    expect(r.outcome).toBe('success');
    expect(r.chatResponse).toMatch(/accounts migration|migración de cuentas/i);
    expect(ai).not.toHaveBeenCalled();
    // ya contestada: no vuelve a salir en la cola como pendiente de contestar
    expect((r.questions ?? []).some((q) => q.id === 'module-sql')).toBe(false);
  });
});
