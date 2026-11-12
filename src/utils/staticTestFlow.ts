// «Prueba el flujo» (B4): el ciclo lo lleva el estudio. Pide a la sonda una descripción de la pantalla, el servidor contesta UN paso, la sonda
// lo ejecuta, y así hasta que el modelo termina (o llega un tope). Pura y probada con un puente falso.
import type { PageSnapshot, TestAction, TestBridge } from './previewBridge';

export const TEST_PROBE_PREFIX = 'Probar: ';
export const TEST_MAX_STEPS = 15;
const READY_MS = 10_000;

export interface TestReport { passed: string[]; failed: string[]; notes: string[]; /** Lo que el objetivo pedía probar y el sitio todavía no tiene. */ missing: string[]; /** Lo que no se pudo comprobar con evidencia (colores, gusto…) o que el servidor no aceptó como comprobado. */ unverified: string[]; /** false = el modelo se quedó sin pasos o tiempo antes de poder concluir (solo entonces el reporte es «parcial»). */ complete?: boolean }
export interface DoneStep { action: Omit<TestAction, 'say'>; ok: boolean; note: string; /** Solo en una medición (measure): lo que midió la sonda. */ layout?: Record<string, unknown> }
export interface StepBody { goal: string; viewport: 'desktop' | 'tablet' | 'mobile'; steps: DoneStep[]; snapshot: PageSnapshot; elapsedMs: number; testId: string; stop: boolean }
export type StepResponse = { action: TestAction } | { done: true; report: TestReport };
export interface TestRun {
  result: 'passed' | 'failed' | 'missing' | 'stopped' | 'limit' | 'error';
  report: TestReport;
  steps: number;
  /** Errores de la página vistos en la última descripción (para «Arreglar»). */
  pageErrors: string[];
  error?: string;
}

interface Deps {
  bridge: TestBridge;
  goal: string;
  viewport: StepBody['viewport'];
  step: (body: StepBody) => Promise<StepResponse>;
  isStopped: () => boolean;
  onStep: (n: number, say: string) => void;
  now?: () => number;
  testId?: string;
}

const NOT_LOADED = 'La página no cargó.';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 10) : []);

export async function runTest(d: Deps): Promise<TestRun> {
  const now = d.now ?? Date.now;
  const t0 = now();
  const testId = d.testId ?? Math.random().toString(36).slice(2, 12);
  const b = d.bridge;
  const steps: DoneStep[] = [];
  let pageErrors: string[] = [];
  const fail = (text: string): TestRun => ({ result: 'failed', report: { passed: [], failed: [text], notes: [], missing: [], unverified: [] }, steps: steps.length, pageErrors });
  b.testStart();
  try {
    for (;;) {
      let snap = await b.snapshot();
      if (!snap) {   // la página puede estar cargando: se espera su aviso (máx. 10 s) y se vuelve a entrar en modo prueba
        if (!(await b.waitReady(READY_MS))) return fail(NOT_LOADED);
        b.testStart();
        snap = await b.snapshot();
        if (!snap) return fail(NOT_LOADED);
      }
      pageErrors = strings(snap.errors);
      const stop = d.isStopped();
      const elapsedMs = now() - t0;
      const resp = await d.step({ goal: d.goal, viewport: d.viewport, steps, snapshot: snap, elapsedMs, testId, stop });
      if ('done' in resp) {
        const report: TestReport = { passed: strings(resp.report?.passed), failed: strings(resp.report?.failed), notes: strings(resp.report?.notes), missing: strings(resp.report?.missing), unverified: strings(resp.report?.unverified), complete: resp.report?.complete !== false };
        const result = stop ? 'stopped' : (steps.length >= TEST_MAX_STEPS || elapsedMs >= 90_000) && report.complete === false ? 'limit' : report.failed.length ? 'failed' : report.missing.length ? 'missing' : 'passed';
        return { result, report, steps: steps.length, pageErrors };
      }
      d.onStep(steps.length + 1, resp.action.say ?? '');
      const r = await b.act(resp.action);
      const { say: _say, ...action } = resp.action;
      let navigated = b.consumeReady();
      if (!r) {   // sin respuesta: lo normal es que la acción cambió de página; se espera la nueva
        navigated = navigated || (await b.waitReady(READY_MS));
        if (!navigated) return fail(NOT_LOADED);
        steps.push({ action, ok: true, note: 'the page changed' });
      } else {
        steps.push({ action, ok: r.ok, note: r.note, ...(r.layout ? { layout: r.layout } : {}) });
      }
      if (navigated) b.testStart();   // la página nueva arranca fuera del modo prueba
    }
  } catch (e) {
    return { result: 'error', report: { passed: [], failed: [], notes: [], missing: [], unverified: [] }, steps: steps.length, pageErrors, error: e instanceof Error ? e.message : String(e) };
  } finally {
    b.testEnd();
  }
}

/** Reporte → texto del chat con ✓ y ✗. Sin Markdown raro: cada línea es una frase. */
export function reportText(goal: string, run: TestRun, labels: { title: string; notes: string; stopped: string; limit: string; missing: string; unverified: string }): string {
  const head = `${labels.title} ${goal}`;
  const lines = [
    ...run.report.passed.map((x) => `✓ ${x}`),
    ...run.report.failed.map((x) => `✗ ${x}`),
    ...run.report.missing.map((x) => `○ ${x}`),
    ...run.report.unverified.map((x) => `${labels.unverified} ${x}`),
    ...(run.report.notes.length ? [`${labels.notes} ${run.report.notes.join(' ')}`] : []),
    ...(run.report.failed.length === 0 && run.report.missing.length > 0 ? [labels.missing] : []),
    ...(run.result === 'stopped' ? [labels.stopped] : run.result === 'limit' && run.report.complete === false ? [labels.limit] : []),
  ];
  return [head, ...lines].join('\n');
}
