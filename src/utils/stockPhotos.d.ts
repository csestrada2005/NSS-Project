/** Type surface for src/utils/stockPhotos.js (2026-11-07). */
import type { BriefQuestion, OwnerAnswer } from './briefQuestions.js';
export const STOCK_LINE: string;
export function needsStockQuestion(photos: unknown[] | undefined): boolean;
export function stockQuestion(prompt: string | undefined): BriefQuestion;
export function classifyStockAnswer(answer: string | undefined): 'yes' | 'no';
export function stockPhotosOf(designMd: string | undefined): 'yes' | 'no' | null;
export function stockAllowed(owner: OwnerAnswer[] | undefined): boolean;
