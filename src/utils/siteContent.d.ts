/** Type surface for src/utils/siteContent.js (K3b, 2026-10-18). */
import type { SiteData } from './siteData.js';

export interface ClaimDef {
  key: string;
  kind: 'service' | 'health' | 'number' | 'price';
  label: { es: string; en: string };
  claim: RegExp;
  /** K3d: botón corto que empieza con el verbo ("Pedir pan"). */
  cta?: RegExp;
  said: RegExp;
}
export interface UnstatedClaim { key: string; kind: string; label: { es: string; en: string }; match: string }
export type ContentKind = 'catalog' | 'story' | 'testimonials' | 'team' | 'faq';
export interface ContentSection {
  kind: ContentKind;
  file: string;
  slug: string;
  section: number;
  label: string;
  items?: number;
  /** Catálogo: el archivo de datos con los productos. */
  data?: string;
  hash: string;
  /** K3d: el código de la sección (y sus datos): cualquier cambio confirma el borrador. */
  raw: string;
}

export const CLAIMS: ClaimDef[];
export const OMITTED_KINDS: ContentKind[];
export function factsOnlyMessage(message: string): boolean;
export function statedClaimKeys(message: string): string[];
export function unstatedClaims(text: string, stated: string[] | undefined): UnstatedClaim[];
export function visibleTexts(src: string): { text: string; index: number }[];
export function sectionsOf(src: string): { start: number; end: number; id: string; heading: string; body: string }[];
export function hashText(s: string): string;
export function contentSections(files: Map<string, string>): ContentSection[];
export function openDrafts(files: Map<string, string>, data: SiteData | null): ContentSection[];
export function confirmSections(data: SiteData, sections: ContentSection[]): SiteData;
export function verifiedContentKinds(message: string, claims: unknown): ContentKind[];
export function touchedDrafts(before: Map<string, string>, after: Map<string, string>, data: SiteData | null): ContentSection[];
export function catalogNames(src: string): string[];
export function catalogNamedByUser(dataSrc: string, message: string): boolean;
export function contentHash(src: string): string;
export const DRAFT_CATALOG_MAX: number;
export function catalogItemCount(src: string): number | null;
export function truncateCatalog(src: string, max?: number): string;
export function dropOmittedSteps<T extends { order: number; file_path: string; action: string; description: string; requires_steps?: number[] }>(
  steps: T[], allowedKinds?: string[],
): { steps: T[]; dropped: { file: string; kind: string }[]; nothingLeft: boolean };
