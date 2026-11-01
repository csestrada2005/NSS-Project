import { describe, it, expect, vi, beforeEach } from 'vitest';

// 6E-F · Y4: el «pedido» de fondo lo calcula el código sobre lo que escribió el dueño; el campo background de la IA no cuenta.
vi.mock('./PlatformService', () => ({
  platformService: { callForgeChat: vi.fn(), searchImages: vi.fn(async () => []) },
}));
vi.mock('./forgeRetry', async (orig) => {
  const real = await orig<typeof import('./forgeRetry')>();
  return { ...real, callWithRetry: async (o: { doCall: (s: AbortSignal) => Promise<Response> }) => ({ data: await (await o.doCall(new AbortController().signal)).json() }) };
});

import { DesignBriefService } from './DesignBriefService';
import { platformService } from './PlatformService';

// Lo que la IA devolvió en la 3.ª generación de Priority: background «dark», copiado de la ficha («Logo… sobre fondo azul marino»).
const BRIEF = {
  brand_name: 'Priority', tagline: 'Bienestar para tu futuro', tone: 'serio', energy: 'calm', background: 'dark',
  colors_from_description: false, digital_product: false, product_features: [],
  directions: [{ id: 'minimal-swiss', font_pair: 0, why: 'clara' }, { id: 'soft-organic', font_pair: 1, why: 'cálida' }],
  palette: [
    { var: '--brand-bg', hsl: '200 70% 10%' }, { var: '--brand-fg', hsl: '0 0% 98%' },
    { var: '--brand-primary', hsl: '200 70% 16%' }, { var: '--brand-accent', hsl: '192 70% 62%' }, { var: '--brand-muted', hsl: '200 20% 60%' },
  ],
  imagery: 'luz natural', imagery_keywords: ['family', 'insurance', 'home'],
  brand_sheet: { colors: [{ hex: '#081F2C', name: 'Azul marino', role: 'background' }], notes: 'Logo en blanco sobre fondo azul marino' },
  facts: { address: { street: null, city: null, country: null }, phone: null, whatsapp: null, email: null, hours: null, social: { instagram: null, facebook: null, tiktok: null } },
};
const MATERIAL = [
  'Azul marino -- Pantone 5395 C',
  'HEX 081F2C — Uso: fondos, texto principal, seriedad',
  '• Estética general: limpia, moderna, con mucho espacio en blanco, ilustraciones lineales sutiles',
  '• Logo en blanco sobre fondo azul marino.',
].join('\n');
const text = (obj: unknown) => new Response(JSON.stringify({ content: [{ text: JSON.stringify(obj) }] }), { status: 200 });

beforeEach(() => vi.mocked(platformService.callForgeChat).mockImplementation(async () => text(BRIEF)));

function fondoLog(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith('[Fondo]')) ?? '';
}

describe('Y4 · el fondo base no se lo cree a brief.background', () => {
  it('descripción de una línea + material con estética limpia → claro, por estética (no «pedido»)', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await DesignBriefService.propose('Landing para Priority, asesoría de seguros', { materialNote: MATERIAL, ownerAnswers: [{ question: '¿Algo más?', answer: 'Quiero que se sienta cercano' }] });
    expect(fondoLog(log)).toContain('[Fondo] base light (estetica)');
    log.mockRestore();
  });

  it('si el dueño sí lo pide en su texto («fondo oscuro»), manda su pedido', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await DesignBriefService.propose('Landing de seguros con fondo oscuro', { materialNote: MATERIAL });
    expect(fondoLog(log)).toContain('[Fondo] base dark (pedido)');
    log.mockRestore();
  });
});
