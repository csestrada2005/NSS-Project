import { SupabaseService } from './SupabaseService';
import { resolvePatterns } from './patterns/resolver';
import { PATTERN_REGISTRY } from './patterns/registry';
import { patternsForStep, sortByPriority, withRequiredCompanions } from '../utils/patternRouting.js';

interface PatternRow {
  id?: string;
  name: string;
  category: string;
  description: string;
  code_example: string;
}

/** Parecidos de la búsqueda por significado: sólo de relleno (2026-10-12). */
const VECTOR_FALLBACK_LIMIT = 2;

/**
 * Todos los patrones de un pedido; cada paso de la construcción toma los suyos
 * con forStep (T3, 2026-10-12).
 */
export interface PatternSet {
  blocks: { id: string; text: string }[];
  forStep(filePath: string, description?: string): { text: string; ids: string[] };
}

export class PatternRetriever {
  /**
   * Un solo catálogo (P4) y cada paso recibe sólo lo suyo (T3), 2026-10-12.
   *
   * Los patrones que pide el clasificador salen de la MISMA lista que él ve
   * (patterns/registry.ts) — antes se buscaban en forge_patterns, que tenía
   * otros 12. Ya no hay tope de 3 para todo el pedido: el bloque entero viajaba
   * a cada paso y por eso tenía que ser chico; ahora se ordena por seguridad
   * (patternRouting.PATTERN_PRIORITY) y cada paso toma los que tocan a su
   * archivo, bajo el tope de caracteres por paso.
   *
   * La búsqueda por significado (/api/embed-and-search) sólo rellena cuando el
   * clasificador no eligió nada, y con 2 como máximo: con un filtro de 0.3 y
   * parecidos de 0.58–0.77 entre todos, siempre traía 4 aunque no sirvieran.
   */
  public static async retrieve(
    query: string,
    requiredPatternIds: string[] = [],
  ): Promise<PatternSet> {
    // Con login, siempre también "¿Olvidaste tu contraseña?" (2026-10-14).
    const ordered = sortByPriority(withRequiredCompanions(requiredPatternIds ?? []));
    // Sin tope de tokens aquí (el tope es por paso); resolvePatterns sólo
    // descarta desconocidos, bloqueados e incompatibles.
    const direct = resolvePatterns(ordered, Number.MAX_SAFE_INTEGER);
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

    const blocks = [
      ...direct.resolved.flatMap((id) => {
        const p = PATTERN_REGISTRY.get(id);
        if (!p) return [];
        const rules = p.rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
        return [{ id: p.id, text: `=== PATTERN: ${p.id} ===\n${p.triggerDescription}\n${p.codeContext}\nRULES:\n${rules}\n=== END PATTERN ===` }];
      }),
      ...vector.slice(0, VECTOR_FALLBACK_LIMIT).map((p) => ({
        id: `vector:${p.name}`,
        text: `=== PATTERN: ${p.name} (${p.category}) ===\n${p.description}\n${p.code_example}\n=== END PATTERN ===`,
      })),
    ];

    return {
      blocks,
      forStep: (filePath, description = '') => patternsForStep(blocks, filePath, description),
    };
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
}
