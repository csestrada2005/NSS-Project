import { describe, it, expect, vi, beforeEach } from 'vitest';

// 6D-3 (2026-10-28): composición del sitio en el brief → DESIGN.md. Se contrasta con lo que el cliente subió de verdad.
vi.mock('./PlatformService', () => ({
  platformService: {
    callForgeChat: vi.fn(),
    searchImages: vi.fn(async () => []),
  },
}));
vi.mock('./forgeRetry', async (orig) => {
  const real = await orig<typeof import('./forgeRetry')>();
  return { ...real, callWithRetry: async (o: { doCall: (s: AbortSignal) => Promise<Response> }) => ({ data: await (await o.doCall(new AbortController().signal)).json() }) };
});

import { DesignBriefService } from './DesignBriefService';
import { platformService } from './PlatformService';

const BASE = {
  brand_name: null, tagline: 'Pan de verdad', tone: 'cálido', energy: 'calm', background: 'none',
  colors_from_description: false, digital_product: false, product_features: [],
  directions: [{ id: 'soft-organic', font_pair: 0, why: 'cálida' }, { id: 'minimal-swiss', font_pair: 1, why: 'clara' }],
  palette: [
    { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' },
    { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' }, { var: '--brand-muted', hsl: '30 10% 40%' },
  ],
  imagery: 'luz natural', imagery_keywords: ['bread', 'bakery', 'oven'],
  facts: { address: { street: null, city: null, country: null }, phone: null, whatsapp: null, email: null, hours: null, social: { instagram: null, facebook: null, tiktok: null } },
};
const COMPOSITION = {
  protagonist: { kind: 'client_photo', why: 'el pan es lo que vende' },
  signature: { idea: 'La marca de corte de la hogaza como trazo que separa las secciones', source: 'el objeto del giro: la hogaza', kit_piece: null },
  function: { kind: 'whatsapp_order', area: null },
  later: ['pago en línea'],
  sections: ['Panes', 'Pedidos', 'Contacto'],
};
const respond = (o: unknown) => new Response(JSON.stringify({ content: [{ text: JSON.stringify(o) }] }), { status: 200 });
const TEMPLATE = new Map<string, string>([['src/index.css', '@import "tailwindcss";'], ['index.html', '<html><head><title>x</title></head><body></body></html>']]);
const upload = { assetId: 'a1', url: 'u', name: 'pan.jpg', width: 800, height: 600, roles: [], note: '' };

beforeEach(() => vi.mocked(platformService.callForgeChat).mockReset());

describe('composición en el brief', () => {
  it('el prompt pide la composición y la propuesta la trae validada', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, composition: COMPOSITION }));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    const call = vi.mocked(platformService.callForgeChat).mock.calls.at(-1)![0] as { system: string };
    expect(call.system).toContain('"composition"');
    expect(call.system).toContain('Wyrd cannot build quote calculators');
    expect(proposal.brief?.composition?.function.kind).toBe('whatsapp_order');
  });

  it('con las fotos del cliente, DESIGN.md lleva la composición tal cual y el aviso de lo que no se construye', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, composition: COMPOSITION }));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    const md = (await DesignBriefService.applyChoice(TEMPLATE, proposal, proposal.options[0], [upload])).get('DESIGN.md')!;
    expect(md).toContain('## Composition');
    expect(md).toContain('Hero protagonist:** client_photo');
    expect(md).toContain('Sections:** Panes, Pedidos, Contacto');
    expect(DesignBriefService.takeCompositionLater()).toEqual(['pago en línea']);
    expect(DesignBriefService.takeCompositionLater()).toEqual([]);
  });

  it('sin fotos subidas, «foto del cliente» cae a texto grande y DESIGN.md lo dice', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, composition: COMPOSITION }));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    const md = (await DesignBriefService.applyChoice(TEMPLATE, proposal, proposal.options[0], [])).get('DESIGN.md')!;
    expect(md).toContain('Hero protagonist:** big_text');
    expect(md).toContain('asked for client_photo');
  });

  it('un brief sin composición (o con una ilegible) sigue funcionando y DESIGN.md no trae el bloque', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, composition: { protagonist: { kind: 'carrusel' } } }));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    expect(proposal.brief?.composition).toBeNull();
    const md = (await DesignBriefService.applyChoice(TEMPLATE, proposal, proposal.options[0])).get('DESIGN.md')!;
    expect(md).not.toContain('## Composition');
  });
});
