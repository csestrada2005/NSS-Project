import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDirectionOptions, distinctEnough, traitDistance } from '../src/utils/directionProposal.js';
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

test('las 7 opciones; las 2 recomendadas primero con el porqué de la IA', () => {
  const opts = buildDirectionOptions({ palette: brandPalette, aiDirections: ai('editorial-serif', 'dark-cinematic') });
  assert.equal(opts.length, 7);
  assert.deepEqual(ids(opts).slice(0, 2), ['editorial-serif', 'dark-cinematic']);
  assert.deepEqual(opts.map((o) => o.recommended), [true, true, false, false, false, false, false]);
  assert.equal(opts[0].why, 'porqué de editorial-serif');
  assert.equal(opts[1].fontPair, 1);
});

test('dos propuestas parecidas: la segunda se cambia por la más distinta, SIN porqué inventado', () => {
  // Editorial + suiza: claras, sobrias, rectas (sólo cambian serif/sans).
  assert.equal(distinctEnough('editorial-serif', 'minimal-swiss'), false);
  const opts = buildDirectionOptions({ palette: brandPalette, aiDirections: ai('editorial-serif', 'minimal-swiss') });
  assert.equal(opts[0].id, 'editorial-serif');
  assert.notEqual(opts[1].id, 'minimal-swiss');
  assert.ok(distinctEnough(opts[0].id, opts[1].id));
  assert.equal(opts[1].why, null, 'la UI pone la frase fija de su dirección');
  // Cada dirección tiene al menos 2 compañeras válidas.
  for (const a of ['editorial-serif', 'dark-cinematic', 'soft-organic', 'bold-geometric', 'minimal-swiss']) {
    const partners = ['editorial-serif', 'dark-cinematic', 'soft-organic', 'bold-geometric', 'minimal-swiss'].filter((b) => b !== a && traitDistance(a, b) >= 2);
    assert.ok(partners.length >= 2, a);
  }
});

test('los colores de la marca nunca cambian; la cinematográfica lleva neutros oscuros', () => {
  const opts = buildDirectionOptions({ palette: brandPalette, aiDirections: ai('soft-organic', 'dark-cinematic') });
  for (const o of opts) {
    assert.equal(color(o, '--brand-primary'), '12 70% 48%', o.id);
    assert.equal(color(o, '--brand-accent'), '160 40% 30%', o.id);
  }
  const cin = opts.find((o) => o.id === 'dark-cinematic');
  assert.ok(Number(color(cin, '--brand-bg').split(' ')[2].replace('%', '')) < 15);
});

test('fondo claro PEDIDO en la descripción: la cinematográfica no va al frente, sí en las otras con la nota', () => {
  const opts = buildDirectionOptions({
    palette: brandPalette, aiDirections: ai('dark-cinematic', 'editorial-serif'), background: 'light',
  });
  assert.ok(!opts.filter((o) => o.recommended).some((o) => o.id === 'dark-cinematic'));
  const cin = opts.find((o) => o.id === 'dark-cinematic');
  assert.equal(cin.darkNote, true);
  assert.equal(color(cin, '--brand-primary'), '12 70% 48%');
  // Sin fondo pedido (los colores de marca no dicen nada del fondo): la de la IA va al frente.
  const none = buildDirectionOptions({ palette: brandPalette, aiDirections: ai('dark-cinematic', 'editorial-serif') });
  assert.equal(none[0].id, 'dark-cinematic');
  assert.equal(none[0].darkNote, false);
});

test('fondo oscuro PEDIDO ("estilo oscuro"): todas las opciones salen con fondo oscuro', () => {
  const opts = buildDirectionOptions({ palette: brandPalette, aiDirections: ai('dark-cinematic', 'editorial-serif'), background: 'dark' });
  for (const o of opts) {
    assert.ok(Number(color(o, '--brand-bg').split(' ')[2].replace('%', '')) < 15, `${o.id}: ${color(o, '--brand-bg')}`);
  }
});

test('Parkeame (premium, enérgico, oscuro): DOS recomendadas, cinematográfica + otra distinta que encaja con algo', () => {
  const opts = buildDirectionOptions({
    palette: brandPalette, aiDirections: ai('dark-cinematic'),
    hints: { positioning: { price: 'premium' } }, energy: 'loud', background: 'dark',
  });
  const rec = opts.filter((o) => o.recommended);
  assert.equal(rec.length, 2);
  assert.equal(rec[0].id, 'dark-cinematic');
  assert.ok(distinctEnough(rec[0].id, rec[1].id));
  assert.equal(rec[1].why, null, 'la IA no la propuso: frase fija');
  assert.equal(opts.length - rec.length, 5);
});

test('azul marino sobre fondo oscuro: nunca como texto, sólo superficie con texto claro', () => {
  const navy = brandPalette.map((p) => (p.var === '--brand-primary' ? { ...p, hsl: '220 60% 14%' } : p));
  const cin = buildDirectionOptions({ palette: navy, aiDirections: ai('dark-cinematic', 'editorial-serif') })
    .find((o) => o.id === 'dark-cinematic');
  assert.equal(cin.primaryOnBg, false);
  assert.match(cin.colorNotes.join(' '), /--brand-primary .* too close to the background/);
  assert.equal(color(cin, '--brand-primary'), '220 60% 14%');
  assert.match(cin.onPrimary, /9[0-9]%$/, 'texto claro sobre el botón');
});

test('brief caído: las 7 sin recomendada, con colores provisionales', () => {
  const opts = buildDirectionOptions({ palette: null, aiDirections: [] });
  assert.equal(opts.length, 7);
  assert.ok(opts.every((o) => !o.recommended && o.why === null && o.provisionalColors));
});

test('encaje primero (Samuel 2026-10-15): fondo claro pedido, premium y calmado → editorial primero y la más distinta no bloqueada de segunda (6D-4a: siempre 2)', () => {
  const opts = buildDirectionOptions({
    palette: brandPalette,
    // La IA propone una segunda distinta pero que no encaja (geométrica: accesible y enérgica).
    aiDirections: ai('editorial-serif', 'bold-geometric'),
    hints: { positioning: { price: 'premium' } },
    energy: 'calm',
    background: 'light',
  });
  const rec = opts.filter((o) => o.recommended);
  assert.equal(rec.length, 2);
  assert.equal(rec[0].id, 'editorial-serif');
  assert.equal(rec[0].why, 'porqué de editorial-serif');
  assert.equal(opts.length, 7);
  // La cinematográfica es distinta pero el fondo claro se pidió: no entra de relleno.
  assert.equal(opts.find((o) => o.id === 'dark-cinematic').recommended, false);
  // La segunda no la propuso la IA con porqué propio de editorial: lleva su frase fija (why null) salvo que la IA la haya escrito.
  assert.notEqual(rec[1].id, 'editorial-serif');
});

test('encaje primero: si la 1.ª de la IA no encaja, va al frente la que sí', () => {
  const opts = buildDirectionOptions({
    palette: brandPalette, aiDirections: ai('bold-geometric', 'minimal-swiss'),
    hints: { positioning: { price: 'premium' } }, energy: 'calm',
  });
  assert.equal(opts[0].id, 'minimal-swiss');
  assert.equal(opts[0].why, 'porqué de minimal-swiss');
  assert.ok(opts.filter((o) => o.recommended).every((o) => o.id !== 'bold-geometric'));
});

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

test('Callejera: solo se ofrece con material fuerte (2+ fotos de producto); sin él, nunca, ni aunque la IA la proponga', async () => {
  const { hasStrongMaterial } = await import('../src/utils/directionProposal.js');
  const prod = (n) => Array.from({ length: n }, () => ({ roles: ['product'] }));
  assert.equal(hasStrongMaterial(prod(1)), false);
  assert.equal(hasStrongMaterial([{ roles: ['hero'] }, { roles: ['gallery'] }, { roles: ['logo'] }]), false);
  assert.equal(hasStrongMaterial(prod(2)), true);
  const sin = buildDirectionOptions({ palette: brandPalette, aiDirections: ai('street-maximalist', 'editorial-serif') });
  assert.equal(sin.some((o) => o.id === 'street-maximalist'), false);
  assert.equal(sin[0].id, 'editorial-serif');
  const con = buildDirectionOptions({ palette: brandPalette, aiDirections: ai('street-maximalist', 'editorial-serif'), strongMaterial: true });
  assert.equal(con[0].id, 'street-maximalist');
  assert.equal(con.length, 8);
});
