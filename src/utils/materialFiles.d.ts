/** Type surface for src/utils/materialFiles.js (plain JS so node tests import it). 2026-10-27. */
export const MATERIAL_ACCEPT: string;
export const MAX_MATERIAL_FILES: number;
export const MAX_MATERIAL_IMAGE_BYTES: number;
export const MAX_MATERIAL_PDF_BYTES: number;
export type MaterialRejection = 'design' | 'unsupported' | 'too_large' | 'empty' | 'too_many' | 'duplicate';
export function classifyMaterial(file: { name: string; type: string; size: number }):
  | { ok: true; kind: 'document' | 'image' }
  | { ok: false; reason: 'design' | 'unsupported' | 'too_large' | 'empty' };
export function addMaterial<F extends { name: string; type: string; size: number }>(
  current: F[],
  incoming: F[],
): { accepted: F[]; rejected: { name: string; reason: MaterialRejection }[] };
