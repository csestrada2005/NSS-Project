/** Type surface for src/utils/directionTheme.js (plain JS so node tests import it). 2026-10-14. */
import type { DirectionVersion, FontPair } from '../services/design/directions';

export interface ResolvedDirection { id: string; version: number; spec: DirectionVersion }
export const THEME_START: string;
export const SHADCN_COLORS: string[];
export const SEMANTIC_COLORS: string[];
export const THEME_END: string;
export function parseArtDirection(designMd: string): ResolvedDirection | null;
export function currentDirection(id: string): ResolvedDirection;
export function contrastRatio(a: { h: number; s: number; l: number }, b: { h: number; s: number; l: number }): number;
export function ensureContrast(palette: { var: string; hsl: string }[]): {
  palette: { var: string; hsl: string }[];
  onPrimary: string;
  onAccent: string;
  primaryOnBg: boolean;
  accentOnBg: boolean;
  notes: string[];
};
export function hslLuminance(s: string): number;
export function directionFontHrefs(pair: FontPair): { main: string; mono: string; monoFamily: string };
export function pairWeightCount(pair: FontPair): number;
export function buildThemeCss(direction: ResolvedDirection, pairIndex: number, contrast: { onPrimary: string; onAccent: string }): string;
export function injectThemeCss(css: string, themeCss: string): string;
export function extractThemeForPreview(css: string): { theme: string; rest: string };
export function buildDirectionNote(files: Map<string, string>): string;
export const THEME_FILE: string;
export const THEME_IMPORT: string;
export function parseDesignPalette(designMd: string): { var: string; hsl: string }[] | null;
export function pairIndexFromDesign(designMd: string, spec: DirectionVersion): 0 | 1;
export function buildThemeFile(designMd: string): string | null;
export function cleanIndexCss(css: string): { css: string; removed: string[] };
export function parseUserOverrides(designMd: string): { radius?: string; shadows?: boolean; fonts?: { heading?: { family: string; weight: number }; body?: { family: string; weight: number } } };
export function applyFontOverride(pair: FontPair, override: { heading?: { family: string; weight: number }; body?: { family: string; weight: number } } | null | undefined): FontPair;
export function isDarkDesign(designMd: string | null | undefined): boolean;
