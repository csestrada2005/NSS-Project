/** Type surface for src/utils/tastePalettes.js (6D-L1/U1). */
import type { SuggestedPalette } from './colorPaletteSuggest.js';
export function moodScores(prompt: string): Record<string, number>;
export function suggestTastePalettes(promptText: string, limit?: number, random?: () => number): SuggestedPalette[];
