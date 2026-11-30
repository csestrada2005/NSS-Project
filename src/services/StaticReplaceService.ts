import { platformService } from './PlatformService';
import type { StaticZipPlan } from './StaticImportService';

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

/** Sube el zip a la zona de espera, archivo por archivo, y devuelve el informe. Si algo falla limpia la zona y lanza con el motivo. */
export async function uploadReplacement(projectId: string, plan: StaticZipPlan, onProgress: (done: number, total: number) => void): Promise<ReplaceReport> {
  try {
    await platformService.staticReplaceStep(projectId, 'start');
    let done = 0;
    for (const f of plan.files) {
      const entry = plan.zip.file(f.zipName);
      if (!entry) throw new Error(`No se pudo leer «${f.path}» del zip.`);
      await platformService.staticReplaceStep(projectId, 'files', { path: f.path, data: await entry.async('base64') });
      onProgress(++done, plan.files.length);
    }
    return await platformService.staticReplaceStep<ReplaceReport>(projectId, 'analyze');
  } catch (e) {
    await abortReplacement(projectId);
    throw e;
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
