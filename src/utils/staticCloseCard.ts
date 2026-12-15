// E4: arma la tarjeta de cierre de un retoque. Pura: recibe la traducción para poder probarla sin el estudio.
import type { CloseCard } from '@/components/chat/types';
import type { FlowResult } from './staticChecksFlow';

type Tr = (key: string, vars?: Record<string, string | number>) => string;
const NOTES_FILE = 'NOTAS.md';

/** Renglones de lo que cambió: los del editor y, si no vinieron, un renglón por página tocada. */
export function buildCloseCard(flow: FlowResult, tr: Tr, opts: { layoutLines: string[]; canProbe: boolean }): CloseCard {
  // C3a: cada vuelta (retoque y arreglo) da sus renglones; si una no los declaró, salen sus archivos (antes el arreglo se perdía).
  const byFile = (paths: string[], deleted: string[] = []) => paths.filter((p) => p !== NOTES_FILE).map((p) => ({ where: p, what: tr(deleted.includes(p) ? 'chat.close.fileDeleted' : 'chat.close.pageChanged') }));
  const perEdit = flow.edits.flatMap((e) => (e.changes?.length ? e.changes : byFile(e.changed ?? [], e.deleted)));
  const changes = perEdit.length > 0 ? perEdit : byFile(flow.changed);
  const extras = [
    ...flow.edits.flatMap((e) => (e.aiChanged ?? []).map((a) => tr(`chat.close.ai.${a.action}`, { name: a.name }))),
    ...flow.edits.flatMap((e) => (e.dbChanged ?? []).map((d) => tr(`chat.close.db.${d.action}`, { table: d.table }))),
    ...(flow.edits.some((e) => e.accountsEnabled) ? [tr('chat.close.accounts')] : []),
  ];
  const hasChecks = flow.edits.some((e) => (e.checks?.length ?? 0) > 0);
  return {
    changes, extras: [...new Set(extras)], layout: flow.outcome === 'failing' ? opts.layoutLines : [],
    ...(flow.changed.length > 0 ? { canUndo: true } : {}),
    ...(opts.canProbe && hasChecks ? { testGoal: tr('chat.close.probeGoal') } : {}),
  };
}

/** El retoque falló: una frase con lo que pasó y, salvo que el propio mensaje diga que algo SÍ quedó, que no se guardó nada. */
export function failedCloseCard(message: string, tr: Tr): CloseCard {
  const partial = /\sSÍ\s/.test(message);   // (\b no entiende la «Í»)
  return { changes: [], extras: [], layout: [], failed: partial ? message : `${message.replace(/\s+$/, '')} ${tr('chat.close.nothingSaved')}`.trim() };
}
