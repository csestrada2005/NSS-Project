// Puente entre el estudio y la sonda de la vista previa (B3). Todo lo que llega del marco es TEXTO NO CONFIABLE: aquí solo se acepta
// si viene de la ventana de ESE marco y con la forma esperada; se recorta y nunca se interpreta como HTML ni como instrucciones.
export interface PreviewCheck { type: string; selector: string }
export interface CheckResult { type: string; selector: string; ok: boolean }

/** Lo que el estudio le pide al marco. Lo llena StaticSitePreview; lo usa el flujo de pruebas. */
export interface PreviewBridge {
  /** Errores de la carga actual (último reporte). */
  report(): string[];
  /** Vuelve a montar el marco y espera a que cargue (máx. 10 s). */
  reload(): Promise<void>;
  /** Corre las pruebas en el marco; null = el marco no contestó. */
  runChecks(checks: PreviewCheck[]): Promise<CheckResult[] | null>;
}

const MAX_ERRORS = 10;
const MAX_TEXT = 300;
const MAX_RESULTS = 5;

export type PreviewMessage =
  | { kind: 'report'; errors: string[] }
  | { kind: 'results'; id: string; results: CheckResult[] };

export function acceptPreviewMessage(event: { source: unknown; data: unknown }, frameWindow: unknown): PreviewMessage | null {
  if (!frameWindow || event.source !== frameWindow) return null;
  const d = event.data as Record<string, unknown> | null;
  if (!d || typeof d !== 'object') return null;
  if (d.wyrd === 'preview-report') {
    if (!Array.isArray(d.errors)) return null;
    return { kind: 'report', errors: d.errors.filter((e): e is string => typeof e === 'string').slice(0, MAX_ERRORS).map((e) => e.slice(0, MAX_TEXT)) };
  }
  if (d.wyrd === 'check-results') {
    if (typeof d.id !== 'string' || !Array.isArray(d.results)) return null;
    const results: CheckResult[] = [];
    for (const r of d.results.slice(0, MAX_RESULTS)) {
      const x = r as Record<string, unknown> | null;
      if (!x || typeof x.type !== 'string' || typeof x.selector !== 'string' || typeof x.ok !== 'boolean') return null;
      results.push({ type: x.type.slice(0, 40), selector: x.selector.slice(0, 200), ok: x.ok });
    }
    return { kind: 'results', id: d.id.slice(0, 64), results };
  }
  return null;
}
