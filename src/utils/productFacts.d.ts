/** Type surface for src/utils/productFacts.js (2026-10-15). */
export const PRODUCT_FEATURES: string[];
export const ILLUSTRATION_FEATURE: Record<'notification' | 'scan' | 'payment', string>;
export function productFactsLine(f: { digital: boolean; features?: string[] }): string;
export function parseProductFacts(designMd: string): { digital: boolean; features: string[] };
export function featuresStatedIn(request: string, features: string[] | undefined): string[];
