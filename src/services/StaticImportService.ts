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

/** Sube archivo por archivo (de uno en uno: los topes se cuentan bien) y termina. Lanza con el motivo si algo falla. */
export async function uploadStaticSite(projectId: string, plan: StaticZipPlan, onProgress?: (done: number, total: number) => void): Promise<void> {
  let done = 0;
  for (const f of plan.files) {
    const entry = plan.zip.file(f.zipName);
    if (!entry) throw new Error(`No se pudo leer «${f.path}» del zip.`);
    await platformService.staticImportStep(projectId, 'files', { path: f.path, data: await entry.async('base64') });
    onProgress?.(++done, plan.files.length);
  }
  await platformService.staticImportStep(projectId, 'finish');
}

/** Importación a medias: limpia lo subido (el modal borra después el proyecto). Nunca lanza. */
export async function abortStaticImport(projectId: string): Promise<void> {
  try { await platformService.staticImportStep(projectId, 'abort'); } catch (e) { console.warn('[StaticImport] abort failed:', e); }
}
