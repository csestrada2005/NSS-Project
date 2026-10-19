/**
 * Revisión visual (bloque O-A, 2026-10-15): abre copias INVISIBLES de la vista
 * previa en el navegador de quien genera (laptop y celular, una tras otra),
 * espera el resultado que manda el script de medición desde dentro y las
 * cierra. Si la pestaña no está visible (o deja de estarlo), la medición se
 * salta sin error: los navegadores frenan los timers de una pestaña oculta.
 */
import { injectMeasure, MEASURE_VIEWPORTS, sameCode, codeHash } from '../utils/visualMeasure.js';
import { platformService } from './PlatformService';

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
/** D2: tope por página extra y de todas juntas (un sitio con muchas rutas no alarga la revisión sin límite). */
const PER_ROUTE_TIMEOUT_MS = 15000;
const ROUTES_BUDGET_MS = 30000;

function measureOne(html: string, vp: 'laptop' | 'mobile', signal?: AbortSignal, route: string | null = null): Promise<{ skipped?: string; hidden?: boolean; findings: VisualFinding[]; ms: number; steps?: number; error?: string; uncaught?: string[] }> {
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
    const finish = (r: { skipped?: string; hidden?: boolean; findings?: VisualFinding[]; steps?: number; error?: string; uncaught?: string[] }) => {
      if (done) return;
      done = true;
      window.removeEventListener('message', onMessage);
      document.removeEventListener('visibilitychange', onVisibility);
      signal?.removeEventListener('abort', onAbort);
      clearTimeout(timer);
      frame.remove();
      resolve({ findings: r.findings ?? [], ms: Math.round(performance.now() - started), skipped: r.skipped, hidden: r.hidden, steps: r.steps, error: r.error, uncaught: r.uncaught });
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const data = e.data as { type?: string; id?: string; payload?: { findings?: VisualFinding[]; stats?: { steps?: number }; error?: string; uncaught?: string[] } };
      if (data?.type !== 'wyrd-measure-result' || data.id !== id) return;
      finish({ findings: data.payload?.findings, steps: data.payload?.stats?.steps, error: data.payload?.error, uncaught: data.payload?.uncaught });
    };
    const onVisibility = () => { if (document.visibilityState !== 'visible') finish({ skipped: 'la pestaña pasó a segundo plano', hidden: true }); };
    const onAbort = () => finish({ skipped: 'cancelada' });
    const limit = route ? PER_ROUTE_TIMEOUT_MS : PER_VIEWPORT_TIMEOUT_MS;
    const timer = setTimeout(() => finish({ skipped: `sin respuesta en ${limit / 1000} s (${route ?? vp})` }), limit);
    window.addEventListener('message', onMessage);
    document.addEventListener('visibilitychange', onVisibility);
    signal?.addEventListener('abort', onAbort);
    frame.srcdoc = injectMeasure(html, vp, id, route);
    document.body.appendChild(frame);
  });
}

/**
 * Revisión pendiente (D1-A, 2026-10-15): la pestaña estaba oculta al terminar.
 * Se guarda como siempre y la revisión corre al volver, cobrada a la misma
 * generación (mismo intent), sólo si nadie tocó el código desde entonces.
 * 2026-10-18 (Samuel): se guarda TAMBIÉN con el proyecto
 * (forge_projects.pending_visual_review): sobrevive a cerrar la pestaña o a
 * abrir el proyecto en otra computadora. Y hay un segundo tipo, 'repair': la
 * reparación ya pagada que no se pudo comprobar (se mide al volver, sin IA).
 */
export interface PendingVisualReview {
  /** Identifica ESTA pendiente (la toma atómica en el servidor la compara). */
  id: string;
  kind: 'review' | 'repair';
  projectId: string;
  intent: { id: string; projectId?: string; intentType?: string } | null;
  /** Huella del código (src/) al terminar: si cambia, la pendiente se descarta. */
  codeHash: string;
  changedPaths: string[];
  designContext: string;
  blueprint: string;
  lane: 'plan' | 'edit';
  /** 'repair': los archivos reparados (sólo los que cambiaron). */
  candidate?: Record<string, string>;
  /** Veces que se interrumpió (pestaña oculta). Tope: MAX_PENDING_ATTEMPTS. */
  attempts?: number;
  /** Cuándo nació (ISO). Tope: MAX_PENDING_AGE_MS. */
  createdAt?: string;
}

/** Tope de una pendiente (Samuel, 2026-10-18): no puede quedar viva para siempre. */
export const MAX_PENDING_ATTEMPTS = 3;
export const MAX_PENDING_AGE_MS = 7 * 24 * 60 * 60 * 1000;

let pending: PendingVisualReview | null = null;
/** La pendiente en memoria también está guardada en el servidor (hay que tomarla allí). */
let persisted = false;

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export { sameCode, codeHash };

export const VisualReview = {
  newPendingId: newId,
  setPending(p: PendingVisualReview): void {
    pending = p;
    persisted = false;
    const { projectId, ...body } = p;
    void platformService.savePendingVisualReview(projectId, body).then((ok) => {
      if (pending?.id === p.id) persisted = ok;
    });
  },
  /**
   * Al abrir el proyecto: trae la pendiente guardada (otra pestaña u otra
   * computadora). La de memoria, si es del mismo proyecto, manda.
   */
  async loadPending(projectId: string): Promise<void> {
    if (pending?.projectId === projectId) return;
    const r = await platformService.readPendingVisualReview(projectId);
    const p = r.pending as Omit<PendingVisualReview, 'projectId'> | null;
    if (!r.available || !p || typeof p.id !== 'string' || typeof p.codeHash !== 'string') return;
    if (pending?.projectId === projectId) return;
    pending = { ...p, projectId, changedPaths: p.changedPaths ?? [], designContext: p.designContext ?? '', blueprint: p.blueprint ?? '', lane: p.lane ?? 'plan' };
    persisted = true;
    console.log(`[Visual] ${p.kind === 'repair' ? 'reparación' : 'revisión'} en espera guardada con el proyecto: correrá con la pestaña visible`);
  },
  /**
   * La pendiente de ESTE proyecto (y la quita); null si no hay, es de otro, o
   * la tomó otra pestaña. Guardada en el servidor: la toma es atómica.
   */
  async takePending(projectId: string): Promise<PendingVisualReview | null> {
    if (!pending || pending.projectId !== projectId) return null;
    const p = pending;
    const wasPersisted = persisted;
    pending = null;
    persisted = false;
    const r = await platformService.takePendingVisualReview(projectId, p.id);
    if (r.available && !r.taken && wasPersisted) {
      void platformService.reportPendingVisualOutcome(projectId, p.kind, 'taken-elsewhere');
      return null;
    }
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

  async measure(html: string, signal?: AbortSignal, pages: { routes: string[]; skipped: { path: string; reason: string }[] } = { routes: [], skipped: [] }): Promise<VisualMeasurement> {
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
      if (vp === 'laptop' && r.uncaught?.length) console.warn(`[Visual] error sin caída en /: ${r.uncaught.join(' · ')}`);
    }
    // D2 (2026-10-19, Samuel): las demás páginas, sólo "¿se cayó?" (laptop), con tope de tiempo.
    if (!out.skipped && (pages.routes.length > 0 || pages.skipped.length > 0)) {
      const measured: string[] = [];
      const skipped = pages.skipped.map((s) => `${s.path} (${s.reason})`);
      const routesStart = performance.now();
      for (const route of pages.routes) {
        if (performance.now() - routesStart > ROUTES_BUDGET_MS) { skipped.push(`${route} (tope de tiempo)`); continue; }
        if (document.visibilityState !== 'visible') { skipped.push(`${route} (pestaña oculta)`); continue; }
        const r = await measureOne(html, 'laptop', signal, route);
        if (r.skipped) { skipped.push(`${route} (${r.skipped})`); continue; }
        measured.push(route);
        out.findings.push(...r.findings.filter((f) => f.kind === 'page-crash').map((f) => ({ ...f, detail: { ...f.detail, route } })));
        if (r.uncaught?.length) console.warn(`[Visual] error sin caída en ${route}: ${r.uncaught.join(' · ')}`);
      }
      console.log(`[Visual] páginas: medidas ${['/', ...measured].join(', ')}${skipped.length ? ` · saltadas: ${skipped.join(', ')}` : ''}`);
    }
    out.ms = Math.round(performance.now() - started);
    return out;
  },
};
