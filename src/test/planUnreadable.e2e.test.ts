import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeFetch, type FakeFetchControl } from './fakeFetch';
import { AIOrchestrator } from '@/services/AIOrchestrator';
import { planUnreadableNote, planUnreadableTelemetry, architectUnavailableTelemetry } from '@/utils/planUnreadable.js';

// 2026-10-16 — el carril viejo (runHeavyLane) se borró: un plan vacío ya no
// construye en una sola llamada sin plan ni guards. Plan ilegible → UN
// reintento con el motivo; IA sin respuesta o ilegible dos veces → error para
// el chat y nada escrito.

let control: FakeFetchControl;

const ARCHITECT = 'software architect for a React + TypeScript + Tailwind web builder';
const IMPLEMENTER = 'implementing one specific step in a build plan';

function systemOf(body: Record<string, unknown>): string {
  const sys = body.system;
  if (typeof sys === 'string') return sys;
  if (Array.isArray(sys)) return sys.map((b) => (b as { text?: string }).text ?? '').join('\n');
  return '';
}
const callsTo = (marker: string) => control.forgeBodies.filter((b) => systemOf(b).includes(marker));

async function run() {
  return AIOrchestrator.parseUserCommand('Agrega una sección de demostración a la landing', new Map(), null, 'plan-unreadable-test');
}

describe('plan vacío sin carril viejo (2026-10-16)', () => {
  beforeEach(() => { control = installFakeFetch(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { control.restore(); vi.restoreAllMocks(); });

  it('H-2: plan ilegible → un reintento con el motivo → plan bueno → construye', async () => {
    control.architectRaw = [{ text: 'Claro, aquí va el plan: {steps: [oops' }];
    const result = await run();
    expect(result.outcome).toBe('success');
    const plans = callsTo(ARCHITECT);
    expect(plans).toHaveLength(2);
    const retryMsg = JSON.stringify((plans[1].messages as unknown[])[0]);
    expect(retryMsg).toContain('COULD NOT BE USED AS A PLAN');
    expect(callsTo(IMPLEMENTER).length).toBeGreaterThan(0);
  }, 15000);

  it('H-3: ilegible dos veces → PLAN_UNREADABLE, ningún paso ejecutado, aviso en consola', async () => {
    control.architectRaw = [{ text: 'no es json' }, { text: '{"steps": []}' }];
    const result = await run();
    expect(result.outcome).toBe('failed');
    expect(result.error).toBe('PLAN_UNREADABLE');
    expect(result.modifiedFiles).toEqual([]);
    expect(callsTo(ARCHITECT)).toHaveLength(2);
    expect(callsTo(IMPLEMENTER)).toHaveLength(0);
    const warned = (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0]));
    expect(warned.some((w) => w.startsWith('[Architect] plan ilegible ('))).toBe(true);
  }, 15000);

  // Error de la IA que no se reintenta (los reintentos de red se prueban en
  // forgeRetry.test.ts con reloj falso): el orquestador no vuelve a planear.
  it('A-16: la IA no responde al planear → ARCHITECT_UNAVAILABLE, sin reintento de plan ni carril viejo', async () => {
    control.architectRaw = [{ status: 400, error: { type: 'invalid_request_error' } }];
    const result = await run();
    expect(result.outcome).toBe('failed');
    expect(result.error).toBe('ARCHITECT_UNAVAILABLE');
    expect(result.modifiedFiles).toEqual([]);
    expect(callsTo(ARCHITECT)).toHaveLength(1);
    // Ninguna otra llamada de generación tras el Architect (el carril viejo era una).
    const afterPlan = control.forgeBodies.slice(control.forgeBodies.indexOf(callsTo(ARCHITECT)[0]) + 1);
    expect(afterPlan).toHaveLength(0);
  }, 15000);
});

describe('Architect con reintentos compartidos (forgeRetry)', () => {
  beforeEach(() => { control = installFakeFetch(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { control.restore(); vi.restoreAllMocks(); });

  it('A-10: el Architect recibe un 529 y luego el plan → la generación sale normal', async () => {
    control.architectRaw = [{ status: 529, error: { type: 'overloaded_error' } }];
    const result = await run();
    expect(result.outcome).toBe('success');
    expect(callsTo(ARCHITECT)).toHaveLength(2);
    const warned = (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0]));
    expect(warned.some((w) => w.startsWith('[Architect] plan: reintento 1/3 tras HTTP 529 (IA)'))).toBe(true);
  }, 15000);
});

describe('planUnreadable (marcas y nota)', () => {
  it('marca recovered / failed / nada', () => {
    expect(planUnreadableTelemetry(true, true)).toBe('[PLAN_UNREADABLE:recovered]');
    expect(planUnreadableTelemetry(true, false)).toBe('[PLAN_UNREADABLE:failed]');
    expect(planUnreadableTelemetry(false, false)).toBe('');
  });
  it('motivo de la IA sin corchetes ni espacios', () => {
    expect(architectUnavailableTelemetry('HTTP 529 [x]')).toBe('[ARCHITECT_UNAVAILABLE:HTTP_529_x_]');
  });
  it('la nota nombra el motivo', () => {
    expect(planUnreadableNote('Unexpected token o')).toContain('(Unexpected token o)');
  });
});
