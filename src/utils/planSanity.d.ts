/** Type surface for src/utils/planSanity.js (plain JS so node tests import it). */
export interface RequiresFix { order: number; dep: number; why: 'self' | 'missing' | 'cycle' }
export function sanitizeRequires<S extends { order: number; requires_steps?: number[] }>(steps: S[]): { steps: S[]; fixes: RequiresFix[] };
export function dropOwnedSteps<S extends { order: number; file_path: string; action?: string; requires_steps?: number[] }>(
  steps: S[],
  owned: Iterable<string>,
): { steps: S[]; dropped: string[] };
