// ---------------------------------------------------------------------------
// Copia de patrones a forge_patterns (DB PRINCIPAL de Wyrd), 2026-10-12, P4/S1.
//
// La lista oficial es src/services/patterns/registry.ts (la que ve el
// clasificador). Al arrancar, el servidor lee los patrones ACTIVOS (sin los
// bloqueados) y añade a forge_patterns los que falten, con su huella de
// búsqueda (Gemini gemini-embedding-001, 768 — el MISMO modelo que usa
// /api/embed-and-search). Corre en Render porque desde la máquina de Samuel
// (China) Google no responde.
//
// Sólo AÑADE: nunca cambia ni borra filas existentes. Nunca lanza.
// ---------------------------------------------------------------------------
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const REGISTRY_PATH = fileURLToPath(new URL('../src/services/patterns/registry.ts', import.meta.url));

/** ACTIVE_PATTERNS de registry.ts, traducido con esbuild (Node no lee .ts solo). */
export async function loadActivePatterns() {
  const source = await readFile(REGISTRY_PATH, 'utf8');
  const { code } = await esbuild.transform(source, { loader: 'ts', format: 'esm' });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  return mod.ACTIVE_PATTERNS;
}

/** Fila de forge_patterns para un patrón del catálogo. */
export function rowFromPattern(p) {
  return {
    name: p.id,
    category: 'catalog',
    description: p.triggerDescription,
    tags: p.dependencies,
    code_example: `${p.codeContext}\n\nRULES:\n${p.rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
  };
}

/** Mismo texto de huella que scripts/embed-patterns.ts. */
export function embedText(row) {
  return `${row.name}. Category: ${row.category}. ${row.description}. Tags: ${row.tags.join(', ')}.`;
}

/** Huella con Gemini; lanza si no es de 768 números. */
export function geminiEmbedder(apiKey) {
  return async (text) => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${apiKey}`,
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
  };
}

/**
 * Añade a forge_patterns los patrones que falten (por nombre).
 * @param {{ sb: any, patterns: any[], embed: (text: string) => Promise<number[]>, apply?: boolean }} opts
 * @returns {Promise<{ before: number, missing: string[], added: string[], failed: { id: string, error: string }[] }>}
 */
export async function syncMissingPatterns({ sb, patterns, embed, apply = true }) {
  const { data: existing, error } = await sb.from('forge_patterns').select('name');
  if (error) throw new Error(error.message);
  const have = new Set((existing ?? []).map((r) => r.name));
  const missing = patterns.filter((p) => !have.has(p.id));
  const result = { before: have.size, missing: missing.map((p) => p.id), added: [], failed: [] };
  if (!apply) return result;
  for (const p of missing) {
    const row = rowFromPattern(p);
    try {
      const embedding = await embed(embedText(row));
      const { error: insErr } = await sb.from('forge_patterns').insert({ ...row, embedding });
      if (insErr) throw new Error(insErr.message);
      result.added.push(p.id);
    } catch (err) {
      result.failed.push({ id: p.id, error: err?.message ?? String(err) });
    }
  }
  return result;
}

/** Al arrancar el servidor: nunca lanza, sólo deja el resultado en el log. */
export async function syncPatternsOnBoot({ sb, geminiApiKey }) {
  if (!sb || !geminiApiKey) {
    console.log('[patterns] copia omitida: falta base o GEMINI_API_KEY');
    return;
  }
  try {
    const patterns = await loadActivePatterns();
    const r = await syncMissingPatterns({ sb, patterns, embed: geminiEmbedder(geminiApiKey) });
    console.log(`[patterns] copiados ${r.added.length} · ya estaban ${patterns.length - r.missing.length} · fallidos ${r.failed.length}` +
      (r.failed.length ? ` (${r.failed.map((f) => `${f.id}: ${f.error}`).join('; ')})` : ''));
  } catch (err) {
    console.warn('[patterns] copia falló:', err?.message ?? err);
  }
}
