import { platformService, type StaticReplaceJob } from './PlatformService';
import { uploadZipFiles, type StaticZipPlan } from './StaticImportService';

// Reemplazar el diseño de un sitio importado (C2). El zip ya se abrió en el navegador (readStaticZip); aquí se sube a la zona de espera
// del servidor (el sitio vivo no cambia), se pide el informe y, solo si el dueño acepta, se aplica.

export interface ReplaceLost { key: string; label: string; kind: string; name?: string; filesNow: number }
export interface ReplaceReport {
  pages: { removed: string[]; added: string[]; kept: string[] };
  kept: { db: boolean; tables: string[]; ai: string[]; google: boolean; domain: string | null; preview: boolean; clientCopy: boolean };
  lost: ReplaceLost[];
  markers: { envio: number; cuentas: number; pedido?: number };
  files: number;
}

/** Sube el zip a la zona de espera (4 a la vez, con reintentos, igual que al importar) y devuelve el informe. Si algo falla limpia la zona y lanza con el motivo. */
export async function uploadReplacement(projectId: string, plan: StaticZipPlan, onProgress: (done: number, total: number) => void): Promise<ReplaceReport> {
  try {
    await platformService.staticReplaceStep(projectId, 'start');
    await uploadZipFiles(plan, (payload) => platformService.staticReplaceStep(projectId, 'files', payload), onProgress);
    return await platformService.staticReplaceStep<ReplaceReport>(projectId, 'analyze');
  } catch (e) {
    await abortReplacement(projectId);
    throw e;
  }
}

/**
 * Aplicar y restaurar corren en segundo plano en el servidor: aquí se pregunta cada `pollMs` hasta que termina. Un corte de red no corta el
 * trabajo, así que se sigue preguntando (~5 min sin respuesta antes de rendirse: code 'LOST'). Si el servidor contesta pero ya no conoce el
 * trabajo, se reinició a la mitad: code 'INTERRUPTED'.
 */
export async function waitDesignJob(projectId: string, onProgress: (done: number, total: number) => void, pollMs = 2000): Promise<StaticReplaceJob> {
  for (let misses = 0; ;) {
    await new Promise((ok) => setTimeout(ok, pollMs));
    const s = await platformService.staticReplaceStatus(projectId);
    if (!s) { if (++misses * pollMs > 5 * 60_000) throw Object.assign(new Error('LOST'), { code: 'LOST' }); continue; }
    misses = 0;
    if (!s.job) throw Object.assign(new Error('INTERRUPTED'), { code: 'INTERRUPTED' });
    if (s.job.state !== 'running') return s.job;
    onProgress(s.job.done, s.job.total);
  }
}

/** Cancelar: borra la zona de espera. Nunca lanza. */
export async function abortReplacement(projectId: string): Promise<void> {
  try { await platformService.staticReplaceStep(projectId, 'abort'); } catch (e) { console.warn('[StaticReplace] abort failed:', e); }
}

/** El texto que «Reconectar» deja escrito en la caja del chat (nombra cada conexión perdida y las marcas del zip nuevo). '' si no hay nada que reconectar. */
export function reconnectText(report: ReplaceReport): string {
  if (report.lost.length === 0) return '';
  const lost = report.lost.map((l) => l.label.replace(/^La |^El |^Las |^Los /, (m) => m.toLowerCase())).join('; ');
  const pedido = report.markers.pedido ?? 0;
  const marks = report.markers.envio + report.markers.cuentas + pedido > 0
    ? ` En el código nuevo hay ${report.markers.envio} marca(s) «// WYRD: conectar envío», ${report.markers.cuentas} «// WYRD: conectar cuentas» y ${pedido} «// WYRD: conectar pedido»: conéctalas.`
    : '';
  return `Reconecta lo que el diseño nuevo dejó sin conexión: ${lost}. Usa las tablas, cuentas y funciones de IA que ya existen; no crees nuevas.${marks}`;
}
