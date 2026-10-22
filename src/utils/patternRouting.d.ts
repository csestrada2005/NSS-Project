export const MAX_PATTERN_CHARS_PER_STEP: number;
export const MAX_PATTERN_CHARS_FOR_MIGRATIONS: number;
export const PATTERN_PRIORITY: string[];
export function sortByPriority(ids: string[]): string[];
/** Los patrones pedidos + los que siempre los acompañan (login → recuperar contraseña). */
export function withRequiredCompanions(ids: readonly string[] | null | undefined): string[];
export function appliesTo(id: string, filePath: string, description?: string): boolean;
export function patternsForStep(
  blocks: { id: string; text: string }[],
  filePath: string,
  description?: string,
  maxChars?: number
): { text: string; ids: string[] };
