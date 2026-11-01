export const MAX_REVIEW_ITEMS: number;
export const MAX_REVIEW_CHARS: number;
export interface ReviewItem { id: string; path: string; text: string }
export function collectReviewItems(written: Map<string, string>): ReviewItem[];
export function dropLiteralSentences(items: ReviewItem[], source: string): ReviewItem[];
export function reviewListing(items: ReviewItem[]): string;
export function parseReviewReply(raw: string, items: ReviewItem[], stated?: string[]): { id: string; replacement: string }[];
export function applyReview(
  written: Map<string, string>,
  items: ReviewItem[],
  replacements: { id: string; replacement: string }[],
): { files: Map<string, string>; changed: { path: string; from: string; to: string }[] };
