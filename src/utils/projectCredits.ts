import { DISPLAY_DIVISOR } from '@/lib/creditDisplay';

// Créditos por proyecto (pestaña «Créditos»). Puro: lo que el admin escribe (créditos como los ve la gente, ej. 12.5) <-> unidades
// internas enteras que guarda la base (1 crédito = DISPLAY_DIVISOR unidades).

/** "12.5" -> 1250. Vacío, no numérico, <= 0, más de 2 decimales o absurdamente grande -> null. */
export function parseCreditsInput(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const units = Math.round(Number(clean) * DISPLAY_DIVISOR);
  return units > 0 && units <= 10_000_000 ? units : null;
}

/** 1250 -> "12.5" (misma escala que el contador del chat). */
export const showCredits = (units: number): string => (units / DISPLAY_DIVISOR).toFixed(1);
