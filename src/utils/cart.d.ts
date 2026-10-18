/** Type surface for src/utils/cart.js (K5, 2026-10-18). */
import type { SiteData } from './siteData.js';

export const CART_TSX_PATH: string;
export const CHECKOUT_PATH: string;
export const CART_TSX: string;
export const CHECKOUT_TS: string;
export function cartRequested(message: string): boolean;
export function cartOfferApplies(data: SiteData | null | undefined): boolean;
