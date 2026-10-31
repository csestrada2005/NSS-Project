import { describe, it, expect, vi, beforeEach } from 'vitest';

// Z8 (2026-10-31): una imagen que no se pudo leer ya no detiene la generación; un error pasajero se reintenta una vez; nunca más de 4 lecturas a la vez.
const { callForgeChat } = vi.hoisted(() => ({ callForgeChat: vi.fn() }));
vi.mock('./PlatformService', () => ({
  platformService: {
    callForgeChat,
    getAssetReading: vi.fn(async () => null),
    saveAssetReading: vi.fn(async () => {}),
    getAssetUrl: vi.fn(async () => 'https://x.test/f'),
  },
}));

import { readAttachments, isTransientReadError } from './AttachmentReader';
import { seedMaterialUploads } from '../utils/materialRoles.js';
import type { ProjectAsset } from './PlatformService';

const asset = (id: string, name: string, kind: 'image' | 'document' = 'image', mime = 'image/webp'): ProjectAsset =>
  ({ id, kind, public_url: `https://x.test/${name}`, mime_type: kind === 'document' ? 'application/pdf' : mime, size_bytes: 1, original_size: 1, original_name: name, width: 800, height: 600, created_at: '' } as unknown as ProjectAsset);

const ok = (text: string) => new Response(JSON.stringify({ content: [{ type: 'text', text }] }), { status: 200 });
const timeout = () => new Response(JSON.stringify({ error: { message: 'The request timed out while trying to download the file. Please try again later.' } }), { status: 400 });
const bad = () => new Response(JSON.stringify({ error: { message: 'Could not process image' } }), { status: 400 });
const OPTS = { retryDelayMs: 0 };

beforeEach(() => {
  callForgeChat.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('isTransientReadError', () => {
  it('timeout de descarga (aunque venga como 400), 429, 5xx y 529 sí; un 400 definitivo no', () => {
    expect(isTransientReadError(new Error('The request timed out while trying to download the file. Please try again later.'))).toBe(true);
    expect(isTransientReadError(Object.assign(new Error('x'), { status: 429 }))).toBe(true);
    expect(isTransientReadError(Object.assign(new Error('x'), { status: 503 }))).toBe(true);
    expect(isTransientReadError(Object.assign(new Error('x'), { status: 529 }))).toBe(true);
    expect(isTransientReadError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isTransientReadError(Object.assign(new Error('Could not process image'), { status: 400 }))).toBe(false);
    expect(isTransientReadError(Object.assign(new Error('x'), { status: 413 }))).toBe(false);
  });
});

describe('readAttachments · reintento', () => {
  it('un timeout y luego éxito: exactamente 1 reintento y ok:true', async () => {
    callForgeChat.mockResolvedValueOnce(timeout()).mockResolvedValueOnce(ok('Una ilustración.\nKIND: illustration\nALT: salud'));
    const r = await readAttachments([asset('a1', 'salud.webp')], 'Priority', undefined, 'p1', undefined, OPTS);
    expect(callForgeChat).toHaveBeenCalledTimes(2);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.unreadable).toEqual([]);
      expect(r.readings.get('a1')).toContain('KIND: illustration');
    }
  });

  it('un error definitivo no se reintenta', async () => {
    callForgeChat.mockImplementation(async () => bad());
    const r = await readAttachments([asset('a1', 'rota.webp')], 'x', undefined, 'p1', undefined, OPTS);
    expect(callForgeChat).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ ok: false, failed: 'rota.webp' });
  });
});

describe('readAttachments · imágenes que no se pudieron leer', () => {
  it('con tolerateImages: una imagen con timeout (tras el reintento) → ok:true, queda en las no leídas y sigue en la tabla de fotos con su papel', async () => {
    callForgeChat.mockImplementation(async () => timeout());
    const material = [asset('a1', 'salud.webp'), asset('a2', 'priority-logo.webp')];
    const r = await readAttachments(material, 'Priority', undefined, 'p1', undefined, { ...OPTS, tolerateImages: true });
    expect(callForgeChat).toHaveBeenCalledTimes(4); // 2 archivos × (intento + reintento)
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.unreadable.map((u) => u.name)).toEqual(['salud.webp', 'priority-logo.webp']);
    expect(r.readings.size).toBe(0);
    expect(r.note).toContain('salud.webp'); // la imagen sigue en la nota, sin descripción
    expect(r.note).not.toContain('What it shows');
    // La tabla de fotos: la imagen sin leer se usa con su papel (logo por el nombre; el resto ilustración, que se muestra entera).
    const seeded = seedMaterialUploads(material, undefined, r.readings, r.unreadable.map((u) => u.id)) as { assetId: string; roles: string[] }[];
    expect(seeded.map((u) => [u.assetId, u.roles])).toEqual([['a1', ['illustration']], ['a2', ['logo']]]);
  });

  it('lo que el dueño eligió manda sobre la lectura que falta', () => {
    const material = [asset('a1', 'cosa.webp')];
    const seeded = seedMaterialUploads(material, { a1: { role: 'logo' } }, new Map(), ['a1']) as { roles: string[] }[];
    expect(seeded[0].roles).toEqual(['logo']);
  });

  it('un PDF que no se pudo leer tras el reintento → ok:false como hoy (aunque se toleren imágenes)', async () => {
    callForgeChat.mockImplementation(async () => timeout());
    const r = await readAttachments([asset('d1', 'manual.pdf', 'document')], 'x', undefined, 'p1', undefined, { ...OPTS, tolerateImages: true });
    expect(callForgeChat).toHaveBeenCalledTimes(2);
    expect(r).toEqual({ ok: false, failed: 'manual.pdf' });
  });

  it('sin tolerateImages (chat) una imagen que falla sigue deteniendo', async () => {
    callForgeChat.mockImplementation(async () => timeout());
    const r = await readAttachments([asset('a1', 'salud.webp')], 'x', undefined, 'p1', undefined, OPTS);
    expect(r).toEqual({ ok: false, failed: 'salud.webp' });
  });
});

describe('readAttachments · concurrencia', () => {
  it('con 11 archivos nunca hay más de 4 lecturas a la vez', async () => {
    let active = 0;
    let max = 0;
    callForgeChat.mockImplementation(async () => {
      active++;
      max = Math.max(max, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return ok('Imagen.\nKIND: photo\nALT: x');
    });
    const files = Array.from({ length: 11 }, (_, i) => asset(`a${i}`, `f${i}.webp`));
    const r = await readAttachments(files, 'x', undefined, 'p1', undefined, OPTS);
    expect(r.ok).toBe(true);
    expect(callForgeChat).toHaveBeenCalledTimes(11);
    expect(max).toBeLessThanOrEqual(4);
    expect(max).toBeGreaterThan(1);
  });
});
