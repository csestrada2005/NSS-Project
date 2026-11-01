/** Type surface for src/utils/baseBackground.js (6E · E-B). */
export type Tone = 'light' | 'dark';
export function ownerRequestedTone(text: string): 'light' | 'dark' | null;
export function aestheticTone(text: string | undefined): Tone | null;
export function toneFromReading(text: string | undefined): Tone | null;
export function backgroundForFromReading(text: string | undefined): Tone | 'any' | null;
export function majorityTone(tones: (string | null | undefined)[] | undefined): Tone | null;
export function resolveBaseBackground(input: {
  requested?: string;
  material?: string;
  docTones?: (string | null | undefined)[];
  brandBackground?: Tone | null;
}): { base: Tone | null; source: 'pedido' | 'estetica' | 'piezas' | 'marca' | 'direccion'; brandBgDemoted: boolean };
export function cornersAreLight(corners: number[][]): boolean;
