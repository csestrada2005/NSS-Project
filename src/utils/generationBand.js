// ---------------------------------------------------------------------------
// Tramo de la barra "Generando tu proyecto…" (StudioEngine), 2026-10-12 Z1a.
// Cada paso real ocupa su parte de 5–95 %; antes del primer paso, 0–5 %; tras
// el último (esperando el primer compile), 95–99 %. Antes, mientras Wyrd
// preparaba diseño y fotos (generación inicial pendiente, aún sin arrancar)
// caía en 95–99 % y marcaba 99 % al empezar — Samuel canceló creyéndolo trabado.
// ---------------------------------------------------------------------------

/**
 * @param {{ progress: { step: number, total: number } | null, isGenerating: boolean, awaitingInitialGeneration: boolean }} s
 * @returns {[number, number]}
 */
export function generationBand({ progress, isGenerating, awaitingInitialGeneration }) {
  if (progress && progress.total > 0) {
    return [
      0.05 + (0.9 * (progress.step - 1)) / progress.total,
      0.05 + (0.9 * progress.step) / progress.total,
    ];
  }
  if (isGenerating || awaitingInitialGeneration) return [0, 0.05];
  return [0.95, 0.99];
}
