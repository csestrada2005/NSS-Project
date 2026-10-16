/** Type surface for src/utils/siteData.js (K2, 2026-10-16). */

export interface SiteHours { days: string; open: string; close: string }

export interface StatedFacts {
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  address: { street: string | null; city: string | null; country: string | null };
  hours: SiteHours[] | null;
  social: Record<string, string | null>;
}

export interface SiteData extends StatedFacts {
  version: 1;
  lang: 'es' | 'en';
  name: string | null;
  tagline: string | null;
  logo: string | null;
  notApplicable: string[];
}

export const SITE_JSON: string;
export const SITE_TS: string;
export const SITE_FACT: string;
export const SITE_DATA_FILES: string[];
export const SOCIAL_NETWORKS: string[];
export const PENDING_FIELDS: string[];
export const SITE_FACT_TSX: string;

export function pendingLabel(field: string, lang?: string): string;
export function phoneStated(value: string, prompt: string): boolean;
export function emailStated(value: string, prompt: string): boolean;
export function socialStated(value: string, prompt: string): boolean;
export function streetStated(value: string, prompt: string): boolean;
export function placeStated(value: string, prompt: string): boolean;
export function hoursStated(prompt: string): boolean;
export function isGenericName(name: string | null | undefined): boolean;
export function brandNameFor(input: { prompt: string; aiName?: string | null; projectName?: string | null }): string | null;
export function factsStatedIn(prompt: string, raw: unknown): StatedFacts;
export function droppedFacts(raw: unknown, kept: StatedFacts): string[];
export function buildSiteData(input: { name: string | null; tagline: string | null; facts?: StatedFacts; lang?: string }): SiteData;
export function parseSiteData(json: string | undefined | null): SiteData | null;
export function pendingFields(data: SiteData | null): string[];
export function renderSiteTs(data: SiteData): string;
export function withSiteData(
  modified: Map<string, string>,
  original: Map<string, string>,
): { files: Map<string, string>; discarded: string[] };
export function siteDataFiles(data: SiteData): Map<string, string>;
