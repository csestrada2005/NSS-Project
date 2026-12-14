import JSZip from 'jszip';
import { planZip } from '@/utils/staticSite.js';
import { platformService } from './PlatformService';

// Importar un sitio estático (zip de Claude) — A1. El zip se abre AQUÍ, en el navegador; al servidor llegan archivos sueltos
// (el servidor vuelve a validar todo). Orden: validar el zip → (el modal crea el proyecto) → subir → terminar.

export interface StaticZipPlan {
  zip: JSZip;
  files: { path: string; zipName: string; size: number }[];
  discarded: { path: string; reason: string }[];
  totalBytes: number;
}

type ZipEntry = JSZip.JSZipObject & { _data?: { uncompressedSize?: number } };

/** Abre el zip y revisa su lista de archivos con las reglas de siempre (o las de CLIP2, planAddZip). Devuelve el plan o un error en español. */
export async function readStaticZip(file: File, rules: typeof planZip = planZip): Promise<{ ok: true; plan: StaticZipPlan } | { ok: false; error: string }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    return { ok: false, error: 'readFailed' };
  }
  const entries = await Promise.all(Object.values(zip.files).map(async (f) => {
    const declared = (f as ZipEntry)._data?.uncompressedSize;
    // shortcut: el tamaño sale del directorio del zip (interno de jszip); si faltara se mide leyendo el archivo.
    const size = f.dir ? 0 : typeof declared === 'number' ? declared : (await f.async('uint8array')).length;
    return { name: f.name, dir: f.dir, size };
  }));
  const plan = rules(entries);
  if (!plan.ok) return { ok: false, error: plan.error };
  return { ok: true, plan: { zip, files: plan.files, discarded: plan.discarded, totalBytes: plan.totalBytes } };
}

export const UPLOAD_PARALLEL = 4;
export const RETRY_WAITS_MS = [2000, 5000, 10_000, 20_000, 30_000];   // ~1 min: un corte de internet de segundos no tira la subida

type StepError = Error & { status?: number; code?: string };
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Red caída (fetch lanza sin status) o el servidor tropezó (5xx): vale la pena reintentar. Un 4xx (tope, archivo no permitido) no. */
const retryable = (e: StepError) => e.status === undefined || e.status >= 500;

/** Un paso con reintentos. Si un intento llegó al servidor pero se perdió la respuesta, el reintento contesta DUPLICATE: ya quedó. */
async function withRetry(send: () => Promise<unknown>, waits: number[]): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await send();
      return;
    } catch (e) {
      const err = e as StepError;
      if (attempt > 0 && err.code === 'DUPLICATE') return;
      if (attempt >= waits.length || !retryable(err)) throw err;
      await sleep(waits[attempt]);
    }
  }
}

/**
 * Sube los archivos del zip con `send`. El primero va solo (el servidor revisa «proyecto vacío» al empezar); el resto, 4 a la vez.
 * Si uno falla tras sus reintentos, ya no se empiezan más y se espera a los que iban en camino antes de lanzar: así quien llama limpia
 * sin que llegue un archivo después de la limpieza. También la usa Reemplazar diseño.
 */
export async function uploadZipFiles(plan: StaticZipPlan, send: (payload: { path: string; data: string }) => Promise<unknown>, onProgress?: (done: number, total: number) => void, waits: number[] = RETRY_WAITS_MS): Promise<void> {
  let done = 0;
  let next = 0;
  let failure: unknown = null;
  const one = async (f: StaticZipPlan['files'][number]) => {
    const entry = plan.zip.file(f.zipName);
    if (!entry) throw new Error(`No se pudo leer «${f.path}» del zip.`);
    const payload = { path: f.path, data: await entry.async('base64') };
    await withRetry(() => send(payload), waits);
    onProgress?.(++done, plan.files.length);
  };
  const worker = async () => {
    while (failure === null && next < plan.files.length) {
      const f = plan.files[next++];
      try { await one(f); } catch (e) { failure ??= e; }
    }
  };
  if (plan.files.length > 0) { next = 1; await one(plan.files[0]); }
  await Promise.all(Array.from({ length: UPLOAD_PARALLEL }, worker));
  if (failure !== null) throw failure;
}

/** Sube los archivos y termina. */
export async function uploadStaticSite(projectId: string, plan: StaticZipPlan, onProgress?: (done: number, total: number) => void, waits: number[] = RETRY_WAITS_MS): Promise<void> {
  await uploadZipFiles(plan, (payload) => platformService.staticImportStep(projectId, 'files', payload), onProgress, waits);
  await withRetry(() => platformService.staticImportStep(projectId, 'finish'), waits);
}

/** Importación a medias: limpia lo subido (el modal borra después el proyecto). Nunca lanza. */
export async function abortStaticImport(projectId: string): Promise<void> {
  try { await platformService.staticImportStep(projectId, 'abort'); } catch (e) { console.warn('[StaticImport] abort failed:', e); }
}
