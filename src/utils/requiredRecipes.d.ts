/** Type surface for src/utils/requiredRecipes.js (2026-10-15). */
export const SECTION_RECIPES: { id: string; match: RegExp; recipes: string[] }[];
export function requiredRecipes(input: { request: string; designMd?: string }): { ids: string[]; reasons: Record<string, string> };
export function mergeRecipes(required: string[], classifier: string[] | undefined): string[];
export function formsWithoutStorage(request: string, steps: { file_path?: string }[]): string | null;
