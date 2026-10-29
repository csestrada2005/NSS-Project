// 6D-L1: cruce de las 20 direcciones de Taste Skill con las 8 de Wyrd. Lo cubierto ya lo hace una dirección nuestra;
// lo no cubierto entra al brief solo como TONO (una idea en prosa, sin medidas), nunca como dirección nueva.
import TASTE_DIRECTIONS from '../data/taste/directions.js';

/** Taste → dirección de Wyrd que ya la cubre (por concepto, no por sector). */
export const TASTE_COVERED_BY = {
  'name-as-monument': 'bold-geometric', 'type-only-statement': 'bold-geometric',
  'sentence-as-layout': 'editorial-serif', 'editorial-report': 'editorial-serif',
  'place-carries-it': 'dark-cinematic', 'dark-room': 'dark-cinematic',
  'product-performs': 'minimal-swiss', 'quiet-instrument': 'minimal-swiss',
  'loud-flat-poster': 'street-maximalist', 'hero-object': 'street-maximalist',
  'split-stage': 'warm-institutional',
};

export const TASTE_TONES = TASTE_DIRECTIONS.filter((d) => !TASTE_COVERED_BY[d.id]).map((d) => ({ id: d.id, name: d.name, idea: d.idea }));

/** Línea para el prompt del brief. */
export const tasteToneLine = () =>
  '\nEXTRA IDEAS (tone only: borrow ONE in prose if it fits the concept; they are NOT directions and change no rule above):\n' +
  TASTE_TONES.map((t) => `- ${t.name}: ${t.idea}`).join('\n');
