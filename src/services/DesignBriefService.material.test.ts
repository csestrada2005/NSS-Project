import { describe, it, expect, vi, beforeEach } from 'vitest';

// 6D-1 (2026-10-27): el material del cliente entra al brief. Sin material el brief es EXACTAMENTE el de siempre;
// con material, la ficha de marca (validada contra su texto) manda sobre el catálogo.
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
import { hexToHsl } from '../utils/brandSheet.js';

const PROMPT = 'Seguros para familias y pequeños negocios en Puebla';
const NOTE = [
  'Manual de identidad Priority.',
  'Colores: azul marino 081F2C y cian 59CBE8.',
  'Tipografía de titulares: Gotham Black. Texto: Avenir Next.',
  'Claim: Bienestar para tu futuro',
  'Contacto: contacto@priority.mx, WhatsApp 222 123 4567.',
].join('\n');

const BASE = {
  brand_name: null, tagline: 'Seguros con rostro humano', tone: 'cercano y claro', energy: 'calm', background: 'none',
  colors_from_description: false, digital_product: false, product_features: [],
  directions: [{ id: 'soft-organic', font_pair: 0, why: 'cálida' }, { id: 'minimal-swiss', font_pair: 1, why: 'clara' }],
  palette: [
    { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' },
    { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' }, { var: '--brand-muted', hsl: '30 10% 40%' },
  ],
  imagery: 'luz natural', imagery_keywords: ['insurance', 'family', 'office'],
  facts: { address: { street: null, city: null, country: null }, phone: null, whatsapp: '222 123 4567', email: 'contacto@priority.mx', hours: null, social: { instagram: null, facebook: null, tiktok: null } },
};
const SHEET = {
  colors: [
    { hex: '#081F2C', role: 'primary', name: 'Azul marino' }, { hex: '#59CBE8', role: 'accent', name: 'Cian' },
    { hex: '#FF0000', role: 'other', name: 'Inventado' },
  ],
  fonts: [{ name: 'Gotham Black', role: 'heading', weight: 900 }, { name: 'Avenir Next', role: 'body', weight: 400 }, { name: 'Comic Sans', role: 'body', weight: null }],
  claim: 'Bienestar para tu futuro', audience: 'Familias y pequeños negocios', sections: ['Áreas de seguro', 'Contacto'],
  form_fields: ['nombre', 'área'], logo_rules: 'No poner el logo sobre fondos no aprobados', avoid: ['fotos de stock'],
};
const respond = (brief: unknown) => new Response(JSON.stringify({ content: [{ text: JSON.stringify(brief) }] }), { status: 200 });
// 6D-2: propose() también hace la llamada de preguntas; aquí se mira la del brief.
const lastCall = () => vi.mocked(platformService.callForgeChat).mock.calls.map((c) => c[0]).filter((b) => !String((b as { system: string }).system).startsWith('You help a web builder')).at(-1)! as { system: string; max_tokens: number; messages: { content: string }[] };

const TEMPLATE = new Map<string, string>([
  ['src/index.css', '@import "tailwindcss";\n:root {\n}\n'],
  ['index.html', '<html><head><title>x</title></head><body></body></html>'],
]);

beforeEach(() => vi.mocked(platformService.callForgeChat).mockReset());

describe('brief SIN material: idéntico al de siempre', () => {
  it('el prompt no menciona ficha de marca ni material, el tope de tokens no cambia y el brief no trae ficha', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond(BASE));
    const proposal = await DesignBriefService.propose(PROMPT, { projectName: 'Priority' });
    const call = lastCall();
    expect(call.system).not.toContain('brand_sheet');
    expect(call.system).not.toContain('CLIENT MATERIAL');
    expect(call.max_tokens).toBe(2000);
    expect(call.messages[0].content).toBe(`PRODUCT DESCRIPTION:\n${PROMPT}`);
    expect(proposal.brief?.brand_sheet).toBeUndefined();
    expect(proposal.brief?.font_override).toBeUndefined();
    const out = await DesignBriefService.applyChoice(TEMPLATE, proposal, proposal.options[0]);
    expect(out.get('DESIGN.md')).not.toContain('## Brand sheet');
    expect(out.get('DESIGN.md')).toContain('- (none yet)');
    expect(out.get('DESIGN.md')).toContain('Fixed pair of the art direction');
  });
});

describe('brief CON material (Priority)', () => {
  it('el prompt lleva el material y pide la ficha; el brief la valida contra el texto', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, brand_sheet: SHEET }));
    const proposal = await DesignBriefService.propose(PROMPT, { projectName: 'Priority', materialNote: NOTE });
    const call = lastCall();
    expect(call.system).toContain('"brand_sheet"');
    expect(call.system).toContain('never invent a hex code');
    expect(call.messages[0].content).toContain("CLIENT MATERIAL (text read from the client's own files):");
    expect(call.messages[0].content).toContain('Gotham Black');
    expect(call.max_tokens).toBe(3600);
    const sheet = proposal.brief!.brand_sheet!;
    // un HEX que el material NO escribe se quita; una letra que el material no nombra, también
    expect(sheet.colors.map((c) => c.hex)).toEqual(['#081f2c', '#59cbe8']);
    expect(sheet.fonts.map((f) => f.name)).toEqual(['Gotham Black', 'Avenir Next']);
    expect(sheet.dropped).toEqual(expect.arrayContaining(['#ff0000', 'Comic Sans']));
  });

  it('los colores de la marca fijan el principal y el acento; el claim pasa a ser el lema; los datos del material cuentan para el candado', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, brand_sheet: SHEET }));
    const { brief } = await DesignBriefService.propose(PROMPT, { projectName: 'Priority', materialNote: NOTE });
    const color = (v: string) => brief!.palette.find((c) => c.var === v)?.hsl;
    expect(color('--brand-primary')).toBe(hexToHsl('#081F2C'));
    expect(color('--brand-accent')).toBe(hexToHsl('#59CBE8'));
    expect(brief!.tagline).toBe('Bienestar para tu futuro');
    expect(brief!.colors_from_description).toBe(true);
    // el correo y el WhatsApp vienen del PDF, no del pedido: pasan el candado porque el material los escribe
    expect(brief!.facts?.email).toBe('contacto@priority.mx');
    expect(brief!.facts?.whatsapp).toBe('222 123 4567');
  });

  it('un color que el usuario ya eligió en el asistente GANA sobre el del material', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, brand_sheet: SHEET }));
    const { brief } = await DesignBriefService.propose(PROMPT, { projectName: 'Priority', materialNote: NOTE, pinnedPrimaryHsl: '355 78% 56%' });
    expect(brief!.palette.find((c) => c.var === '--brand-primary')?.hsl).toBe('355 78% 56%');
  });

  it('las letras de paga se sustituyen por las gratis parecidas, en DESIGN.md, el tema y el enlace de fuentes (nunca «Gotham»)', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, brand_sheet: SHEET }));
    const proposal = await DesignBriefService.propose(PROMPT, { projectName: 'Priority', materialNote: NOTE });
    expect(proposal.brief!.font_override).toEqual({ heading: { family: 'Montserrat', weight: 900 }, body: { family: 'Nunito Sans', weight: 400 } });
    expect(proposal.brief!.font_notes!.substitutions).toEqual([{ from: 'Gotham Black', to: 'Montserrat' }, { from: 'Avenir Next', to: 'Nunito Sans' }]);
    const out = await DesignBriefService.applyChoice(TEMPLATE, proposal, proposal.options[0]);
    const md = out.get('DESIGN.md')!;
    expect(md).toContain('## Brand sheet');
    expect(md).toContain('- **Headings:** Montserrat');
    expect(md).toContain('- **Body:** Nunito Sans');
    expect(md).toContain('- fonts: Montserrat 900 / Nunito Sans 400');
    expect(md).toContain('Font used instead of Gotham Black (paid): Montserrat');
    expect(md).toContain('**Claim:** Bienestar para tu futuro');
    expect(md).toContain('#081F2C');
    const theme = out.get('src/theme.css')!;
    expect(theme).toContain("--font-display: 'Montserrat'");
    expect(theme).toContain("--font-sans: 'Nunito Sans'");
    expect(theme).not.toMatch(/gotham|avenir/i);
    const html = out.get('index.html')!;
    expect(html).toContain('family=Montserrat:wght@900');
    expect(html).toContain('family=Nunito+Sans:wght@400;600');
    expect(html).not.toMatch(/gotham/i);
    expect(DesignBriefService.takeBrandNotices().substituted).toHaveLength(2);
    expect(DesignBriefService.takeBrandNotices().substituted).toHaveLength(0); // se leen una vez
  });

  it('una letra que Wyrd no conoce NO se inventa: queda la de la dirección y se avisa', async () => {
    const sheet = { ...SHEET, fonts: [{ name: 'Gotham Black', role: 'heading', weight: 900 }, { name: 'Avenir Next', role: 'body', weight: 400 }] };
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, brand_sheet: { ...sheet, fonts: [{ name: 'Gotham Black', role: 'heading', weight: 900 }] } }));
    const noFonts = await DesignBriefService.propose(PROMPT, { materialNote: 'Colores 081F2C y 59CBE8. Tipografía: Gotham Black. Claim: Bienestar para tu futuro' });
    expect(noFonts.brief!.font_override).toEqual({ heading: { family: 'Montserrat', weight: 900 } });
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, brand_sheet: { ...SHEET, fonts: [{ name: 'Zapfino Deluxe', role: 'heading', weight: null }] } }));
    const unknown = await DesignBriefService.propose(PROMPT, { materialNote: 'Tipografía: Zapfino Deluxe. 081F2C 59CBE8' });
    expect(unknown.brief!.font_override).toBeNull();
    expect(unknown.brief!.font_notes!.unknown).toEqual(['Zapfino Deluxe']);
    const out = await DesignBriefService.applyChoice(TEMPLATE, unknown, unknown.options[0]);
    expect(out.get('DESIGN.md')).toContain('No free equivalent known for Zapfino Deluxe');
    expect(out.get('DESIGN.md')).toContain('- (none yet)');
  });

  it('un archivo truncado se avisa aunque la ficha no salga; sin ficha válida el brief sigue como siempre', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(respond({ ...BASE, brand_sheet: null }));
    const { brief } = await DesignBriefService.propose(PROMPT, { materialNote: 'texto sin colores', materialTruncated: ['Folleto.pdf'] });
    expect(brief!.brand_sheet).toBeUndefined();
    expect(brief!.font_override).toBeUndefined();
    expect(DesignBriefService.takeBrandNotices().truncated).toEqual(['Folleto.pdf']);
  });
});
