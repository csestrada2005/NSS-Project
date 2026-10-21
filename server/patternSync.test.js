import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedText, loadActivePatterns, rowFromPattern, syncMissingPatterns } from './patternSync.js';

// 2026-10-12 (P4/S1): Render copia a forge_patterns los patrones activos que
// falten. Sólo añade; nunca los bloqueados.

// `rows`: nombres (fila igual al registro de P) o filas completas { name, category, description, code_example, tags }.
// `noEmbedding`: nombres de filas retiradas (huella null).
function fakeDb(rows, noEmbedding = []) {
  const inserted = [];
  const updated = [];
  const data = rows.map((r) => (typeof r === 'string' ? { ...rowFromPattern(P(r)), name: r } : r));
  return {
    inserted,
    updated,
    from: () => ({
      select: (cols) => {
        const q = { then: (res) => res({ data, error: null }) };
        q.is = async () => ({ data: noEmbedding.map((name) => ({ name })), error: null });
        return q;
      },
      insert: async (row) => { inserted.push(row); return { error: null }; },
      update: (patch) => ({ eq: async (col, name) => { updated.push({ col, name, patch }); return { error: null }; } }),
    }),
  };
}

const P = (id) => ({ id, triggerDescription: `desc ${id}`, dependencies: ['react'], codeContext: `code ${id}`, rules: ['a', 'b', 'c'] });

test('loadActivePatterns lee registry.ts: activos, sin bloqueados', async () => {
  const patterns = await loadActivePatterns();
  const ids = patterns.map((p) => p.id);
  assert.ok(ids.includes('rhf-zod-validation'));
  assert.ok(ids.includes('framer-motion-hero-entrance'));
  assert.ok(!ids.includes('shopify-storefront-cart-flow'));
  assert.ok(!ids.includes('supabase-pgvector-rag-storage'));
});

test('sólo añade los que faltan, con su huella', async () => {
  const sb = fakeDb(['ya-esta']);
  const r = await syncMissingPatterns({ sb, patterns: [P('ya-esta'), P('nuevo')], embed: async () => new Array(768).fill(0) });
  assert.deepEqual(r.missing, ['nuevo']);
  assert.deepEqual(r.added, ['nuevo']);
  assert.equal(sb.inserted.length, 1);
  assert.equal(sb.inserted[0].name, 'nuevo');
  assert.equal(sb.inserted[0].embedding.length, 768);
  assert.match(sb.inserted[0].code_example, /RULES:\n1\. a\n2\. b\n3\. c/);
});

test('vista previa (apply:false) no escribe ni pide huellas', async () => {
  const sb = fakeDb([]);
  let calls = 0;
  const r = await syncMissingPatterns({ sb, patterns: [P('x')], embed: async () => { calls++; return []; }, apply: false });
  assert.deepEqual(r.missing, ['x']);
  assert.equal(calls, 0);
  assert.equal(sb.inserted.length, 0);
});

test('si Gemini falla, ese patrón queda en fallidos y no se inserta', async () => {
  const sb = fakeDb([]);
  const r = await syncMissingPatterns({ sb, patterns: [P('x')], embed: async () => { throw new Error('Gemini 403'); } });
  assert.deepEqual(r.failed, [{ id: 'x', error: 'Gemini 403' }]);
  assert.equal(sb.inserted.length, 0);
});

test('texto de huella igual al de scripts/embed-patterns.ts', () => {
  assert.equal(embedText(rowFromPattern(P('x'))), 'x. Category: catalog. desc x. Tags: react.');
});

test('registry.ts manda: una receta que cambió en el código se ACTUALIZA en la base (y una edición a mano se sobrescribe)', async () => {
  const stale = { ...rowFromPattern(P('vieja')), name: 'vieja', code_example: 'texto viejo editado a mano' };
  const sb = fakeDb([stale, 'igual']);
  let embeds = 0;
  const r = await syncMissingPatterns({ sb, patterns: [P('vieja'), P('igual')], embed: async () => { embeds++; return new Array(768).fill(0); } });
  assert.deepEqual(r.changed, ['vieja']);
  assert.deepEqual(r.updated, ['vieja']);
  assert.equal(sb.updated.length, 1);
  assert.deepEqual([sb.updated[0].col, sb.updated[0].name], ['name', 'vieja']);
  assert.ok(sb.updated[0].patch.code_example.startsWith('code vieja'));
  assert.equal(embeds, 0, 'sólo cambió el texto del código: la huella (nombre, descripción, etiquetas) no se recalcula');
  assert.equal(sb.inserted.length, 0);
});

test('si cambia la descripción, la huella se recalcula', async () => {
  const stale = { ...rowFromPattern(P('x')), name: 'x', description: 'descripción vieja' };
  const sb = fakeDb([stale]);
  let embeds = 0;
  await syncMissingPatterns({ sb, patterns: [P('x')], embed: async () => { embeds++; return new Array(768).fill(0); } });
  assert.equal(embeds, 1);
  assert.equal(sb.updated[0].patch.embedding.length, 768);
});

test('vista previa (apply:false) no actualiza nada; y un fallo de Gemini deja la fila vieja', async () => {
  const stale = { ...rowFromPattern(P('x')), name: 'x', description: 'vieja' };
  const preview = fakeDb([stale]);
  const r = await syncMissingPatterns({ sb: preview, patterns: [P('x')], embed: async () => [], apply: false });
  assert.deepEqual(r.changed, ['x']);
  assert.equal(preview.updated.length, 0);
  const sb = fakeDb([stale]);
  const f = await syncMissingPatterns({ sb, patterns: [P('x')], embed: async () => { throw new Error('Gemini 403'); } });
  assert.deepEqual(f.failed, [{ id: 'x', error: 'Gemini 403' }]);
  assert.equal(sb.updated.length, 0);
});

test('una receta que ya no está en el código se RETIRA (huella null); las de otra categoría no se tocan', async () => {
  const gone = { ...rowFromPattern(P('borrada')), name: 'borrada' };
  const seed = { ...rowFromPattern(P('vieja-semilla')), name: 'vieja-semilla', category: 'ui' };
  const already = { ...rowFromPattern(P('ya-retirada')), name: 'ya-retirada' };
  const sb = fakeDb(['queda', gone, seed, already], ['ya-retirada']);
  const r = await syncMissingPatterns({ sb, patterns: [P('queda')], embed: async () => [] });
  assert.deepEqual(r.retired, ['borrada']);
  assert.deepEqual(sb.updated.map((u) => [u.name, u.patch.embedding]), [['borrada', null]]);
});

test('una receta retirada que VUELVE al código recupera su huella', async () => {
  const sb = fakeDb(['vuelve'], ['vuelve']);
  const r = await syncMissingPatterns({ sb, patterns: [P('vuelve')], embed: async () => new Array(768).fill(0) });
  assert.deepEqual(r.updated, ['vuelve']);
  assert.equal(sb.updated[0].patch.embedding.length, 768);
});
