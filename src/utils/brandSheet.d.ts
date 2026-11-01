/** Type surface for src/utils/brandSheet.js (plain JS so node tests import it). 2026-10-27. */
export type BrandRole = 'primary' | 'accent' | 'background' | 'text' | 'other';
export interface BrandSheet {
  colors: { hex: string; role: BrandRole; name: string }[];
  fonts: { name: string; role: 'heading' | 'body'; weight: number | null }[];
  claim: string;
  audience: string;
  sections: string[];
  form_fields: string[];
  logo_rules: string;
  avoid: string[];
  /** Lo que la IA puso y NO está en el material (se descartó). */
  dropped: string[];
}
export interface FontPick { family: string; weight: number }
export interface FontOverride { heading?: FontPick; body?: FontPick }
export const BRAND_FONTS: Readonly<Record<string, number[]>>;
export const FONT_EQUIVALENTS: Readonly<Record<string, string>>;
export function hexToHsl(hex: string): string | null;
export function normalizeBrandSheet(raw: unknown, note: string): BrandSheet | null;
export function pickBrandColors(sheet: Pick<BrandSheet, 'colors'> | null | undefined): { primary: string | null; accent: string | null };
export function applyBrandColors(
  palette: { var: string; hsl: string }[],
  sheet: Pick<BrandSheet, 'colors'> | null | undefined,
): { palette: { var: string; hsl: string }[]; applied: { primary: string | null; accent: string | null } };
export interface FontSubstitution { from: string; paid: string; to: string; weight: number | null }
/** A7: las letras de paga que el texto nombra y la libre que Wyrd usa en su lugar. */
export function fontSubstitutions(text: string | undefined | null): FontSubstitution[];
export function resolveBrandFonts(fonts: BrandSheet['fonts'] | undefined): {
  override: FontOverride | null;
  substitutions: { from: string; to: string }[];
  unknown: string[];
};
export function fontOverrideLine(override: FontOverride | null | undefined): string;
export function parseFontOverride(line: string): FontOverride | null;
export function brandSheetMarkdown(
  sheet: BrandSheet | null | undefined,
  fontNotes?: { substitutions: { from: string; to: string }[]; unknown: string[] },
): string;
