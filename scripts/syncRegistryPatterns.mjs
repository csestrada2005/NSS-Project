// ---------------------------------------------------------------------------
// Un solo catálogo de patrones (2026-10-12, P4).
//
// La lista oficial es src/services/patterns/registry.ts (la que ve el
// clasificador). Este script copia a forge_patterns (DB PRINCIPAL de Wyrd) los
// patrones de esa lista que aún no están, con su huella de búsqueda (Gemini
// gemini-embedding-001, 768 — el MISMO modelo que usa /api/embed-and-search;
// con otro modelo las huellas no serían comparables).
//
// Sólo AÑADE: nunca cambia ni borra filas existentes (las 12 de antes quedan).
// Los bloqueados (BLOCKED_PATTERN_IDS) no se copian.
//
//   node --experimental-strip-types scripts/syncRegistryPatterns.mjs          → sólo muestra qué haría
//   node --experimental-strip-types scripts/syncRegistryPatterns.mjs --apply  → inserta
//
// Necesita en .env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y (con --apply) GEMINI_API_KEY.
// ---------------------------------------------------------------------------
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { ACTIVE_PATTERNS } from '../src/services/patterns/registry.ts';

const APPLY = process.argv.includes('--apply');
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error('Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env');
if (APPLY && !GEMINI_API_KEY) throw new Error('Falta GEMINI_API_KEY en .env (necesaria con --apply)');

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

export function rowFromPattern(p) {
  return {
    name: p.id,
    category: 'catalog',
    description: p.triggerDescription,
    tags: p.dependencies,
    code_example: `${p.codeContext}\n\nRULES:\n${p.rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
  };
}

async function embed(text) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'models/gemini-embedding-001', content: { parts: [{ text }] }, outputDimensionality: 768 }),
    }
  );
  if (!res.ok) throw new Error(`Gemini ${res.status}`);
  const values = (await res.json())?.embedding?.values;
  if (!Array.isArray(values) || values.length !== 768) throw new Error('huella inválida');
  return values;
}

const { data: existing, error } = await sb.from('forge_patterns').select('name');
if (error) throw new Error(error.message);
const have = new Set((existing ?? []).map((r) => r.name));
const missing = ACTIVE_PATTERNS.filter((p) => !have.has(p.id));

console.log(`forge_patterns antes: ${have.size} · catálogo activo: ${ACTIVE_PATTERNS.length} · faltan: ${missing.length}`);
for (const p of missing) console.log(`  + ${p.id}`);
if (!APPLY) {
  console.log('\n(sólo vista previa — nada escrito; corre con --apply para insertar)');
  process.exit(0);
}

let ok = 0;
let failed = 0;
for (const p of missing) {
  const row = rowFromPattern(p);
  try {
    // Mismo texto de huella que scripts/embed-patterns.ts.
    const embedding = await embed(`${row.name}. Category: ${row.category}. ${row.description}. Tags: ${row.tags.join(', ')}.`);
    const { error: insErr } = await sb.from('forge_patterns').insert({ ...row, embedding });
    if (insErr) throw new Error(insErr.message);
    ok++;
    console.log(`  ✓ ${p.id}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${p.id}: ${err.message}`);
  }
}
const { count } = await sb.from('forge_patterns').select('id', { count: 'exact', head: true });
console.log(`\ninsertados: ${ok} · fallidos: ${failed} · forge_patterns después: ${count}`);
