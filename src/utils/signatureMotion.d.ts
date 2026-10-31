/** Type surface for src/utils/signatureMotion.js (6E · E-D). */
export const MOTION_MIN_RATIO: number;
export interface ReadPoint { label: string; x: number; y: number }
export function pointsFromReading(text: string | undefined | null): ReadPoint[];
export function uploadForSource<U extends { name: string }>(source: string | undefined, uploads: U[] | undefined): U | null;
export function usablePoints(points: ReadPoint[] | undefined, blocks: Array<Record<string, unknown>> | undefined): { x: number; y: number; label: string; href: string }[];
export function chooseSignatureMotion(
  signature: { source: string } | null | undefined,
  uploads: { name: string; url: string; width?: number | null; height?: number | null; points?: ReadPoint[]; svg?: string }[] | undefined,
  blocks?: Array<Record<string, unknown>>,
): null | { piece: 'firma/LineReveal' | 'firma/StrokeDraw'; url: string; name: string; ratio: number; points: { x: number; y: number; label: string; href: string }[]; component?: { path: string; content: string } };
export function withSignatureMotion<C extends { signature: unknown } | null | undefined>(
  composition: C,
  uploads: { name: string; url: string; width?: number | null; height?: number | null; points?: ReadPoint[]; svg?: string }[] | undefined,
  blocks?: Array<Record<string, unknown>>,
): { composition: C; motion: ReturnType<typeof chooseSignatureMotion> };
