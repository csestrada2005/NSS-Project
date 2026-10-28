import { describe, it, expect, vi, beforeEach } from 'vitest';

// 6D-2 (2026-10-28): preguntas antes de generar. Salen con la propuesta, fallan en silencio y las respuestas llegan a DESIGN.md.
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

const BRIEF = {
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
const QUESTIONS = { questions: [{ q: '¿Vendes solo en tienda o también por encargo?', options: ['Solo en tienda', 'También por encargo', 'Solo por encargo'] }] };
const text = (obj: unknown) => new Response(JSON.stringify({ content: [{ text: JSON.stringify(obj) }] }), { status: 200 });
const isQuestionCall = (b: unknown) => String((b as { system?: string } | undefined)?.system).startsWith('You help a web builder');
const mockBoth = (questions: () => Response | Promise<Response>) =>
  vi.mocked(platformService.callForgeChat).mockImplementation(async (b) => (isQuestionCall(b) ? questions() : text(BRIEF)));

beforeEach(() => vi.mocked(platformService.callForgeChat).mockReset());

describe('propose + preguntas', () => {
  it('la propuesta trae las preguntas válidas, junto al brief', async () => {
    mockBoth(() => text(QUESTIONS));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    expect(proposal.questions).toEqual([{ id: 'q1', q: QUESTIONS.questions[0].q, options: QUESTIONS.questions[0].options }]);
    expect(proposal.brief).not.toBeNull();
  });

  it('si la llamada de preguntas falla, la propuesta sale igual y sin preguntas', async () => {
    mockBoth(() => { throw new Error('red caída'); });
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    expect(proposal.questions).toEqual([]);
    expect(proposal.brief).not.toBeNull();
  });

  it('el material leído viaja a la llamada de preguntas', async () => {
    mockBoth(() => text({ questions: [] }));
    await DesignBriefService.propose('Seguros en Puebla', { materialNote: 'Claim: Bienestar para tu futuro' });
    const call = vi.mocked(platformService.callForgeChat).mock.calls.map((c) => c[0] as { system: string; messages: { content: string }[] }).find(isQuestionCall)!;
    expect(call.messages[0].content).toContain('Claim: Bienestar para tu futuro');
  });
});

describe('las respuestas llegan a DESIGN.md', () => {
  const TEMPLATE = new Map<string, string>([['src/index.css', '@import "tailwindcss";\n'], ['index.html', '<html><head><title>x</title></head><body></body></html>']]);

  it('quedan en «User overrides»; sin respuestas todo sigue como antes', async () => {
    mockBoth(() => text(QUESTIONS));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    const withAnswers = await DesignBriefService.applyChoice(TEMPLATE, proposal, proposal.options[0], [], ['Mi propia respuesta']);
    expect(withAnswers.get('DESIGN.md')).toContain(`- Owner answer — ${QUESTIONS.questions[0].q} → Mi propia respuesta`);
    expect(withAnswers.get('DESIGN.md')).not.toContain('(none yet)');
    const without = await DesignBriefService.applyChoice(TEMPLATE, proposal, proposal.options[0]);
    expect(without.get('DESIGN.md')).not.toContain('Owner answer');
    expect(without.get('DESIGN.md')).toContain('(none yet)');
  });
});
