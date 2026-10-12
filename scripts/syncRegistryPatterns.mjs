// ---------------------------------------------------------------------------
// Copia manual de patrones a forge_patterns (DB PRINCIPAL de Wyrd).
//
// Lo normal es que lo haga Render al arrancar (server/patternSync.js): desde
// China Google no responde. Este script queda para revisar qué falta, o para
// copiar a mano con una red que sí llegue a Google.
//
//   node scripts/syncRegistryPatterns.mjs          → sólo muestra qué haría
//   node scripts/syncRegistryPatterns.mjs --apply  → inserta (sólo añade)
//
// Necesita en .env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y (con --apply) GEMINI_API_KEY.
// ---------------------------------------------------------------------------
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { geminiEmbedder, loadActivePatterns, syncMissingPatterns } from '../server/patternSync.js';

const APPLY = process.argv.includes('--apply');
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error('Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env');
if (APPLY && !GEMINI_API_KEY) throw new Error('Falta GEMINI_API_KEY en .env (necesaria con --apply)');

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const patterns = await loadActivePatterns();
const r = await syncMissingPatterns({ sb, patterns, embed: geminiEmbedder(GEMINI_API_KEY), apply: APPLY });

console.log(`forge_patterns antes: ${r.before} · catálogo activo: ${patterns.length} · faltan: ${r.missing.length}`);
for (const id of r.missing) console.log(`  + ${id}`);
if (!APPLY) {
  console.log('\n(sólo vista previa — nada escrito; corre con --apply para insertar)');
} else {
  for (const f of r.failed) console.log(`  ✗ ${f.id}: ${f.error}`);
  console.log(`\ninsertados: ${r.added.length} · fallidos: ${r.failed.length}`);
}
