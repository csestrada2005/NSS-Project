import { platformService } from './PlatformService';
import { READER_MODEL } from '../utils/attachmentsNote.js';
import { MAX_UNTAGGED_READS, type ClientUpload } from '../utils/clientPhotos.js';

/**
 * Fotos del cliente SIN chip ni nota (V-A, 2026-10-15): la IA dice qué se ve
 * en cada una, en UNA sola llamada para todas, durante la pausa de la elección
 * (no suma tiempo a la generación). Tope MAX_UNTAGGED_READS: las demás quedan
 * como "general". Va fuera de un pedido: no se le cobra al usuario.
 * Sólo DESCRIBE y SUGIERE: los papeles siguen dependiendo de los chips.
 */
export interface PhotoReading { reading: string; suggestsScreenshot: boolean }

const SYSTEM =
  'You describe photos a business owner uploaded for their website. For EACH image, in order, write ONE short line ' +
  '(max 18 words, in the language of the request) saying what it shows and where on a website it fits best ' +
  '(hero, gallery, team, product, place, screenshot of an app or system, logo, or general). ' +
  'Respond with ONLY a JSON array: [{"i": 0, "line": "...", "screenshot": false}, ...]. "screenshot" is true only ' +
  'if the image is a screenshot of software (an app, a website, a dashboard).';

export async function readUntaggedPhotos(
  uploads: ClientUpload[],
  request: string,
  signal?: AbortSignal,
): Promise<Map<string, PhotoReading>> {
  const pending = uploads.filter((u) => u.roles.length === 0 && !u.note.trim() && !u.reading).slice(0, MAX_UNTAGGED_READS);
  const out = new Map<string, PhotoReading>();
  if (pending.length === 0) return out;
  try {
    const response = await platformService.callForgeChat({
      model: READER_MODEL,
      max_tokens: 120 + pending.length * 80,
      system: SYSTEM,
      messages: [{
        role: 'user',
        content: [
          ...pending.map((u) => ({ type: 'image', source: { type: 'url', url: u.url } })),
          { type: 'text', text: `Request (for context and language): ${request.slice(0, 600)}` },
        ],
      }],
    }, signal);
    const data = await response.json().catch(() => null);
    const text: string = (data?.content ?? []).filter((b: { type?: string }) => b?.type === 'text').map((b: { text?: string }) => b.text ?? '').join('');
    const json = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1);
    const rows = JSON.parse(json) as { i: number; line: string; screenshot?: boolean }[];
    for (const r of rows) {
      const u = pending[r.i];
      if (u && typeof r.line === 'string') out.set(u.assetId, { reading: r.line.slice(0, 200), suggestsScreenshot: r.screenshot === true });
    }
    console.log(`[Fotos] lectura de ${pending.length} foto(s) sin etiqueta: ${out.size} descritas` +
      (uploads.filter((u) => u.roles.length === 0 && !u.note.trim()).length > MAX_UNTAGGED_READS ? ` · el resto queda como "general" (tope ${MAX_UNTAGGED_READS})` : ''));
  } catch (e) {
    console.warn('[Fotos] no se pudieron leer las fotos sin etiqueta (quedan como "general"):', e);
  }
  return out;
}
