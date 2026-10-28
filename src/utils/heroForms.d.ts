/** Type surface for src/utils/heroForms.js (6D-4b-1, 2026-10-28). */
export interface HeroPhoto { url?: string; name?: string; width?: number | null; height?: number | null; roles?: string[] }
export const HERO_FORMS: Record<string, string>;
export const HERO_FORM_IDS: string[];
export const FORM_THUMB_LAYOUT: Record<string, string>;
export function allowedHeroForms(ctx: { protagonist: string; functionKind?: string; kitPiece?: string | null; photos?: HeroPhoto[] }): string[];
export function chooseHeroForms(allowed: string[], picks: (string | undefined | null)[]): { forms: [string, string]; changed: [boolean, boolean] };
export function resolveHeroForm(form: string | undefined, allowed: string[], otherForm?: string | null): string;
export function heroFormLine(form: string): string;
export function parseHeroForm(designMd: string | undefined): string | null;
export function setHeroForm(designMd: string, form: string): string;
export function allowedFromDesign(designMd: string | undefined): string[];
export function detectHeroForm(src: string | undefined): string | null;
