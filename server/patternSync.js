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
// Añade lo que falta y ACTUALIZA lo que cambió (registry.ts manda); nunca borra. Nunca lanza.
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

/** ¿La fila de la base ya dice lo mismo que el registro? (el registro manda) */
function sameAsRegistry(existing, row) {
  return String(existing.description ?? '').trim() === row.description.trim() &&
    String(existing.code_example ?? '').trim() === row.code_example.trim() &&
    JSON.stringify(existing.tags ?? []) === JSON.stringify(row.tags);
}

/**
 * Deja forge_patterns igual al registro (registry.ts es la única fuente de verdad, 2026-10-21):
 * añade los que faltan y ACTUALIZA los que cambiaron (con huella nueva si cambió lo que se busca).
 * Una edición a mano en la base se sobrescribe a propósito. Nunca borra: una receta que ya no está en el código se
 * RETIRA poniendo su huella en null (match_forge_patterns ignora filas sin huella, así que sale de la búsqueda);
 * si vuelve al código, se le calcula la huella y vuelve. Sólo las filas de la copia (category = 'catalog').
 * @param {{ sb: any, patterns: any[], embed: (text: string) => Promise<number[]>, apply?: boolean }} opts
 * @returns {Promise<{ before: number, missing: string[], added: string[], changed: string[], updated: string[], retired: string[], failed: { id: string, error: string }[] }>}
 */
export async function syncMissingPatterns({ sb, patterns, embed, apply = true }) {
  const { data: existing, error } = await sb.from('forge_patterns').select('name, category, description, code_example, tags');
  if (error) throw new Error(error.message);
  const { data: noHuella, error: huellaErr } = await sb.from('forge_patterns').select('name').is('embedding', null);
  if (huellaErr) throw new Error(huellaErr.message);
  const retiredNow = new Set((noHuella ?? []).map((r) => r.name));
  const have = new Map((existing ?? []).map((r) => [r.name, r]));
  const inRegistry = new Set(patterns.map((p) => p.id));
  const missing = patterns.filter((p) => !have.has(p.id));
  // Cambió el texto, o estaba retirada y volvió al código (le falta la huella).
  const changed = patterns.filter((p) => have.has(p.id) && (!sameAsRegistry(have.get(p.id), rowFromPattern(p)) || retiredNow.has(p.id)));
  const toRetire = [...have.values()].filter((r) => r.category === 'catalog' && !inRegistry.has(r.name) && !retiredNow.has(r.name));
  const result = {
    before: have.size, missing: missing.map((p) => p.id), added: [], changed: changed.map((p) => p.id), updated: [],
    retired: toRetire.map((r) => r.name), failed: [],
  };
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
  for (const p of changed) {
    const row = rowFromPattern(p);
    try {
      const patch = { description: row.description, tags: row.tags, code_example: row.code_example };
      // La huella sólo depende del nombre, la descripción y las etiquetas.
      if (retiredNow.has(p.id) || embedText(row) !== embedText({ ...row, description: have.get(p.id).description ?? '', tags: have.get(p.id).tags ?? [] })) {
        patch.embedding = await embed(embedText(row));
      }
      const { error: upErr } = await sb.from('forge_patterns').update(patch).eq('name', p.id);
      if (upErr) throw new Error(upErr.message);
      result.updated.push(p.id);
    } catch (err) {
      result.failed.push({ id: p.id, error: err?.message ?? String(err) });
    }
  }
  for (const r of toRetire) {
    const { error: retErr } = await sb.from('forge_patterns').update({ embedding: null }).eq('name', r.name);
    if (retErr) { result.failed.push({ id: r.name, error: retErr.message }); result.retired = result.retired.filter((n) => n !== r.name); }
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
    console.log(`[patterns] copiados ${r.added.length} · actualizados ${r.updated.length}${r.updated.length ? ` (${r.updated.join(', ')})` : ''} · retirados ${r.retired.length}${r.retired.length ? ` (${r.retired.join(', ')})` : ''} · ya estaban ${patterns.length - r.missing.length - r.changed.length} · fallidos ${r.failed.length}` +
      (r.failed.length ? ` (${r.failed.map((f) => `${f.id}: ${f.error}`).join('; ')})` : ''));
  } catch (err) {
    console.warn('[patterns] copia falló:', err?.message ?? err);
  }
}
