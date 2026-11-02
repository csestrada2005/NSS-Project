/**
 * Primera generación (2026-10-16): decisiones puras de StudioEngine, aparte
 * para poder probarlas sin montar el Studio.
 */

export type FirstGenMode = 'auto' | 'build' | 'brief';

/**
 * ¿Se construye directo (el brief ya está en los archivos) o se corre el brief?
 * 'auto' = el arranque de siempre; 'build' = "Reintentar" (nunca vuelve a
 * llamar al brief ni pide la dirección); 'brief' = "Empezar de nuevo".
 */
export function firstGenerationBuildsDirectly(mode: FirstGenMode, filesCount: number, resumed: boolean): boolean {
  if (mode === 'build') return true;
  if (mode === 'brief') return false;
  return filesCount > 0 && !resumed;
}

/** Clave del mensaje y botón de la tarjeta cuando la primera generación no termina. */
export function firstGenerationFailure(
  err: { error?: string; errorReason?: string },
  stage: 'brief' | 'build',
): { messageKey: string; messageParams?: Record<string, string>; errorType: 'insufficient_credits' | 'generic'; retry?: 'first-generation' | 'restart' } {
  if (err.error === 'INSUFFICIENT_CREDITS') {
    return {
      messageKey: err.errorReason === 'NO_PROJECT_CREDITS' || err.errorReason === 'PROJECT_REQUIRED' ? 'chat.error.noProjectCredits'
        : err.errorReason === 'FREE_PROMPT_SPENT' ? 'chat.error.freeSpent' : 'chat.error.noCredits',
      errorType: 'insufficient_credits',
    };
  }
  // 6D-1: un archivo del material que no se pudo leer detiene la generación (sin su contenido la IA inventaría); dice cuál.
  if (err.error === 'MATERIAL_FAILED') {
    return { messageKey: 'chat.error.materialFailed', messageParams: { file: err.errorReason ?? '' }, errorType: 'generic', retry: 'restart' };
  }
  if (stage === 'brief') return { messageKey: 'chat.error.briefFailed', errorType: 'generic', retry: 'restart' };
  const messageKey =
    err.error === 'ARCHITECT_UNAVAILABLE' ? 'chat.error.planUnavailable'
      : err.error === 'PLAN_UNREADABLE' ? 'chat.error.planUnreadable'
      : err.error && err.error !== 'UNEXPECTED' ? 'chat.error.firstBuildFailed'
      : 'chat.error.generic';
  return { messageKey, errorType: 'generic', retry: 'first-generation' };
}

/**
 * `[BRIEF_FAILED:<motivo>:recovered|stopped]` para forge_intent_log (2026-10-16):
 * recovered = el reintento del brief lo salvó; stopped = la generación se detuvo.
 */
export function briefFailedTelemetry(reason: string, outcome: 'recovered' | 'stopped'): string {
  const clean = String(reason || 'unknown').replace(/[\[\]:\s]+/g, '_').slice(0, 60);
  return `[BRIEF_FAILED:${clean}:${outcome}]`;
}
