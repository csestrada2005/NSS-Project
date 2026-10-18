/** Type surface for src/utils/catalogChat.js (K4b, 2026-10-18). */
import type { CatalogProduct } from './siteData.js';

export type ProductOp =
  | { op: 'add'; name: string; price?: number; category?: string; description?: string }
  | { op: 'edit'; id: string; name?: string; price?: number; category?: string; description?: string }
  | { op: 'remove'; id: string }
  | { op: 'move'; id: string; to: 'first' | 'last' | number }
  | { op: 'photo'; id: string; photo: string };
export interface VerifiedProductOps {
  ops: ProductOp[];
  ambiguous: { match: string; names: string[] }[];
  notFound: string[];
  /** ids cuyos textos pidió el usuario que escriba la IA; null si no lo pidió. */
  describe: string[] | null;
}
export function findProduct(products: CatalogProduct[], match: string): { product?: CatalogProduct; candidates: CatalogProduct[] };
export function verifyProductOps(message: string, raw: unknown, products: CatalogProduct[], opts?: { photoUrl?: string | null; describeOffered?: boolean; describeAnswered?: boolean }): VerifiedProductOps;
export function applyProductOps(products: CatalogProduct[], ops: ProductOp[]): { products: CatalogProduct[]; changes: { op: string; name: string; detail?: Record<string, unknown> }[] };
export function productsOnly(verified: VerifiedProductOps, intentFactsOnly: boolean | undefined): boolean;
export function productsOnlyMessage(message: string): boolean;
export function isAffirmative(message: string): boolean;
export function shortReply(message: string): 'yes' | 'no' | null;
