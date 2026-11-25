import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPending, claimPending, PENDING_STATUS } from './pendingGeneration.js';

// Bloque 2b (2026-10-14): elección de la dirección de arte (diseño revisado por Samuel).
const brandPalette = [
  { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' },
  { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' },
  { var: '--brand-muted', hsl: '30 10% 40%' },
];
const ai = (...ids) => ids.map((id, i) => ({ id, font_pair: i % 2, why: `porqué de ${id}` }));
const ids = (opts) => opts.map((o) => o.id);
const color = (o, v) => o.palette.find((p) => p.var === v).hsl;

// ---------------------------------------------------------------- espera

test('la espera exige pedido y propuesta; estado explícito', () => {
  assert.equal(buildPending({ proposal: { options: [] } }).error, 'prompt_required');
  assert.equal(buildPending({ prompt: 'x' }).error, 'proposal_required');
  const { pending } = buildPending({ prompt: ' una clínica ', proposal: { options: [{ id: 'a' }] }, hints: { x: 1 } });
  assert.equal(pending.status, PENDING_STATUS);
  assert.equal(pending.prompt, 'una clínica');
  assert.equal(buildPending({ prompt: 'x', proposal: { options: [], big: 'a'.repeat(250_000) } }).error, 'too_large');
});

test('dos pestañas eligen a la vez: sólo una gana (genera y cobra una vez)', async () => {
  // Simula la fila con el UPDATE condicionado (Postgres re-evalúa el WHERE con la fila bloqueada).
  let row = { status: PENDING_STATUS, prompt: 'x', proposal: { options: [] } };
  const db = {
    read: async () => ({ available: true, pending: row }),
    updateIfWaiting: async (next) => {
      await new Promise((r) => setTimeout(r, 5));
      if (row?.status !== PENDING_STATUS) return 0;
      row = next;
      return 1;
    },
  };
  const [a, b] = await Promise.all([claimPending(db), claimPending(db)]);
  assert.deepEqual([a.status, b.status].sort(), ['ok', 'taken']);
  assert.equal(row.status, 'elegida');
  // Una tercera, más tarde: ya elegida.
  assert.equal((await claimPending(db)).status, 'taken');
  // Sin la columna: se sigue sin protección.
  assert.equal((await claimPending({ read: async () => ({ available: false }), updateIfWaiting: async () => 0 })).status, 'unavailable');
});
