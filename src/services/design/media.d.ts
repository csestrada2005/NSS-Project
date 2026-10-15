/** Type surface for src/services/design/media.js (2026-10-15). */
export interface Medium {
  id: 'photo' | 'device-frame' | 'product-illustration' | 'tell' | 'icon' | 'svg-trace' | 'svg-illustration';
  priority: number;
  directions: 'all' | string[];
  perfCost: 'none' | 'low' | 'medium' | 'high';
  available: boolean;
  needs: 'search' | 'screenshots' | 'digital-product' | 'image' | null;
  rule: string;
}
export const MEDIA: Medium[];
export const MAX_OBJECT_SEARCHES: number;
export const PHOTOS_PER_OBJECT: number;
export const NEVER_MEDIUM: string;
export function mediaFor(direction: string, context?: string): Medium[];
