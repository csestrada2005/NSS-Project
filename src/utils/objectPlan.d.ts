/** Type surface for src/utils/objectPlan.js (2026-10-15). */
export interface PlannedObject {
  name: string;
  scene: string;
  medium: string;
  photoQuery: string;
  matchWords: string[];
  persist: boolean;
  downgradedFrom?: string;
  reason?: string;
}
export interface StockPhoto { url: string; description: string; author_name?: string; author_link?: string; download_location?: string }
export function parseObjects(raw: unknown): PlannedObject[];
export function nextMedium(fromId: string, ctx: { direction: string; screenshots: number }): string;
export function resolveObjects(objects: PlannedObject[], ctx: { direction: string; screenshots: number }): { resolved: PlannedObject[]; searches: PlannedObject[] };
export function matchPhotos<T extends StockPhoto>(images: T[], words: string[], direction: string): T[];
export function objectPhotosBlock(entries: { name: string; photos: StockPhoto[] }[]): string;
export function objectsNote(resolved: PlannedObject[], photosByName: Map<string, StockPhoto[]>): string;
export function objectPlanInstruction(direction: string, screenshots: number): string;
