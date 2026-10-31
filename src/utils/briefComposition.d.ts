/** Type surface for src/utils/briefComposition.js (6D-3, 2026-10-28). */
export interface Composition {
  protagonist: { kind: string; why: string };
  signature: { idea: string; source: string; kit_piece: string | null; file?: string; component?: string; points?: { x: number; y: number; label: string; href: string }[] } | null;
  function: { kind: string; area: string | null };
  later: string[];
  sections: string[];
  /** Solo tras resolveComposition: «client_photo→big_text» cuando la realidad del proyecto no alcanzó. */
  adjusted?: string | null;
}
export const PROTAGONISTS: string[];
export const FUNCTIONS: string[];
export function functionKindOf(designMd: string | undefined): string | null;
export const KIT_SIGNATURES: string[];
export function parseComposition(raw: unknown): Composition | null;
export function materialRoles(photos: { roles?: string[] }[] | undefined, opts?: { rolesPending?: boolean }): { hasLogo: boolean; hasIllustration: boolean };
export function resolveComposition(comp: Composition | null | undefined, ctx?: { hasClientPhotos?: boolean; hasLogo?: boolean; hasIllustration?: boolean }): Composition | null;
export function compositionMarkdown(comp: Composition | null | undefined, heroLine?: string, opts?: { sheetText?: string; hasWhatsapp?: boolean }): string;
export function buttonTargetSaid(text: string | null | undefined): boolean;
export function declaredSignaturePiece(designMd: string | undefined): string | null;
export function hasComposition(designMd: string | undefined): boolean;
