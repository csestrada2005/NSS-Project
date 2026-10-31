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
  /** E-A: enlace al aviso de privacidad del cliente. */
  privacyUrl?: string | null;
  notApplicable: string[];
  /** K3b: claves de lo que el usuario afirmó (servicios, salud, cifras…), nunca su texto. */
  stated?: string[];
  /** K3b: secciones borrador que el usuario confirmó, con la huella de su texto. */
  confirmed?: { kind: string; file: string; section: number; hash: string }[];
  /** K3b: testimonios / equipo / preguntas frecuentes que el usuario sí dio. */
  content?: Partial<Record<'testimonials' | 'team' | 'faq' | 'catalog', boolean>>;
  /** K4: productos del negocio (los escribe sólo Wyrd). */
  products?: CatalogProduct[];
  /** K5: envío que definió el negocio (sin campo = no dijo nada). */
  shipping?: Shipping | null;
  /** K5: carrito de pedidos por WhatsApp — 'offered' ya se preguntó, 'yes' instalado. */
  cart?: 'offered' | 'yes';
  /** Moneda que el usuario escribió junto a un precio, como símbolo ($, €, S/…); manda sobre la del país. */
  currency?: string;
}

export interface ProductVariant { name: string; price: number | null }
/** cost fijo (0 = gratis), freeFrom = gratis desde ese monto; los dos null = se confirma. */
export interface Shipping { cost: number | null; freeFrom: number | null }

export interface CatalogProduct {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  category: string | null;
  /** Foto PROPIA del producto (Archivos o adjunta en el chat). */
  photo: string | null;
  /** Foto ilustrativa del grupo aprobado mientras no hay foto propia. */
  illustration?: { src: string; alt: string };
  /** K5: tamaños o sabores. */
  variants?: ProductVariant[];
}

export const SITE_JSON: string;
export const SITE_TS: string;
export const SITE_FACT: string;
export const SITE_DATA_FILES: string[];
export const BLOCK_FIELDS: string[];
export function withStated(data: SiteData, keys: string[], contentKinds?: string[]): SiteData;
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
export function timeStated(value: string, prompt: string): boolean;
export function daysStated(value: string, prompt: string): boolean;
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
export function siteDataFiles(data: SiteData, opts?: { withExamples?: boolean }): Map<string, string>;

// K3 (2026-10-17)
export type ChatFactKey = 'phone' | 'whatsapp' | 'email' | 'street' | 'city' | 'country' | 'hours'
  | 'instagram' | 'facebook' | 'tiktok' | 'x' | 'linkedin' | 'youtube';
export interface ChatFact { field: ChatFactKey | 'shipping'; value: string | SiteHours[] | Shipping; copiedFrom?: 'phone' | 'whatsapp' }
export interface SavedFact {
  field: ChatFactKey | 'products' | 'shipping';
  value: string | SiteHours[] | CatalogProduct[] | Shipping;
  copiedFrom?: 'phone' | 'whatsapp';
  previous: string | SiteHours[] | CatalogProduct[] | Shipping | null;
  wasNotApplicable: boolean;
  /** K4b: lo que cambió en los productos, ya redactado ("agregué Concha y Hogaza"). */
  summary?: string;
}
export interface WeekDay { closed: boolean; open: string; close: string }
export type PrePublish =
  | {
      kind: 'pending'; fields: string[]; noContact: boolean;
      claims: string[];
      /** K4: productos reales con foto ilustrativa. */
      productPhotos: number;
      /** E-A: el sitio recoge datos de personas y falta el aviso de privacidad: NO se publica. */
      privacyMissing?: boolean;
    }
  | { kind: 'examples'; samples: string[] }
  | null;

export const CONTACT_FIELDS: string[];
export const NOT_APPLICABLE_FIELDS: string[];
export const CHAT_FACT_KEYS: ChatFactKey[];
export function noContactLeft(data: SiteData | null): boolean;
export function validateFact(kind: 'phone' | 'email' | 'social', value: string | null | undefined): 'phone' | 'email' | 'social' | null;
export function cleanSiteData(data: SiteData): SiteData;
export function siteDataChanges(before: SiteData | null, after: SiteData): { filled: string[]; notApplicable: string[] };
export function verifiedChatFacts(message: string, raw: unknown, current?: SiteData | null): ChatFact[];
export function shippingStated(message: string, raw: unknown): Shipping | null;
export function missingCopySources(message: string, raw: unknown, current: SiteData | null): string[];
export function whatsappNumber(raw: string | null | undefined, country: string | null | undefined): string | null;
export function applyFacts(data: SiteData, facts: ChatFact[]): { data: SiteData; saved: SavedFact[] };
export function undoFacts(data: SiteData, saved: SavedFact[]): { data: SiteData; restored: string[]; skipped: string[] };
export function weekdayNames(lang: string): string[];
export function toInputTime(value: string | null | undefined): string | null;
export function hoursToWeek(hours: SiteHours[] | null): WeekDay[] | null;
export function weekToHours(week: WeekDay[], lang: string): SiteHours[] | null;
export function exampleValuesIn(files: Map<string, string>): string[];
export function prePublishCheck(files: Map<string, string>): PrePublish;
export function collectsPersonalData(files: Map<string, string>): boolean;
export function publishedClaims(files: Map<string, string>, data: SiteData): string[];
