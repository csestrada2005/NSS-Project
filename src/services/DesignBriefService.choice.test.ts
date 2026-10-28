import { describe, it, expect, vi, beforeEach } from 'vitest';

// Bloque 2b (2026-10-14): elegir la dirección arma el proyecto sin otra llamada
// a la IA. 2026-10-16: sin brief NO se construye (R-A/R-B quitados): la IA sin
// respuesta pasa por forgeRetry; un brief ilegible se reintenta UNA vez con el
// motivo; si no sale, se detiene (BriefFailedError → "Empezar de nuevo").
vi.mock('./PlatformService', () => ({
  platformService: {
    callForgeChat: vi.fn(),
    searchImages: vi.fn(async () => []),
  },
}));

import { DesignBriefService, BriefFailedError, type DesignBrief } from './DesignBriefService';
import { platformService } from './PlatformService';
import { buildDirectionOptions } from '../utils/directionProposal.js';

const TEMPLATE = new Map<string, string>([
  ['src/index.css', '@import "tailwindcss";\n:root {\n}\n'],
  ['index.html', '<html><head><title>x</title></head><body></body></html>'],
]);

const BRIEF: DesignBrief = {
  brand_name: 'Fisio Norte',
  tagline: 'Vuelve a moverte sin dolor',
  tone: 'cercano',
  design_direction: 'soft-organic',
  palette: [
    { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' },
    { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' },
    { var: '--brand-muted', hsl: '30 10% 40%' },
  ],
  fonts: { heading: 'x', body: 'y' },
  directions: [{ id: 'soft-organic', font_pair: 0, why: 'cálida' }, { id: 'bold-geometric', font_pair: 1, why: 'directa' }],
  imagery: 'luz natural',
  imagery_keywords: ['physiotherapy'],
};

const briefResponse = (brief: unknown) => new Response(JSON.stringify({ content: [{ text: JSON.stringify(brief) }] }), { status: 200 });
const textResponse = (text: string) => new Response(JSON.stringify({ content: [{ text }] }), { status: 200 });

describe('DesignBriefService.applyChoice (2b)', () => {
  beforeEach(() => vi.mocked(platformService.callForgeChat).mockReset());

  it('con brief: elegir la NO recomendada no vuelve a llamar a la IA y fija esa dirección', async () => {
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    const other = options.find((o) => o.id === 'minimal-swiss')!;
    const out = await DesignBriefService.applyChoice(TEMPLATE, { brief: BRIEF, options, pool: [] }, other);
    expect(platformService.callForgeChat).not.toHaveBeenCalled();
    expect(out.get('DESIGN.md')).toContain('- **Art direction:** minimal-swiss@2');
    expect(out.get('DESIGN.md')).toContain('Fisio Norte');
    expect(out.get('src/theme.css')).toContain('--radius-lg: 2px;');
    expect(out.get('src/index.css')!.startsWith("@import './theme.css';")).toBe(true);
    expect(out.get('src/index.css')).not.toContain('--brand-');
    expect(out.get('src/theme.css')).toContain('--brand-primary: 12 70% 48%');
    // La paleta del sitio es la de la miniatura.
    for (const c of other.palette) expect(out.get('src/theme.css')).toContain(`${c.var}: ${c.hsl}`);
  });

  it('propuesta guardada sin brief (espera vieja): se detiene, no arma con colores neutros', async () => {
    const options = buildDirectionOptions({ palette: null });
    await expect(DesignBriefService.applyChoice(TEMPLATE, { brief: null, options, pool: [] }, options[0]))
      .rejects.toBeInstanceOf(BriefFailedError);
    expect(platformService.callForgeChat).not.toHaveBeenCalled();
  });
});

import { applyPaletteHints } from './DesignBriefService';

describe('colores de marca (check de Parkeame, 2026-10-15)', () => {
  const fallbackPalette = [
    { var: '--brand-bg', hsl: '0 0% 100%' }, { var: '--brand-fg', hsl: '0 0% 10%' },
    { var: '--brand-primary', hsl: '221 83% 53%' }, { var: '--brand-accent', hsl: '0 72% 51%' },
    { var: '--brand-muted', hsl: '0 0% 40%' },
  ];
  it('el pedido nombra colores ("verde neón"): la paleta de la base NO los pisa', () => {
    const out = applyPaletteHints({ ...BRIEF, colors_from_description: true }, { fallbackPalette });
    expect(out.palette.find((c) => c.var === '--brand-primary')!.hsl).toBe('12 70% 48%');
  });
  it('ni el usuario ni el pedido dan colores: principal y acento de la base de paletas', () => {
    const out = applyPaletteHints({ ...BRIEF, colors_from_description: false }, { fallbackPalette });
    expect(out.palette.find((c) => c.var === '--brand-primary')!.hsl).toBe('221 83% 53%');
    expect(out.palette.find((c) => c.var === '--brand-accent')!.hsl).toBe('0 72% 51%');
    expect(out.palette.find((c) => c.var === '--brand-bg')!.hsl).toBe('40 30% 96%');
  });
  it('"¿tu marca ya tiene colores?": los dos colores del usuario ganan a todo', () => {
    const out = applyPaletteHints({ ...BRIEF, colors_from_description: false },
      { pinnedPrimaryHsl: '142 100% 50%', pinnedAccentHsl: '0 0% 9%', fallbackPalette });
    expect(out.palette.find((c) => c.var === '--brand-primary')!.hsl).toBe('142 100% 50%');
    expect(out.palette.find((c) => c.var === '--brand-accent')!.hsl).toBe('0 0% 9%');
  });
});

describe('404 con el estilo del sitio (N-C, 2026-10-15)', () => {
  it('el armado escribe la 404 en el idioma del brief, sin IA', async () => {
    const files = new Map([...TEMPLATE, ['src/pages/NotFound.tsx', 'Oops! Page not found']]);
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    vi.mocked(platformService.callForgeChat).mockReset();
    const out = await DesignBriefService.applyChoice(files, { brief: BRIEF, options, pool: [] }, options[0]);
    expect(platformService.callForgeChat).not.toHaveBeenCalled();
    expect(out.get('src/pages/NotFound.tsx')).toContain('Esta página no existe');
    expect(out.get('src/pages/NotFound.tsx')).not.toContain('Oops');
  });
});

describe('fotos del cliente (objetos visuales, 2026-10-15)', () => {
  it('quedan en DESIGN.md con papel y origen; su Portada desplaza a la de banco', async () => {
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    vi.mocked(platformService.callForgeChat).mockReset();
    const pool = [
      { url: 'https://images.unsplash.com/a', description: 'street', author_name: 'A', author_link: '' },
      { url: 'https://images.unsplash.com/b', description: 'car', author_name: 'B', author_link: '' },
    ];
    const uploads = [{ assetId: '1', url: 'https://cdn/hero.jpg', name: 'hero.jpg', width: 2400, height: 1600, roles: ['hero' as const], note: 'portada' }];
    const out = await DesignBriefService.applyChoice(TEMPLATE, { brief: BRIEF, options, pool }, options[0], uploads);
    const md = out.get('DESIGN.md')!;
    expect(md).toContain('| https://cdn/hero.jpg | hero | portada | CLIENTE |');
    expect(md).not.toContain('HERO (exclusive)');
    expect(md).toContain('The CLIENT chose the hero photo');
  });
});

describe('brief sin respaldos (2026-10-16)', () => {
  beforeEach(() => {
    vi.mocked(platformService.callForgeChat).mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('B-1: un 520 y luego un brief bueno → sale bien, sin respaldo', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(platformService.callForgeChat)
        .mockResolvedValueOnce(new Response('<html>520</html>', { status: 520 }) as never)
        .mockResolvedValueOnce(briefResponse(BRIEF) as never);
      const pending = DesignBriefService.generate('Clínica de fisioterapia en Monterrey', { projectName: 'Fisio Norte' });
      await vi.advanceTimersByTimeAsync(10_000);
      const result = await pending;
      expect(result.brief?.brand_name).toBe('Fisio Norte');
      expect(platformService.callForgeChat).toHaveBeenCalledTimes(2);
      const warned = vi.mocked(console.warn).mock.calls.map((c) => String(c[0]));
      expect(warned.some((w) => w.startsWith('[DesignBriefService] brief: reintento 1/3 tras HTTP 520'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('B-2: ilegible una vez → reintento con el motivo → sale bien y dice de qué se recuperó', async () => {
    vi.mocked(platformService.callForgeChat)
      .mockResolvedValueOnce(textResponse('Claro, aquí va: {"brand_name": ') as never)
      .mockResolvedValueOnce(briefResponse(BRIEF) as never);
    const result = await DesignBriefService.generate('Clínica de fisioterapia');
    expect(result.brief).toBeTruthy();
    expect('recoveredFrom' in result && result.recoveredFrom).toBeTruthy();
    const retryMsg = vi.mocked(platformService.callForgeChat).mock.calls[1][0].messages[0].content as string;
    expect(retryMsg).toContain('YOUR PREVIOUS RESPONSE COULD NOT BE USED');
  });

  it('B-2b: ilegible dos veces → falla como unreadable y propose se detiene', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => textResponse('no es json') as never);
    const result = await DesignBriefService.generate('Clínica de fisioterapia');
    expect(result).toMatchObject({ brief: null, failure: { kind: 'unreadable' } });
    expect(platformService.callForgeChat).toHaveBeenCalledTimes(2);
    await expect(DesignBriefService.propose('Clínica de fisioterapia')).rejects.toBeInstanceOf(BriefFailedError);
  });

  it('B-3: la IA rechaza la petición (400) → falla como api, sin reintento de lectura', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValue(
      new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error' } }), { status: 400 }) as never,
    );
    const result = await DesignBriefService.generate('Clínica de fisioterapia');
    expect(result).toMatchObject({ brief: null, failure: { kind: 'api', reason: 'HTTP 400' } });
    expect(platformService.callForgeChat).toHaveBeenCalledTimes(1);
  });
});

describe('K2: el brief no inventa datos del negocio (2026-10-16)', () => {
  beforeEach(() => {
    vi.mocked(platformService.callForgeChat).mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('la IA inventa teléfono, calle y nombre → el candado los quita; nombre del proyecto; site.json sin inventos', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => briefResponse({
      ...BRIEF,
      brand_name: 'Migajas Doradas',
      facts: {
        address: { street: 'Calle Libertad 348', city: 'Guadalajara', country: 'México' },
        phone: '+52 33 1234 5678', email: 'hola@migajas.mx',
        hours: [{ days: 'Lun–Vie', open: '7:00', close: '20:00' }],
      },
    }) as never);
    const result = await DesignBriefService.generate('Una panadería artesanal en Guadalajara', { projectName: 'Pan de Casa' });
    expect(result.brief?.brand_name).toBe('Pan de Casa');
    expect(result.brief?.facts?.phone).toBeNull();
    expect(result.brief?.facts?.address.street).toBeNull();
    expect(result.brief?.facts?.address.city).toBe('Guadalajara');
    expect(result.brief?.facts?.hours).toBeNull();
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    const out = await DesignBriefService.applyChoice(TEMPLATE, { brief: result.brief, options, pool: [] }, options[0]);
    const json = JSON.parse(out.get('src/data/site.json')!);
    expect(json).toMatchObject({ name: 'Pan de Casa', phone: null, email: null, lang: 'es' });
    expect(out.get('src/data/site.ts')).not.toMatch(/1234 5678|Libertad|migajas/i);
    expect(out.get('src/components/SiteFact.tsx')).toContain('[Tu teléfono]');
  });

  it('proyecto con nombre genérico y pedido sin nombre → el nombre queda pendiente', async () => {
    vi.mocked(platformService.callForgeChat).mockImplementation(async () => briefResponse({ ...BRIEF, brand_name: 'Migajas' }) as never);
    const result = await DesignBriefService.generate('Una panadería artesanal', { projectName: 'Prueba 3' });
    expect(result.brief?.brand_name).toBe('');
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    const out = await DesignBriefService.applyChoice(TEMPLATE, { brief: result.brief, options, pool: [] }, options[0]);
    expect(JSON.parse(out.get('src/data/site.json')!).name).toBeNull();
    expect(out.get('DESIGN.md')).toContain('(pending');
  });
});
