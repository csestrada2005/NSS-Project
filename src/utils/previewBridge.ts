// Puente entre el estudio y la sonda de la vista previa (B3). Todo lo que llega del marco es TEXTO NO CONFIABLE: aquí solo se acepta
// si viene de la ventana de ESE marco y con la forma esperada; se recorta y nunca se interpreta como HTML ni como instrucciones.
export interface PreviewCheck { type: string; selector: string; /** B5: .html del sitio que se abre en la vista previa antes de correr la prueba. */ page?: string }
export interface CheckResult { type: string; selector: string; ok: boolean }

/** Lo que el estudio le pide al marco. Lo llena StaticSitePreview; lo usa el flujo de pruebas. */
export interface PreviewBridge {
  /** Errores de la carga actual (último reporte). */
  report(): string[];
  /** Vuelve a montar el marco y espera a que cargue (máx. 10 s). */
  reload(): Promise<void>;
  /** Corre las pruebas en el marco; null = el marco no contestó. */
  runChecks(checks: PreviewCheck[]): Promise<CheckResult[] | null>;
  /** B5: ruta de la página abierta en el marco («/contacto.html»; «/» = inicio). */
  currentPage?(): string;
  /** B5: abre otra página del sitio en el marco y espera a que cargue (false = no cargó a tiempo). */
  goTo?(page: string): Promise<boolean>;
}

/** B4: lo que la sonda describe de la página (texto NO confiable: solo se reenvía al servidor como datos). */
export type PageSnapshot = Record<string, unknown>;
export interface TestAction { kind: string; ref?: number; text?: string; value?: string; key?: string; ms?: number; say?: string }
/** B4: el puente completo, con el modo prueba (el estudio usa el sitio paso a paso). */
export interface TestBridge extends PreviewBridge {
  testStart(): void;
  testEnd(): void;
  /** Descripción de la pantalla; null si el marco no contestó. */
  snapshot(): Promise<PageSnapshot | null>;
  act(action: TestAction): Promise<{ ok: boolean; note: string; layout?: Record<string, unknown> } | null>;
  /** Espera el aviso «probe-ready» de una página nueva (true) o se rinde a los ms dados (false). */
  waitReady(ms: number): Promise<boolean>;
  /** ¿Llegó un probe-ready desde la última vez que se preguntó? (la prueba navegó a otra página). */
  consumeReady(): boolean;
}

/** B5: la dirección del sitio con la ruta de una página («/contacto.html»). Solo mismo origen; si algo raro, la dirección tal cual. */
export function pageUrl(base: string, path: string): string {
  try {
    const b = new URL(base);
    const t = new URL(path, b);
    return t.origin === b.origin ? t.href : base;
  } catch { return base; }
}

const MAX_ERRORS = 10;
const MAX_TEXT = 300;
const MAX_RESULTS = 5;

export type PreviewMessage =
  | { kind: 'report'; errors: string[] }
  | { kind: 'results'; id: string; results: CheckResult[] }
  | { kind: 'ready'; path?: string }
  | { kind: 'snapshot'; id: string; snapshot: PageSnapshot }
  | { kind: 'act'; id: string; ok: boolean; note: string; layout?: Record<string, unknown> };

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
  if (d.wyrd === 'probe-ready') {
    // La ruta es texto del marco: solo se acepta si parece una ruta del sitio.
    const path = typeof d.path === 'string' && d.path.startsWith('/') && !d.path.startsWith('//') && d.path.length <= 300 ? d.path : undefined;
    return { kind: 'ready', ...(path ? { path } : {}) };
  }
  if (d.wyrd === 'snapshot-result') {
    if (typeof d.id !== 'string' || !d.snapshot || typeof d.snapshot !== 'object' || Array.isArray(d.snapshot)) return null;
    if (JSON.stringify(d.snapshot).length > 20 * 1024) return null;
    return { kind: 'snapshot', id: d.id.slice(0, 64), snapshot: d.snapshot as PageSnapshot };
  }
  if (d.wyrd === 'act-result') {
    if (typeof d.id !== 'string' || typeof d.ok !== 'boolean') return null;
    const layout = d.layout && typeof d.layout === 'object' && !Array.isArray(d.layout) && JSON.stringify(d.layout).length <= 8 * 1024 ? (d.layout as Record<string, unknown>) : undefined;
    return { kind: 'act', id: d.id.slice(0, 64), ok: d.ok, note: typeof d.note === 'string' ? d.note.slice(0, 200) : '', ...(layout ? { layout } : {}) };
  }
  return null;
}
