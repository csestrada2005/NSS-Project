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

// 6D-4b-1: forma de portada por propuesta (permitidas por el código; la IA elige; el código verifica).
describe('forma de portada por propuesta', () => {
  const twoDirs = (a: string, b: string) => [
    { id: 'soft-organic', font_pair: 0, why: 'cálida', hero_form: a },
    { id: 'minimal-swiss', font_pair: 1, why: 'clara', hero_form: b },
  ];
  const withComposition = (protagonist: string, dirs: unknown[]) =>
    respond({ ...BASE, directions: dirs, composition: { ...COMPOSITION, protagonist: { kind: protagonist, why: 'x' } } });

  it('«Tienda de vapes» sin material: las 2 propuestas usan formas de texto DISTINTAS, aunque la IA repita', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(withComposition('big_text', twoDirs('big_text', 'big_text')));
    const proposal = await DesignBriefService.propose('Tienda de vapes en Puebla');
    const rec = proposal.options.filter((o) => o.recommended);
    expect(rec).toHaveLength(2);
    const forms = rec.map((o) => o.heroForm);
    expect(forms[0]).not.toBe(forms[1]);
    for (const f of forms) expect(['big_text', 'headline_with_offer', 'color_block']).toContain(f);
  });

  it('una forma no permitida nunca sale (herramienta como captura, ancho completo sin foto)', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(withComposition('big_text', twoDirs('full_bleed', 'tool')));
    const proposal = await DesignBriefService.propose('Tienda de vapes en Puebla');
    for (const o of proposal.options.filter((x) => x.recommended)) expect(['big_text', 'headline_with_offer', 'color_block']).toContain(o.heroForm);
  });

  it('con foto horizontal del cliente: ancho completo y a un lado, una en cada propuesta', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(withComposition('client_photo', twoDirs('side_photo', 'full_bleed')));
    const photos = [{ url: 'https://x/a.jpg', width: 2400, height: 1200, roles: [] }];
    const proposal = await DesignBriefService.propose('Panadería en Puebla', { photos });
    expect(proposal.options.filter((o) => o.recommended).map((o) => o.heroForm)).toEqual(['side_photo', 'full_bleed']);
  });

  it('DESIGN.md lleva la forma elegida; si ya no está permitida con las fotos finales, toma otra permitida', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(withComposition('client_photo', twoDirs('side_photo', 'full_bleed')));
    const photos = [{ url: 'https://x/a.jpg', width: 2400, height: 1200, roles: [] }];
    const proposal = await DesignBriefService.propose('Panadería en Puebla', { photos });
    const full = proposal.options.find((o) => o.heroForm === 'full_bleed')!;
    const wide = { ...upload, width: 2400, height: 1200 };
    const md = (await DesignBriefService.applyChoice(TEMPLATE, proposal, full, [wide])).get('DESIGN.md')!;
    expect(md).toContain('**Hero form:** full_bleed');
    // Subió solo una foto pequeña: el ancho completo ya no se permite.
    const small = { ...upload, width: 900, height: 600 };
    const md2 = (await DesignBriefService.applyChoice(TEMPLATE, proposal, full, [small])).get('DESIGN.md')!;
    expect(md2).toContain('**Hero form:** side_photo');
  });

  it('proyecto sin forma elegida (briefless) no escribe «Hero form»', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, composition: COMPOSITION }));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    const noForm = { ...proposal.options[2], heroForm: undefined };
    const md = (await DesignBriefService.applyChoice(TEMPLATE, proposal, noForm as never, [upload])).get('DESIGN.md')!;
    expect(md).not.toContain('Hero form');
  });
});
