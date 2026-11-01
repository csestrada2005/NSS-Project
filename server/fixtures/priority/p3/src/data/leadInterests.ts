export const LEAD_INTERESTS = [
  'Salud',
  'Ahorro y retiro',
  'Auto',
  'Vida',
  'Hogar',
  'Más de una área',
] as const;

export type LeadInterest = (typeof LEAD_INTERESTS)[number];