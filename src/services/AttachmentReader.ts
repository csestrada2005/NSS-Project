import { platformService, type ProjectAsset } from './PlatformService';
import {
  READER_MODEL,
  IMAGE_READER_SYSTEM,
  DOCUMENT_READER_SYSTEM,
  IMAGE_READ_MAX_TOKENS,
  DOCUMENT_READ_MAX_TOKENS,
  needsReading,
  buildAttachmentsNote,
} from '../utils/attachmentsNote.js';

/**
 * Lector de adjuntos del chat (bloque 3, 2026-10-07, decisiones de Samuel):
 * una sola lectura con Haiku por foto (la describe) y por PDF (lo copia con
 * tope), ANTES del pedido y dentro del mismo intent — se cobra con él. Si una
 * lectura falla, el pedido se detiene (3A): sin el contenido la IA inventaría.
 *
 * Z8 (2026-10-31): un error pasajero (timeout de descarga, 429, 5xx) se reintenta una vez; las lecturas van de 4 en 4; y, en el material
 * de la generación (`tolerateImages`), una IMAGEN que no se pudo leer no detiene nada: se usa con su papel y sin descripción.
 */
export type AttachmentReadResult =
  | {
      ok: true;
      note: string;
      truncated: string[];
      /** asset id → lo que dijo el lector (Z2: de ahí sale la clase de imagen) */
      readings: Map<string, string>;
      /** Z8: imágenes que no se pudieron leer y se siguen usando sin descripción (solo con `tolerateImages`). */
      unreadable: { id: string; name: string }[];
    }
  | { ok: false; failed: string };

export interface ReadOptions {
  /** Z8: una imagen que no se pudo leer no detiene la lectura (un PDF sí). Solo para el material de la generación. */
  tolerateImages?: boolean;
  /** Espera antes del reintento (ms). */
  retryDelayMs?: number;
  /** Lecturas simultáneas. */
  maxParallel?: number;
}

export const READ_RETRY_DELAY_MS = 1500;
export const READ_MAX_PARALLEL = 4;

/** Z8: ¿vale la pena reintentar? Timeouts de descarga, 408/429, 5xx (529 incluido), sobrecarga y fallos de red; un error definitivo no. */
export function isTransientReadError(e: unknown): boolean {
  const msg = String((e as { message?: string } | null)?.message ?? e ?? '');
  // La API devuelve el timeout de descarga de una imagen como un 400: el texto manda sobre el código.
  if (/timed?\s?out|timeout|try again later|overloaded|temporar|unavailable|network|failed to fetch|fetch failed|ECONN|ETIMEDOUT/i.test(msg)) return true;
  const status = (e as { status?: number } | null)?.status;
  return typeof status === 'number' && (status === 408 || status === 429 || status >= 500);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Como Promise.allSettled, pero nunca más de `limit` a la vez. */
async function settleLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { status: 'fulfilled', value: await fn(items[i]) };
      } catch (reason) {
        out[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}

/**
 * Lecturas guardadas (2026-10-08): si el archivo ya se leyó antes (elegido de
 * Archivos), se reusa sin llamar a la IA. Si no, se lee y se guarda para la
 * próxima. Guardar es un extra: si falla, el pedido sigue igual.
 */
async function readOne(asset: ProjectAsset, userText: string, projectId: string | undefined, signal?: AbortSignal, hint?: string, retryDelayMs = READ_RETRY_DELAY_MS): Promise<{ text: string; truncated: boolean; reused: boolean }> {
  if (projectId && asset.has_reading) {
    const saved = await platformService.getAssetReading(projectId, asset.id).catch(() => null);
    if (saved) return { ...saved, reused: true };
  }
  let fresh: { text: string; truncated: boolean };
  try {
    fresh = await readFresh(asset, userText, projectId, signal, hint);
  } catch (e) {
    // Cancelar no se reintenta; un error definitivo tampoco.
    if (signal?.aborted || !isTransientReadError(e)) throw e;
    console.warn(`[AttachmentReader] reintento de ${asset.original_name} (${(e as Error)?.message ?? e})`);
    await sleep(retryDelayMs);
    if (signal?.aborted) throw e;
    fresh = await readFresh(asset, userText, projectId, signal, hint);
  }
  if (projectId) {
    await platformService.saveAssetReading(projectId, asset.id, fresh)
      .catch((err) => console.warn('[AttachmentReader] no se pudo guardar la lectura de', asset.original_name, err));
  }
  return { ...fresh, reused: false };
}

async function readFresh(asset: ProjectAsset, userText: string, projectId: string | undefined, signal?: AbortSignal, hint?: string): Promise<{ text: string; truncated: boolean }> {
  const isDocument = asset.kind === 'document';
  // Documento privado (2026-10-08): la IA lo lee con una dirección que caduca.
  const url = asset.public_url || (projectId ? await platformService.getAssetUrl(projectId, asset.id) : '');
  if (!url) throw new Error('sin dirección para leer el documento');
  const response = await platformService.callForgeChat({
    model: READER_MODEL,
    max_tokens: isDocument ? DOCUMENT_READ_MAX_TOKENS : IMAGE_READ_MAX_TOKENS,
    system: isDocument ? DOCUMENT_READER_SYSTEM : IMAGE_READER_SYSTEM,
    messages: [{
      role: 'user',
      content: [
        { type: isDocument ? 'document' : 'image', source: { type: 'url', url } },
        { type: 'text', text: `User's request (for context and language): ${userText}${hint ? '\n' + hint : ''}` },
      ],
    }],
  }, signal);
  const data = await response.json().catch(() => null);
  const text: string = (data?.content ?? [])
    .filter((b: { type?: string }) => b?.type === 'text')
    .map((b: { text?: string }) => b.text ?? '')
    .join('')
    .trim();
  if (!response.ok || data?.error || !text) {
    throw Object.assign(new Error(data?.error?.message ?? `HTTP ${response.status}`), { status: response.status });
  }
  return { text, truncated: isDocument && data?.stop_reason === 'max_tokens' };
}

export async function readAttachments(
  attachments: ProjectAsset[],
  userText: string,
  signal?: AbortSignal,
  projectId?: string,
  /** asset id → pista para el lector (Z2: nombre, tipo, transparencia) y si es «solo de inspiración» (se lee, pero no se publica). */
  extras?: Record<string, { hint?: string; inspiration?: boolean }>,
  opts: ReadOptions = {},
): Promise<AttachmentReadResult> {
  if (attachments.length === 0) return { ok: true, note: '', truncated: [], readings: new Map(), unreadable: [] };
  const items: Parameters<typeof buildAttachmentsNote>[0] = [];
  const truncated: string[] = [];
  const readings = new Map<string, string>();
  const unreadable: { id: string; name: string }[] = [];
  // De a pocas a la vez (Z8: 11 en paralelo provocaban timeouts de descarga).
  const reads = await settleLimited(attachments, opts.maxParallel ?? READ_MAX_PARALLEL, (a) =>
    (needsReading(a) ? readOne(a, userText, projectId, signal, extras?.[a.id]?.hint, opts.retryDelayMs) : Promise.resolve(null)));
  for (let i = 0; i < attachments.length; i++) {
    const a = attachments[i];
    const r = reads[i];
    if (r.status === 'rejected') {
      // Cancelar no es "no pude leerlo": que lo maneje la ruta de cancelación.
      if (signal?.aborted) throw r.reason;
      console.warn('[AttachmentReader] no se pudo leer', a.original_name, r.reason);
      if (opts.tolerateImages && a.kind === 'image') {
        // Z8: la imagen se usa con su papel y sin descripción; el mensaje final lo dice.
        unreadable.push({ id: a.id, name: a.original_name });
        items.push({ ...a, inspiration: extras?.[a.id]?.inspiration });
        continue;
      }
      return { ok: false, failed: a.original_name };
    }
    if (r.value?.truncated) truncated.push(a.original_name);
    if (r.value?.text) readings.set(a.id, r.value.text);
    items.push({ ...a, text: r.value?.text, truncated: r.value?.truncated, inspiration: extras?.[a.id]?.inspiration });
  }
  const reused = reads.filter((r) => r.status === 'fulfilled' && r.value?.reused).length;
  console.log('[AttachmentReader] leídos:', attachments.length - unreadable.length, '| reusados (sin costo):', reused, '| truncados:', truncated.length,
    unreadable.length ? `| sin leer (se usan con su papel): ${unreadable.map((u) => u.name).join(', ')}` : '');
  return { ok: true, note: buildAttachmentsNote(items), truncated, readings, unreadable };
}
