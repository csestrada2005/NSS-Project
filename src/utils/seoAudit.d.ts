/** Type surface for src/utils/seoAudit.js (node-test-importable JS). */
export const SEO_WARN_ONLY: readonly string[];
export const SEO_FIX_REQUEST: RegExp;
export const SEO_REVIEW_REQUEST: RegExp;
export const THIN_TEXT_WORDS: number;
export function visibleWords(html: string): number;
export function baseUrl(url: string | null | undefined): string | null;
export function pageUrl(base: string, path: string): string;
export function seoPages(paths: string[]): string[];
export function robotsBlocksAll(text: string): boolean;
export function robotsTxt(base: string): string;
export function sitemapXml(urls: string[]): string;
export interface SeoPage { path: string; url: string | null; issues: string[]; imgs: number; words?: number }
export interface SeoAudit { base: string | null; site: string[]; pages: SeoPage[]; fixable: number; warnings: number }
export function auditSeo(files: Map<string, string> | Iterable<[string, string]>, siteUrl: string | null): SeoAudit;
