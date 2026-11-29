/** Type surface for src/utils/seoAudit.js (node-test-importable JS). */
export const SEO_WARN_ONLY: readonly string[];
export const SEO_FIX_REQUEST: RegExp;
export function baseUrl(url: string | null | undefined): string | null;
export function pageUrl(base: string, path: string): string;
export function seoPages(paths: string[]): string[];
export function robotsBlocksAll(text: string): boolean;
export function robotsTxt(base: string): string;
export function sitemapXml(urls: string[]): string;
export interface SeoPage { path: string; url: string | null; issues: string[]; imgs: number }
export interface SeoAudit { base: string | null; site: string[]; pages: SeoPage[]; fixable: number; warnings: number }
export function auditSeo(files: Map<string, string> | Iterable<[string, string]>, siteUrl: string | null): SeoAudit;
