/** Type surface for src/utils/objectPlan.js (2026-10-15). */
export interface PlannedObject {
  name: string;
  scene: string;
  medium: string;
  photoQuery: string;
  matchWords: string[];
  persist: boolean;
  context: 'scene' | 'section';
  piece: '' | 'notification' | 'scan' | 'payment';
  downgradedFrom?: string;
  reason?: string;
}
export interface StockPhoto { url: string; description: string; author_name?: string; author_link?: string; download_location?: string; color?: string; description_fallback?: boolean }
export function parseObjects(raw: unknown): PlannedObject[];
export interface ObjectCtx { direction: string; screenshots: number; digital?: boolean; features?: string[] }
export function nextMedium(fromId: string, ctx: ObjectCtx, obj?: Partial<PlannedObject>): string;
export function resolveObjects(objects: PlannedObject[], ctx: ObjectCtx): { resolved: PlannedObject[]; searches: PlannedObject[] };
export const DARK_PHOTO_MAX_LUMINANCE: number;
export const PEOPLE_RE: RegExp;
export const NO_STOCK_PEOPLE_DIRECTIONS: Set<string>;
export const NO_PEOPLE_TEXT: RegExp;
export function withoutPeople<T extends { description?: string }>(images: T[], min?: number): T[];
export function fitsPhotoMood(img: { color?: string } | null | undefined, direction: string): boolean;
export function matchPhotos<T extends StockPhoto>(images: T[], words: string[], direction: string): T[];
export function objectPhotosBlock(entries: { name: string; photos: StockPhoto[] }[]): string;
export function objectsNote(resolved: PlannedObject[], photosByName: Map<string, StockPhoto[]>): string;
export function objectPlanInstruction(direction: string, screenshots: number, facts?: { digital: boolean; features: string[] }): string;
