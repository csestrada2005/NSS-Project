import { describe, it, expect } from 'vitest';
import { firstGenerationFailure } from './firstGeneration';

// 6D-1: un archivo del material que no se pudo leer detiene la generación y dice cuál.
describe('firstGenerationFailure — material ilegible', () => {
  it('MATERIAL_FAILED: mensaje propio con el nombre del archivo y «Empezar de nuevo» (sin importar la etapa)', () => {
    for (const stage of ['brief', 'build'] as const) {
      expect(firstGenerationFailure({ error: 'MATERIAL_FAILED', errorReason: 'folleto.pdf' }, stage)).toEqual({
        messageKey: 'chat.error.materialFailed',
        messageParams: { file: 'folleto.pdf' },
        errorType: 'generic',
        retry: 'restart',
      });
    }
  });

  it('lo demás no cambia: sin créditos, brief fallido y construcción fallida siguen igual', () => {
    expect(firstGenerationFailure({ error: 'INSUFFICIENT_CREDITS' }, 'brief').errorType).toBe('insufficient_credits');
    expect(firstGenerationFailure({ error: 'BRIEF_FAILED' }, 'brief')).toEqual({ messageKey: 'chat.error.briefFailed', errorType: 'generic', retry: 'restart' });
    expect(firstGenerationFailure({ error: 'PLAN_UNREADABLE' }, 'build').messageKey).toBe('chat.error.planUnreadable');
  });
});
