/**
 * Revisión visual (bloque O-A, 2026-10-15): abre copias INVISIBLES de la vista
 * previa en el navegador de quien genera (laptop y celular, una tras otra),
 * espera el resultado que manda el script de medición desde dentro y las
 * cierra. Si la pestaña no está visible (o deja de estarlo), la medición se
 * salta sin error: los navegadores frenan los timers de una pestaña oculta.
 */
import { injectMeasure, MEASURE_VIEWPORTS, sameCode } from '../utils/visualMeasure.js';

export interface VisualFinding {
  kind: string;
  kit?: string | null;
  vp: 'laptop' | 'mobile';
  owner: string | null;
  oid: string | null;
  other?: string | null;
  text?: string;
  detail?: Record<string, unknown>;
  count?: number;
}

export interface VisualMeasurement {
  skipped?: string;
  /** Se saltó porque la pestaña no está (o dejó de estar) visible: se difiere. */
  hidden?: boolean;
  findings: VisualFinding[];
  ms: number;
  perViewport: { vp: string; ms: number; steps?: number; error?: string }[];
}

const PER_VIEWPORT_TIMEOUT_MS = 25000;

function measureOne(html: string, vp: 'laptop' | 'mobile', signal?: AbortSignal): Promise<{ skipped?: string; hidden?: boolean; findings: VisualFinding[]; ms: number; steps?: number; error?: string }> {
  return new Promise((resolve) => {
    const size = MEASURE_VIEWPORTS[vp];
    const id = `wyrd-${vp}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const frame = document.createElement('iframe');
    // Mismo aislamiento que la vista previa: scripts sí, mismo origen no.
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('tabindex', '-1');
    Object.assign(frame.style, {
      position: 'fixed', left: '0', top: '0', width: `${size.width}px`, height: `${size.height}px`,
      border: '0', opacity: '0', pointerEvents: 'none', zIndex: '-1',
    });
    const started = performance.now();
    let done = false;
    const finish = (r: { skipped?: string; hidden?: boolean; findings?: VisualFinding[]; steps?: number; error?: string }) => {
      if (done) return;
      done = true;
      window.removeEventListener('message', onMessage);
      document.removeEventListener('visibilitychange', onVisibility);
      signal?.removeEventListener('abort', onAbort);
      clearTimeout(timer);
      frame.remove();
      resolve({ findings: r.findings ?? [], ms: Math.round(performance.now() - started), skipped: r.skipped, hidden: r.hidden, steps: r.steps, error: r.error });
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const data = e.data as { type?: string; id?: string; payload?: { findings?: VisualFinding[]; stats?: { steps?: number }; error?: string } };
      if (data?.type !== 'wyrd-measure-result' || data.id !== id) return;
      finish({ findings: data.payload?.findings, steps: data.payload?.stats?.steps, error: data.payload?.error });
    };
    const onVisibility = () => { if (document.visibilityState !== 'visible') finish({ skipped: 'la pestaña pasó a segundo plano', hidden: true }); };
    const onAbort = () => finish({ skipped: 'cancelada' });
    const timer = setTimeout(() => finish({ skipped: `sin respuesta en ${PER_VIEWPORT_TIMEOUT_MS / 1000} s (${vp})` }), PER_VIEWPORT_TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    document.addEventListener('visibilitychange', onVisibility);
    signal?.addEventListener('abort', onAbort);
    frame.srcdoc = injectMeasure(html, vp, id);
    document.body.appendChild(frame);
  });
}

/**
 * Revisión pendiente (D1-A, 2026-10-15): la pestaña estaba oculta al terminar.
 * Se guarda como siempre y la revisión corre al volver, cobrada a la misma
 * generación (mismo intent), sólo si nadie tocó el código desde entonces.
 */
export interface PendingVisualReview {
  projectId: string;
  intent: { id: string; projectId?: string; intentType?: string } | null;
  /** El código (src/) tal como quedó al terminar: si cambia, la revisión se descarta. */
  snapshot: Map<string, string>;
  changedPaths: string[];
  designContext: string;
  blueprint: string;
  lane: 'plan' | 'edit';
}

let pending: PendingVisualReview | null = null;

export { sameCode };

export const VisualReview = {
  setPending(p: PendingVisualReview): void {
    pending = p;
  },
  /** La pendiente de ESTE proyecto (y la quita); null si no hay o es de otro. */
  takePending(projectId: string): PendingVisualReview | null {
    if (!pending || pending.projectId !== projectId) return null;
    const p = pending;
    pending = null;
    return p;
  },
  hasPending(projectId: string): boolean {
    return !!pending && pending.projectId === projectId;
  },

  /** Hay DOM donde abrir las copias (no en pruebas de Node). */
  available(): boolean {
    // jsdom (pruebas) no pinta nada: medir ahí sólo esperaría al tiempo límite.
    return typeof document !== 'undefined' && typeof window !== 'undefined' && !!document.body &&
      !/jsdom/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : '');
  },

  async measure(html: string, signal?: AbortSignal): Promise<VisualMeasurement> {
    const started = performance.now();
    const out: VisualMeasurement = { findings: [], ms: 0, perViewport: [] };
    for (const vp of ['laptop', 'mobile'] as const) {
      if (document.visibilityState !== 'visible') {
        out.skipped = 'la pestaña no está visible';
        out.hidden = true;
        break;
      }
      const r = await measureOne(html, vp, signal);
      out.perViewport.push({ vp, ms: r.ms, steps: r.steps, error: r.error });
      if (r.skipped) { out.skipped = r.skipped; out.hidden = r.hidden; break; }
      out.findings.push(...r.findings);
    }
    out.ms = Math.round(performance.now() - started);
    return out;
  },
};
