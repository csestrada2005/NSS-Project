// Retoque con pruebas (B3): editar → recargar la vista previa → correr las pruebas del modelo → UN arreglo automático si algo falla.
// Pura y probada con un puente falso. Nunca hay más de un arreglo por mensaje del usuario.
import type { PreviewBridge, PreviewCheck } from './previewBridge';

export const REPAIR_HEADER = 'Arreglo automático: lo que acabas de cambiar no pasa estas pruebas';
const REPAIR_MAX = 1900;   // el servidor acepta mensajes de hasta 2000 caracteres

export interface EditResult { summary: string; changed: string[]; aiChanged?: unknown[]; checks?: PreviewCheck[]; test?: string }
export type Outcome = 'plain' | 'passed' | 'repaired' | 'failing';
export interface FlowResult {
  result: EditResult;
  /** Resumen del retoque original (el del arreglo, si lo hubo, queda en result). */
  firstSummary: string;
  outcome: Outcome;
  /** repaired: lo que fallaba antes del arreglo · failing: lo que sigue fallando. */
  problems: { failed: PreviewCheck[]; newErrors: string[] };
  /** Todos los archivos que cambiaron en el mensaje (retoque + arreglo). */
  changed: string[];
}

interface Deps {
  enabled: boolean;
  bridge: PreviewBridge | null;
  /** Una llamada al servidor (con sus efectos: instantánea, archivos locales). `repair` = es el arreglo automático. */
  edit: (message: string, diagnostics: string[], repair: boolean) => Promise<EditResult>;
  canRepair: () => Promise<boolean>;
  /** B4: errores de una prueba que viajan con el primer retoque (botón «Arreglar»). */
  extraDiagnostics?: string[];
  sleep?: (ms: number) => Promise<void>;
}

export function repairMessage(failed: PreviewCheck[]): string {
  return [REPAIR_HEADER, ...failed.map((c) => `- ${c.type} ${c.selector}`)].join('\n').slice(0, REPAIR_MAX);
}

async function verify(bridge: PreviewBridge, checks: PreviewCheck[], baseline: string[], sleep: (ms: number) => Promise<void>) {
  await bridge.reload();
  const results = await bridge.runChecks(checks);
  await sleep(200);   // la sonda junta los errores con un respiro de 50 ms
  const newErrors = bridge.report().filter((e) => !baseline.includes(e));
  // Sin respuesta del marco no se puede probar nada: no se molesta al usuario con un arreglo a ciegas.
  const failed = results ? results.filter((r) => !r.ok).map(({ type, selector }) => ({ type, selector })) : [];
  return { ok: failed.length === 0 && (results === null || newErrors.length === 0), failed, newErrors };
}

export async function editWithChecks(message: string, deps: Deps): Promise<FlowResult> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const live = deps.enabled && deps.bridge ? deps.bridge : null;
  const baseline = live ? live.report() : [];
  const none = { failed: [], newErrors: [] };
  const first = await deps.edit(message, [...(deps.extraDiagnostics ?? []), ...baseline].slice(0, 10), false);
  if (!live || !first.checks?.length) return { firstSummary: first.summary, result: first, outcome: 'plain', problems: none, changed: first.changed };

  const a = await verify(live, first.checks, baseline, sleep);
  if (a.ok) return { firstSummary: first.summary, result: first, outcome: 'passed', problems: none, changed: first.changed };
  if (!(await deps.canRepair())) return { firstSummary: first.summary, result: first, outcome: 'failing', problems: a, changed: first.changed };

  const second = await deps.edit(repairMessage(a.failed), a.newErrors, true);   // el único arreglo
  const changed = [...new Set([...first.changed, ...second.changed])];
  const b = await verify(live, second.checks?.length ? second.checks : first.checks, baseline, sleep);
  return b.ok
    ? { firstSummary: first.summary, result: second, outcome: 'repaired', problems: a, changed }
    : { firstSummary: first.summary, result: second, outcome: 'failing', problems: b, changed };
}
