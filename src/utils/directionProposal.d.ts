/** Type surface for src/utils/directionProposal.js. 2026-10-14 (bloque 2b). */
export interface DirectionOption {
  id: string;
  version: number;
  fontPair: number;
  recommended: boolean;
  /** Porqué escrito por la IA para esta dirección; null = frase fija de la UI. */
  why: string | null;
  palette: { var: string; hsl: string }[];
  onPrimary: string;
  onAccent: string;
  primaryOnBg: boolean;
  accentOnBg: boolean;
  colorNotes: string[];
  /** El pedido pidió fondo claro y esta dirección es oscura. */
  darkNote: boolean;
  /** Sin brief ni colores del usuario: la miniatura lo dice. */
  provisionalColors: boolean;
  /** 6D-4b: la forma de portada que eligió la IA para esta dirección (cruda; propose la contrasta). */
  aiHeroForm?: string | null;
  /** 6D-4b: la forma de portada de esta propuesta, ya contrastada con las permitidas. */
  heroForm?: string;
}
export const DIRECTION_IDS: string[];
export function traitDistance(a: string, b: string): number;
export function distinctEnough(a: string, b: string): boolean;
export function directionNeutrals(id: string, primaryHsl: string): { bg: string; fg: string; muted: string };
export function buildDirectionOptions(input: {
  palette: { var: string; hsl: string }[] | null;
  aiDirections?: unknown[];
  hints?: {
    pinnedPrimaryHsl?: string;
    pinnedAccentHsl?: string;
    positioning?: { hasMaterial?: boolean; price?: string };
  };
  /** Carácter que la IA dedujo del pedido. */
  energy?: 'calm' | 'loud';
  /** Fondo que el PEDIDO pide explícitamente. */
  background?: 'light' | 'dark' | 'none';
  /** Fondo de la ficha de marca (si la hay): manda sobre la dirección cuando el pedido no dice nada. */
  brandBackground?: 'light' | 'dark' | null;
  strongMaterial?: boolean;
}): DirectionOption[];

export function hasStrongMaterial(photos: { roles?: string[] }[] | null | undefined): boolean;

/** Fondo (claro/oscuro) del color con papel «background» de la ficha de marca, o null. */
export function brandBackgroundOf(sheet: { colors: { hex: string; role: string }[] } | null | undefined): 'light' | 'dark' | null;
