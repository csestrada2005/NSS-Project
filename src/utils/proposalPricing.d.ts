export const MONTHS: number;
export const CASH_DISCOUNT: number;
export const DEFAULT_PROMO_MONTHLY: number;
export const DEFAULT_LIST_MONTHLY: number;
export const DEFAULT_VALID_DAYS: number;
export type SchemeKey = 'tres' | 'dos' | 'contado';
export const SCHEME_KEYS: SchemeKey[];
export interface Scheme { payments: number; each: number; total: number; saves?: number }
export type Schemes = Record<SchemeKey, Scheme>;
export function schemesFor(monthly: number): Schemes;
export function proposalPricing(input: { promo: number; list: number }): { promo: Schemes; list: Schemes; monthlySavings: number };
export function addBusinessDays(from: Date, n: number): string;
export function addMonths(from: Date, n: number): string;
export const COMPONENTS: { key: string; es: string; detail: string; benefit: string; legacy?: boolean }[];
export const DEFAULT_COMPONENTS: Record<string, boolean>;
export function pieceOn(components: Record<string, boolean> | null | undefined, key: string): boolean;
export function scopeText(components: Record<string, boolean> | null | undefined): string;
