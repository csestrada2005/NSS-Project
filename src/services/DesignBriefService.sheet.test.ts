import { describe, it, expect, vi, beforeEach } from 'vitest';

// 6D-P/P2b + P3 (2026-10-29): la ficha del proyecto: la llamada, el cableado al brief y a DESIGN.md. Sin red: el modelo es un mock.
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
import { exactTexts, sheetChrome, clientSheetText } from '../utils/clientSheet.js';
import type { ClientSheet } from '../utils/sheetRefiner.js';

const BASE = {
  brand_name: null, tagline: 'Bienestar', tone: 'cálido', energy: 'calm', background: 'none',
  colors_from_description: false, digital_product: false, product_features: [],
  directions: [{ id: 'soft-organic', font_pair: 0, why: 'cálida' }, { id: 'minimal-swiss', font_pair: 1, why: 'clara' }],
  palette: [
    { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' },
    { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' }, { var: '--brand-muted', hsl: '30 10% 40%' },
  ],
  imagery: 'luz natural', imagery_keywords: ['family', 'home'],
  facts: { address: { street: null, city: null, country: null }, phone: null, whatsapp: null, email: null, hours: null, social: { instagram: null, facebook: null, tiktok: null } },
  composition: {
    protagonist: { kind: 'big_text', why: 'sin fotos' }, signature: null, function: { kind: 'contact_only', area: null }, later: [],
    sections: ['Inicio', 'Cosas', 'Otras', 'Más', 'Contacto'],
  },
};
const MATERIAL = ['Claim: «Bienestar para tu futuro». Esto es lo que de nimos.', 'Tel. 55 1234 5678.', 'Manual diseñado por Buró: hola@somosburo.mx', 'Fase 2A.'].join('\n');
const SHEET_JSON = {
  what: [{ t: 'Aseguradora para familias', o: 'cliente' }],
  facts: [{ t: 'Teléfono 55 1234 5678', o: 'archivo:brief.pdf' }, { t: 'Oficina en Monterrey', o: 'archivo:brief.pdf' }],
  rules: [{ t: 'Una sola página, sin menú', o: 'cliente' }],
  exact: [{ t: 'Bienestar para tu futuro', o: 'archivo:brief.pdf' }],
  structure: [{ section: 'Inicio', lines: [{ t: 'Protege lo que más quieres', o: 'propuesta' }] }, { section: 'Contacto', lines: [{ t: 'Escríbenos', o: 'propuesta' }] }],
  never: [{ t: 'Sin testimonios inventados', o: 'cliente' }],
  pending: [{ t: '¿Cuál es tu horario?' }],
};
const respond = (o: unknown) => new Response(JSON.stringify({ content: [{ text: JSON.stringify(o) }], usage: { input_tokens: 1234, output_tokens: 567 } }), { status: 200 });
const isSheetCall = (b: unknown) => String((b as { system?: string } | undefined)?.system).startsWith('You write the PROJECT SHEET');
const calls = () => vi.mocked(platformService.callForgeChat).mock.calls.map((c) => c[0] as { system: string; model: string; messages: { content: string }[] });
const TEMPLATE = new Map<string, string>([['src/index.css', '@import "tailwindcss";'], ['index.html', '<html><head><title>x</title></head><body></body></html>']]);

beforeEach(() => vi.mocked(platformService.callForgeChat).mockReset());

describe('refineSheet (P2b, la llamada)', () => {
  it('llama a Sonnet con el texto, las respuestas y el material COMPLETO, y el código corrige lo que escribió', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => respond(SHEET_JSON));
    const big = `${MATERIAL}\n${'Servicios y manual. '.repeat(3000)}`;
    const out = await DesignBriefService.refineSheet('Sitio de Priority', { materialNote: big, ownerAnswers: [{ question: '¿Tienes oficina?', answer: 'Sí' }] });
    const call = calls()[0];
    expect(call.model).toBe('claude-sonnet-4-6');
    expect(call.messages[0].content).toContain(big.trim());
    expect(call.messages[0].content).toContain('¿Tienes oficina? → Sí');
    expect(out?.sheet.facts.map((l) => l.t)).toEqual(['Teléfono 55 1234 5678']); // «Monterrey» no está en la entrada
    expect(out?.report.removed.length).toBeGreaterThan(0);
    expect(out?.markdown).toContain('## Ficha del cliente');
  });

  it('si la llamada falla o contesta basura, da null sin lanzar', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => { throw new Error('red caída'); });
    expect(await DesignBriefService.refineSheet('x')).toBeNull();
    vi.mocked(platformService.callForgeChat).mockResolvedValue(new Response(JSON.stringify({ content: [{ text: 'no es json' }] }), { status: 200 }));
    expect(await DesignBriefService.refineSheet('x')).toBeNull();
  });
});

describe('la ficha aprobada manda (P3)', () => {
  const APPROVED = (): ClientSheet => ({
    what: [{ t: 'Aseguradora para familias', o: 'cliente' }], facts: [], rules: [{ t: 'Una sola página, sin menú', o: 'cliente' }],
    exact: [{ t: 'Bienestar para tu futuro', o: 'archivo:brief.pdf' }],
    structure: [{ section: 'Inicio', lines: [{ t: 'Protege lo que más quieres', o: 'cliente' }] }, { section: 'Contacto', lines: [{ t: 'Escríbenos', o: 'cliente' }] }],
    invented: [], never: [], pending: [],
  });

  it('el prompt del brief lleva la ficha; sus secciones reemplazan a las de la IA; la propuesta guarda la ficha', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => respond(BASE));
    const proposal = await DesignBriefService.propose('Sitio de Priority', { sheet: APPROVED() });
    const content = calls()[0].messages[0].content;
    expect(content).toContain('APPROVED PROJECT SHEET');
    expect(content).toContain('Bienestar para tu futuro');
    expect(proposal.brief?.composition?.sections).toEqual(['Inicio', 'Contacto']);
    expect(proposal.brief?.client_sheet?.rules[0].t).toBe('Una sola página, sin menú');
  });

  it('sin ficha el prompt y las secciones son los de siempre', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => respond(BASE));
    const proposal = await DesignBriefService.propose('Sitio de Priority');
    expect(calls()[0].messages[0].content).not.toContain('APPROVED PROJECT SHEET');
    expect(proposal.brief?.composition?.sections).toEqual(BASE.composition.sections);
    expect(proposal.brief?.client_sheet).toBeUndefined();
  });

  it('DESIGN.md recibe «Ficha del cliente» con lo que P1 lee, y sin ficha no hay sección', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => respond(BASE));
    const withSheet = await DesignBriefService.propose('Sitio de Priority', { sheet: APPROVED() });
    const out = await DesignBriefService.applyChoice(TEMPLATE, withSheet, withSheet.options[0]);
    const md = out.get('DESIGN.md')!;
    expect(md).toContain('## Ficha del cliente');
    expect(exactTexts(md)).toEqual(['Bienestar para tu futuro']);
    expect(sheetChrome(md).noHeader).toBe(true);
    expect(clientSheetText(md)).toContain('#### Contacto');
    expect(md).toMatch(/\*\*Sections:\*\* Inicio, Contacto\./);

    const plain = await DesignBriefService.propose('Sitio de Priority');
    const out2 = await DesignBriefService.applyChoice(TEMPLATE, plain, plain.options[0]);
    expect(out2.get('DESIGN.md')).not.toContain('Ficha del cliente');
  });
});
