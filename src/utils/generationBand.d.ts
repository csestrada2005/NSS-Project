export function generationBand(s: {
  progress: { step: number; total: number } | null;
  isGenerating: boolean;
  awaitingInitialGeneration: boolean;
}): [number, number];
