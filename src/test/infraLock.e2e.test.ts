import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeFetch, type FakeFetchControl } from './fakeFetch';
import { AIOrchestrator } from '@/services/AIOrchestrator';

// Candado de infraestructura (2026-10-16) de punta a punta, con el LLM falso.

let control: FakeFetchControl;
const ARCHITECT = 'software architect for a React + TypeScript + Tailwind web builder';
const systemOf = (b: Record<string, unknown>) =>
  typeof b.system === 'string' ? b.system : Array.isArray(b.system) ? b.system.map((x) => (x as { text?: string }).text ?? '').join('\n') : '';
const planCalls = () => control.forgeBodies.filter((b) => systemOf(b).includes(ARCHITECT));
const warned = () => (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0]));

const SECTION = { order: 1, action: 'create', file_path: 'src/components/sections/Demo.tsx', description: 'Demo section', requires_steps: [] };
const MIGRATION = { order: 2, action: 'create', file_path: 'supabase/migrations/20240101000000_create_orders.sql', description: 'orders table', requires_steps: [] };

const run = (prompt: string) => AIOrchestrator.parseUserCommand(prompt, new Map(), null, 'infra-lock-test');

describe('candado de infraestructura (e2e)', () => {
  beforeEach(() => {
    control = installFakeFetch();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { control.restore(); vi.restoreAllMocks(); });

  it('I-2: el clasificador pide recetas de pagos y servidor sin cita → se quitan, sin lógica de servidor', async () => {
    control.classifierExtra = {
      requiredPatternIds: ['supabase-ecommerce-subscription', 'framer-motion-hero-entrance'],
      needs_server: true, server_reason: 'payments', infra: [],
    };
    await run('Una florería en Puebla que vende ramos');
    expect(warned().some((w) => w.startsWith('[Infra] sin pedirlo: quitado supabase-ecommerce-subscription (pagos)'))).toBe(true);
    expect(warned().some((w) => w.startsWith('[Infra] lógica de servidor sin pedirla'))).toBe(true);
  }, 15000);

  it('el plan insiste en una migración que nadie pidió → un reintento, no se crea la base y se pregunta', async () => {
    control.classifierExtra = { infra: [] };
    control.planQueue = [[SECTION, MIGRATION], [SECTION, MIGRATION]];
    const result = await run('Una panadería con sus panes');
    expect(planCalls()).toHaveLength(2);
    expect(JSON.stringify(planCalls()[1].messages)).toContain('did NOT ask to save data');
    expect(warned().some((w) => w.includes('no se crea la base; se pregunta al usuario'))).toBe(true);
    expect(control.calls.some((u) => u.includes('/api/db/'))).toBe(false);
    expect(result.offer?.action).toMatch(/database|base de datos/);
  }, 15000);

  it('el reintento quita la migración → sin pregunta', async () => {
    control.classifierExtra = { infra: [] };
    control.planQueue = [[SECTION, MIGRATION], [SECTION]];
    const result = await run('Una panadería con sus panes');
    expect(planCalls()).toHaveLength(2);
    expect(result.offer).toBeUndefined();
  }, 15000);

  it('con cita literal ("formulario de contacto") no hay reintento ni pregunta', async () => {
    control.classifierExtra = { infra: [{ kind: 'data', quote: 'formulario de contacto' }] };
    control.planQueue = [[SECTION, MIGRATION]];
    const result = await run('Agrega un formulario de contacto que guarde los mensajes');
    expect(planCalls()).toHaveLength(1);
    expect(warned().some((w) => w.startsWith('[Infra] el plan trae'))).toBe(false);
    expect(result.offer).toBeUndefined();
  }, 15000);
});
