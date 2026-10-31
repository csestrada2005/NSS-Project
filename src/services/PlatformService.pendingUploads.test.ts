import { describe, it, expect, vi, beforeEach } from 'vitest';

// Z7/4 (2026-10-31): los papeles del paso 2 viajan CON la espera (PUT) y un guardado que falla deja rastro en consola.
vi.mock('./SupabaseService', () => ({
  SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer test' }), client: {} }) },
}));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: { error: vi.fn(), success: vi.fn() } }));

import { platformService } from './PlatformService';

const UPLOADS = [{ assetId: 'a1', url: 'https://x.test/logo.webp', name: 'logo.webp', width: 800, height: 200, roles: ['logo'], note: '' }];

describe('PlatformService · papeles en la espera', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('savePendingGeneration manda los papeles en el mismo PUT que crea la espera', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    const ok = await platformService.savePendingGeneration('p1', { prompt: 'Landing', hints: {}, proposal: { options: [] }, uploads: UPLOADS });
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/projects/p1/pending-generation');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body)).uploads).toEqual(UPLOADS);
  });

  it('un guardado que falla (409 «not_waiting») no es silencioso: deja una advertencia', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"error":"not_waiting"}', { status: 409 }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await platformService.savePendingUploads('p1', UPLOADS)).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[Fotos] no se pudieron guardar los papeles'));
    warn.mockClear();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"error":"x"}', { status: 503 }));
    expect(await platformService.savePendingGeneration('p1', { prompt: 'a', hints: {}, proposal: {}, uploads: UPLOADS })).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('(503)'));
  });
});
