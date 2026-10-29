/** Type surface for src/services/design/directions.js (plain JS so node tests import it). 2026-10-14. */
export interface FontRole { family: string; weights: number[]; width?: number }
export interface FontPair { heading: FontRole; body: FontRole; mono?: { family: string; weight: number; full?: boolean } }
export interface DirectionTheme {
  radius: Record<string, string>;
  shadows: false | 'glow' | 'soft';
  ease: string;
  enterMs: number;
  hoverMs: number;
  display: { size: string; leading: number; tracking: string; uppercase: boolean };
  textWidth: string;
  buttonRadius: string;
  iconButtonRadius: string;
  photo: { filter: string; duotone: number; mood: 'dark' | 'any' };
  scrollbar: { width: string; thumb: 'primary' | 'fg'; radius: string };
}
export interface DirectionVersion {
  axes: { price: string; tone: string; visitor: string; density: string };
  fonts: [FontPair, FontPair];
  theme: DirectionTheme;
  /** Portada: UNA definición para la regla de la IA y para la miniatura (2b, 2026-10-15). */
  hero: { layout: 'bottom-left-shifted' | 'center-scene' | 'split-soft-media' | 'color-block-uppercase' | 'grid-data'; rule: string };
  composition: string[];
  /** Solo en la versión 1: la forma fija de cada sección. La versión 2 la reemplaza por `chrome` + `sectionPrefs`. */
  sections?: Record<'nav' | 'services' | 'about' | 'testimonials' | 'pricing' | 'contact' | 'gallery' | 'footer', string>;
  /** Versión 2: lo que sigue siendo identidad de la dirección (menú y pie). */
  chrome?: { nav: string; footer: string };
  /** Versión 2: orden de preferencia entre las formas de sección (ids de src/utils/sectionForms.js). */
  sectionPrefs?: string[];
  never: string[];
  assets: { needs: string; planB: string; requiresStrongMaterial?: boolean };
  performance?: string;
  mobile?: string;
  signature: string[];
  lint: { shadows: boolean; gradients: boolean; centeredHeadings: boolean; pureBW: boolean };
  recipes: string[];
  mediaOrder?: { scene?: string[] };
}
export const DIRECTIONS: Record<string, { label: string; versions: Record<string, DirectionVersion> }>;
export const CURRENT_VERSION: number;
export const FITS_PRICE: Record<string, string[]>;
export const TRAITS: Record<string, { dark: boolean; serif: boolean; rounded: boolean; loud: boolean }>;
export const LABEL_MONO: { family: string; weight: number };
export const MONO_TEXT: string;
export const ALLOWED_FAMILIES: Set<string>;
export const GLOBAL_NEVER: string[];
export const TEXT_NEVER: string[];
export const TYPE_RULES: string[];
export const PRECEDENCE: string;
export const HEADER_H: string;
export const GLOBAL_LINT: { forbiddenFonts: string[]; emojis: boolean; paletteClasses: boolean; handColors: boolean; headerTop: boolean; divDrawings: 'warn'; photoTreatment: boolean; deviceFrameScreenshots: boolean; fakeForms: boolean; sceneFixedLayer: boolean; simulatedData: boolean; illustrationFeatures: boolean };
