/** Type surface for src/utils/svgSignature.js (6E · E-D). */
export const SVG_MAX_BYTES: number;
export const SIGNATURE_ART_PATH: string;
export function hasStrokes(svg: string): boolean;
export function svgToJsx(markup: string): string | null;
export function signatureArtFile(markup: string): { path: string; content: string } | null;
