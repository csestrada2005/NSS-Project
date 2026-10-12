import { SupabaseService } from './SupabaseService';
import { resolvePatterns } from './patterns/resolver';
import { PATTERN_REGISTRY } from './patterns/registry';

interface PatternRow {
  id?: string;
  name: string;
  category: string;
  description: string;
  code_example: string;
}

/** Tope del bloque de patrones (sin cambio). */
const MAX_PATTERN_CHARS = 6000;
/** Parecidos de la búsqueda por significado: sólo de relleno (2026-10-12). */
const VECTOR_FALLBACK_LIMIT = 2;

export class PatternRetriever {
  /**
   * Un solo catálogo (2026-10-12, P4). Los patrones que pide el clasificador
   * salen de la MISMA lista que él ve (patterns/registry.ts), vía resolvePatterns
   * (tope de tokens + incompatibilidades). Antes se buscaban por nombre en
   * forge_patterns, que tenía otros 12: 22 de las 23 elecciones se perdían.
   *
   * La búsqueda por significado (/api/embed-and-search) sólo rellena cuando el
   * clasificador no eligió nada, y con 2 como máximo: con un filtro de 0.3 y
   * parecidos de 0.58–0.77 entre todos, siempre traía 4 aunque no sirvieran.
   */
  public static async retrieve(
    query: string,
    requiredPatternIds: string[] = [],
  ): Promise<string> {
    const direct = resolvePatterns(requiredPatternIds ?? []);
    if (direct.dropped.length > 0) {
      console.log('[PatternRetriever] descartados:', direct.dropped.join(', '));
    }

    let vector: PatternRow[] = [];
    if (direct.resolved.length === 0) {
      try {
        vector = await this.fetchByVector(query, VECTOR_FALLBACK_LIMIT);
      } catch (err) {
        console.error('[PatternRetriever] vector search failed:', err);
      }
    }

    console.log('[PatternRetriever] direct:', direct.resolved.length, direct.resolved.join(', '),
      '| vector:', vector.length, vector.map((p) => p.name).join(', '));

    return this.format(direct.resolved, vector.slice(0, VECTOR_FALLBACK_LIMIT));
  }

  /**
   * Vector source: embed the CLEAN user prompt and similarity-search via the
   * existing /api/embed-and-search endpoint (threshold 0.3).
   */
  private static async fetchByVector(query: string, limit: number): Promise<PatternRow[]> {
    if (!query || query.trim() === '') return [];

    const authHeader = await SupabaseService.getInstance().getAuthHeader();
    const response = await fetch('/api/embed-and-search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeader,
      },
      body: JSON.stringify({ query, limit }),
    });

    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as { patterns?: PatternRow[] };
    return data.patterns ?? [];
  }
  /**
   * Bloques de patrones: primero los pedidos por el clasificador (código +
   * sus 3 reglas), después el relleno por significado. Corta en el último
   * patrón completo bajo MAX_PATTERN_CHARS.
   */
  private static format(directIds: string[], vector: PatternRow[]): string {
    const blocks = [
      ...directIds.flatMap((id) => {
        const p = PATTERN_REGISTRY.get(id);
        if (!p) return [];
        const rules = p.rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
        return [`=== PATTERN: ${p.id} ===\n${p.triggerDescription}\n${p.codeContext}\nRULES:\n${rules}\n=== END PATTERN ===`];
      }),
      ...vector.map((p) => `=== PATTERN: ${p.name} (${p.category}) ===\n${p.description}\n${p.code_example}\n=== END PATTERN ===`),
    ];

    let resultString = '';
    for (const block of blocks) {
      const separator = resultString.length > 0 ? '\n\n' : '';
      if (resultString.length + separator.length + block.length > MAX_PATTERN_CHARS) break;
      resultString += separator + block;
    }
    return resultString;
  }
}
