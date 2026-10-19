/** Type surface for src/utils/catalog.js (K4, 2026-10-18). */
import type { SiteData, CatalogProduct, ProductVariant, Shipping } from './siteData.js';

export const CATALOG_TS: string;
export const CATALOG_EXAMPLES: string;
export const CATALOG_PAGE: number;
export const EMPTY_EXAMPLES_TS: string;
export function parsePrice(v: unknown): number | null;
export function cleanProducts(list: unknown): CatalogProduct[];
export function cleanVariants(list: unknown): ProductVariant[];
export function cleanShipping(s: unknown): Shipping | null;
export function formatMoney(n: number, country: string | null | undefined, currency?: string | null): string;
export function currencyStated(message: string): string | null;
export function currencyOf(data: Partial<SiteData> | null | undefined): { symbol: string; locale: string } | null;
export function currencyFor(country: string | null | undefined): { symbol: string; locale: string } | null;
export function poolPhotos(designMd: string | null | undefined): { src: string; alt: string }[];
export function assignIllustrations<T extends Partial<SiteData>>(data: T, designMd: string | null | undefined): T & { products: CatalogProduct[] };
export function productsWithoutPhoto(data: Partial<SiteData> | null | undefined): number;
export function renderCatalogTs(data: Partial<SiteData> | null | undefined): string;
