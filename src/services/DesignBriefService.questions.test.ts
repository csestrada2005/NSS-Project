import { describe, it, expect, vi, beforeEach } from 'vitest';

// 6D-2 (2026-10-28): preguntas ANTES de proponer los estilos. Fallan en silencio y las respuestas entran al brief y a DESIGN.md.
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
const calls = () => vi.mocked(platformService.callForgeChat).mock.calls.map((c) => c[0] as { system: string; messages: { content: string }[] });
// Con fotos del cliente no sale la pregunta fija de Unsplash (sin ellas sí, ver el último caso de askQuestions).
const WITH_PHOTOS = [{ url: 'https://x/y.jpg' }] as never;
const OWNER = [{ question: QUESTIONS.questions[0].q, answer: 'Solo por encargo' }];

beforeEach(() => vi.mocked(platformService.callForgeChat).mockReset());

describe('askQuestions', () => {
  it('devuelve las preguntas válidas y manda el material leído', async () => {
    mockBoth(() => text(QUESTIONS));
    const out = await DesignBriefService.askQuestions('Panadería en Puebla', { materialNote: 'Claim: Bienestar para tu futuro', photos: WITH_PHOTOS });
    expect(out).toEqual([{ id: 'q1', q: QUESTIONS.questions[0].q, options: QUESTIONS.questions[0].options }]);
    expect(calls().find((b) => isQuestionCall(b))!.messages[0].content).toContain('Claim: Bienestar para tu futuro');
  });

  it('si la llamada falla o contesta basura, da [] sin lanzar', async () => {
    mockBoth(() => { throw new Error('red caída'); });
    expect(await DesignBriefService.askQuestions('Panadería en Puebla', { photos: WITH_PHOTOS })).toEqual([]);
    mockBoth(() => text('no es una lista'));
    expect(await DesignBriefService.askQuestions('Panadería en Puebla', { photos: WITH_PHOTOS })).toEqual([]);
  });
});

describe('pregunta fija de Unsplash', () => {
  it('sin fotos del cliente va al final; con fotos no sale', async () => {
    mockBoth(() => text(QUESTIONS));
    const sin = await DesignBriefService.askQuestions('Panadería en Puebla');
    expect(sin.map((q) => q.id)).toEqual(['q1', 'stock']);
    expect(await DesignBriefService.askQuestions('Panadería en Puebla', { photos: WITH_PHOTOS })).toHaveLength(1);
  });

  it('«No» no busca nada en el banco; «Sí» sí', async () => {
    mockBoth(() => text(QUESTIONS));
    vi.mocked(platformService.searchImages).mockClear();
    const no = [{ question: 'Para el desarrollo, ¿quieres usar fotos de Unsplash?', answer: 'No, sin fotos de banco', stock: true as const }];
    const proposal = await DesignBriefService.propose('Panadería en Puebla', { ownerAnswers: no });
    expect(platformService.searchImages).not.toHaveBeenCalled();
    expect(proposal.pool).toEqual([]);
    await DesignBriefService.propose('Panadería en Puebla', { ownerAnswers: [{ ...no[0], answer: 'Sí, usar fotos de Unsplash' }] });
    expect(platformService.searchImages).toHaveBeenCalledTimes(1);
  });
});

describe('las respuestas cambian la propuesta', () => {
  it('propose NO pregunta; con respuestas, el prompt del brief las lleva y la propuesta las guarda', async () => {
    mockBoth(() => text(QUESTIONS));
    const proposal = await DesignBriefService.propose('Panadería en Puebla', { ownerAnswers: OWNER });
    expect(calls().some((b) => isQuestionCall(b))).toBe(false);
    const brief = calls().find((b) => !isQuestionCall(b))!;
    expect(brief.system).toContain('The OWNER ANSWERED these questions');
    expect(brief.system).toContain('→ Solo por encargo');
    expect(proposal.answers).toEqual(OWNER);
  });

  it('sin respuestas el prompt del brief no cambia y la propuesta no trae answers', async () => {
    mockBoth(() => text(QUESTIONS));
    const proposal = await DesignBriefService.propose('Panadería en Puebla');
    expect(calls().find((b) => !isQuestionCall(b))!.system).not.toContain('OWNER ANSWERED');
    expect(proposal.answers).toBeUndefined();
  });
});

describe('las respuestas llegan a DESIGN.md', () => {
  const TEMPLATE = new Map<string, string>([['src/index.css', '@import "tailwindcss";'], ['index.html', '<html><head><title>x</title></head><body></body></html>']]);

  it('quedan en «User overrides»; sin respuestas todo sigue como antes', async () => {
    mockBoth(() => text(QUESTIONS));
    const withAnswers = await DesignBriefService.propose('Panadería en Puebla', { ownerAnswers: OWNER });
    const md = (await DesignBriefService.applyChoice(TEMPLATE, withAnswers, withAnswers.options[0])).get('DESIGN.md')!;
    expect(md).toContain(`- Owner answer — ${QUESTIONS.questions[0].q} → Solo por encargo`);
    expect(md).not.toContain('(none yet)');
    const plain = await DesignBriefService.propose('Panadería en Puebla');
    const md2 = (await DesignBriefService.applyChoice(TEMPLATE, plain, plain.options[0])).get('DESIGN.md')!;
    expect(md2).not.toContain('Owner answer');
    expect(md2).toContain('(none yet)');
  });
});
