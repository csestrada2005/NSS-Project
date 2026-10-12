import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedText, loadActivePatterns, rowFromPattern, syncMissingPatterns } from './patternSync.js';

// 2026-10-12 (P4/S1): Render copia a forge_patterns los patrones activos que
// falten. Sólo añade; nunca los bloqueados.

function fakeDb(names) {
  const inserted = [];
  return {
    inserted,
    from: () => ({
      select: async () => ({ data: names.map((name) => ({ name })), error: null }),
      insert: async (row) => { inserted.push(row); return { error: null }; },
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
