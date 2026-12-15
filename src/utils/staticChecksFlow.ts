// Retoque con pruebas (B3): editar → recargar la vista previa → correr las pruebas del modelo → UN arreglo automático si algo falla.
// Pura y probada con un puente falso. Nunca hay más de un arreglo por mensaje del usuario.
import type { CheckResult, PreviewBridge, PreviewCheck } from './previewBridge';
import { keyOf, lintLine, newFindings, type LintFinding } from './layoutLint';

export const REPAIR_HEADER = 'Arreglo automático: lo que acabas de cambiar no pasa estas pruebas';
const REPAIR_MAX = 1900;   // el servidor acepta mensajes de hasta 2000 caracteres
// C3a: archivos que no se ven en la página (sitemap, robots, notas): cambiarlos no mueve el acomodo.
const UNSEEN = /\.(xml|txt|md)$/i;

export interface EditResult {
  summary: string; changed: string[]; /** UX3: fue una respuesta (nada cambió). */ answer?: boolean; aiChanged?: { name: string; action: string }[]; checks?: PreviewCheck[]; test?: string;
  /** E4: renglones «dónde / qué» que declaró el editor en finish. */
  changes?: { where: string; what: string }[];
  dbChanged?: { table: string; action: string }[]; accountsEnabled?: boolean; notes?: string[];
  /** C2: archivos que el retoque borró (también vienen en `changed`). */
  deleted?: string[];
}
export type Outcome = 'plain' | 'passed' | 'repaired' | 'failing';
export interface FlowResult {
  result: EditResult;
  /** Resumen del retoque original (el del arreglo, si lo hubo, queda en result). */
  firstSummary: string;
  outcome: Outcome;
  /** repaired: lo que fallaba antes del arreglo · failing: lo que sigue fallando. */
  problems: { failed: PreviewCheck[]; newErrors: string[]; /** E2a: acomodo que quedó peor que antes (solo hallazgos nuevos). */ layout: LintFinding[] };
  /** Todos los archivos que cambiaron en el mensaje (retoque + arreglo). */
  changed: string[];
  /** E4: las respuestas del servidor de este mensaje, en orden (retoque y, si hubo, arreglo). */
  edits: EditResult[];
}

interface Deps {
  enabled: boolean;
  bridge: PreviewBridge | null;
  /** Una llamada al servidor (con sus efectos: instantánea, archivos locales). `repair` = es el arreglo automático. */
  edit: (message: string, diagnostics: string[], repair: boolean) => Promise<EditResult>;
  canRepair: () => Promise<boolean>;
  /** B4: errores de una prueba que viajan con el primer retoque (botón «Arreglar»). */
  extraDiagnostics?: string[];
  /** E2a: avisa que empieza la revisión de acomodo (el chat muestra «Revisando cómo quedó…»). */
  onLint?: (phase: 'before' | 'after') => void;
  sleep?: (ms: number) => Promise<void>;
}

export function repairMessage(failed: PreviewCheck[], layout: LintFinding[] = []): string {
  return [REPAIR_HEADER, ...failed.map((c) => `- ${c.type} ${c.selector}${c.page ? ` (página ${c.page})` : ''}`), ...layout.map(lintLine)].join('\n').slice(0, REPAIR_MAX);
}

/** «/contacto.html» y «contacto.html» son la misma página; «/» y «/tienda/» son su index.html. */
const asPage = (p: string) => { const x = p.replace(/^\/+/, ''); return x === '' || x.endsWith('/') ? `${x}index.html` : x; };

/**
 * B5: corre las pruebas página por página (las consecutivas de la misma página van juntas). Sin `page`, en la página abierta.
 * Una página que no abre hace fallar sus pruebas. null = el marco no contestó.
 */
async function runChecks(bridge: PreviewBridge, checks: PreviewCheck[]): Promise<CheckResult[] | null> {
  const groups: { page?: string; items: PreviewCheck[] }[] = [];
  for (const c of checks) {
    const last = groups[groups.length - 1];
    if (last && last.page === c.page) last.items.push(c); else groups.push({ page: c.page, items: [c] });
  }
  const all: CheckResult[] = [];
  for (const g of groups) {
    if (g.page && bridge.goTo && asPage(bridge.currentPage?.() ?? '/') !== asPage(g.page) && !(await bridge.goTo(g.page))) {
      all.push(...g.items.map(({ type, selector }) => ({ type, selector, ok: false })));
      continue;
    }
    const res = await bridge.runChecks(g.items.map(({ type, selector }) => ({ type, selector })));
    if (res === null) return null;
    all.push(...res);
  }
  return all;
}

async function verify(bridge: PreviewBridge, checks: PreviewCheck[], baseline: string[], sleep: (ms: number) => Promise<void>) {
  await bridge.reload();
  const results = await runChecks(bridge, checks);
  await sleep(200);   // la sonda junta los errores con un respiro de 50 ms
  const newErrors = bridge.report().filter((e) => !baseline.includes(e));
  // Sin respuesta del marco no se puede probar nada: no se molesta al usuario con un arreglo a ciegas.
  const failed = results ? checks.filter((_, i) => results[i] && !results[i].ok) : [];
  return { ok: failed.length === 0 && (results === null || newErrors.length === 0), failed, newErrors };
}

/** C3a: dos medidas del acomodo. union = lo que sale en alguna; both = solo lo que sale en las dos. null si la sonda no contesta. */
async function measureTwice(live: PreviewBridge, mode: 'union' | 'both'): Promise<LintFinding[] | null> {
  const a = await live.lint?.(); if (!a) return a ?? null;
  const b = (await live.lint?.()) ?? [];
  const inB = new Set(b.map(keyOf));
  if (mode === 'both') return a.filter((f) => inB.has(keyOf(f)));
  const inA = new Set(a.map(keyOf));
  return [...a, ...b.filter((f) => !inA.has(keyOf(f)))];
}

export async function editWithChecks(message: string, deps: Deps): Promise<FlowResult> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const live = deps.enabled && deps.bridge ? deps.bridge : null;
  const baseline = live ? live.report() : [];
  const none = { failed: [], newErrors: [], layout: [] };
  // E2a: el acomodo se mide ANTES de mandar el cambio (null = la sonda no contestó: no se revisa y no se molesta).
  // C3a: dos medidas juntas: lo que se mueve (órbitas, carruseles) cuenta como «ya estaba» aunque una sola medida no lo vea.
  const lintBefore = live?.lint ? await (deps.onLint?.('before'), measureTwice(live, 'union')) : null;
  const first = await deps.edit(message, [...(deps.extraDiagnostics ?? []), ...baseline].slice(0, 10), false);
  const hasChecks = Boolean(first.checks?.length);
  const doLint = Boolean(live?.lint) && lintBefore !== null && first.changed.some((p) => !UNSEEN.test(p) && !first.deleted?.includes(p));   // C2: lo borrado nadie lo nombraba (el servidor lo exige): no cambia cómo se ve
  if (!live || (!hasChecks && !doLint)) return { firstSummary: first.summary, result: first, outcome: 'plain', problems: none, changed: first.changed, edits: [first] };

  // Revisión completa de lo que hay en la vista previa: pruebas del modelo (si las hay) + acomodo nuevo.
  const review = async (checks: PreviewCheck[] | undefined) => {
    const v = checks?.length ? await verify(live, checks, baseline, sleep) : (await live.reload(), { ok: true, failed: [] as PreviewCheck[], newErrors: [] as string[] });
    if (doLint) deps.onLint?.('after');
    // C3a: después, solo lo que sale en las dos medidas (un logo que pasa por ahí en una sola no es un problema nuevo).
    const layout = doLint ? newFindings(lintBefore ?? [], (await measureTwice(live, 'both')) ?? []) : [];
    return { ok: v.ok && layout.length === 0, problems: { failed: v.failed, newErrors: v.newErrors, layout } };
  };
  const a = await review(first.checks);
  if (a.ok) return { firstSummary: first.summary, result: first, outcome: 'passed', problems: none, changed: first.changed, edits: [first] };
  if (!(await deps.canRepair())) return { firstSummary: first.summary, result: first, outcome: 'failing', problems: a.problems, changed: first.changed, edits: [first] };

  const second = await deps.edit(repairMessage(a.problems.failed, a.problems.layout), a.problems.newErrors, true);   // el único arreglo
  const changed = [...new Set([...first.changed, ...second.changed])];
  const b = await review(second.checks?.length ? second.checks : first.checks);
  return b.ok
    ? { firstSummary: first.summary, result: second, outcome: 'repaired', problems: a.problems, changed, edits: [first, second] }
    : { firstSummary: first.summary, result: second, outcome: 'failing', problems: b.problems, changed, edits: [first, second] };
}
