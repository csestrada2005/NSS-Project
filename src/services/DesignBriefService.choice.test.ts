import { describe, it, expect, vi, beforeEach } from 'vitest';

// Bloque 2b (2026-10-14): elegir la dirección arma el proyecto sin otra llamada
// a la IA; con el brief caído, un reintento con la dirección fija (R-A) y, si
// vuelve a caer, la dirección con colores neutros (R-B).
vi.mock('./PlatformService', () => ({
  platformService: {
    callForgeChat: vi.fn(),
    searchImages: vi.fn(async () => []),
  },
}));

import { DesignBriefService, type DesignBrief } from './DesignBriefService';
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

const briefResponse = (brief: unknown) => ({ json: async () => ({ content: [{ text: JSON.stringify(brief) }] }) });

describe('DesignBriefService.applyChoice (2b)', () => {
  beforeEach(() => vi.mocked(platformService.callForgeChat).mockReset());

  it('con brief: elegir la NO recomendada no vuelve a llamar a la IA y fija esa dirección', async () => {
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    const other = options.find((o) => o.id === 'minimal-swiss')!;
    const out = await DesignBriefService.applyChoice('p', TEMPLATE, { brief: BRIEF, options, pool: [] }, other);
    expect(platformService.callForgeChat).not.toHaveBeenCalled();
    expect(out.get('DESIGN.md')).toContain('- **Art direction:** minimal-swiss@1');
    expect(out.get('DESIGN.md')).toContain('Fisio Norte');
    expect(out.get('src/theme.css')).toContain('--radius-lg: 2px;');
    expect(out.get('src/index.css')!.startsWith("@import './theme.css';")).toBe(true);
    expect(out.get('src/index.css')).not.toContain('--brand-');
    expect(out.get('src/theme.css')).toContain('--brand-primary: 12 70% 48%');
    // La paleta del sitio es la de la miniatura.
    for (const c of other.palette) expect(out.get('src/theme.css')).toContain(`${c.var}: ${c.hsl}`);
  });

  it('brief caído (R-A): un reintento con la dirección fija; avisa a la pantalla', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValueOnce(briefResponse({
      ...BRIEF, directions: [{ id: 'dark-cinematic', font_pair: 0, why: 'x' }], fonts: undefined,
    }) as never);
    const options = buildDirectionOptions({ palette: null });
    const cin = options.find((o) => o.id === 'dark-cinematic')!;
    const onRetry = vi.fn();
    const out = await DesignBriefService.applyChoice('p', TEMPLATE, { brief: null, options, pool: [] }, { ...cin, fontPair: 1 }, undefined, onRetry);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(platformService.callForgeChat).toHaveBeenCalledTimes(1);
    const system = vi.mocked(platformService.callForgeChat).mock.calls[0][0].system as string;
    expect(system).toContain('ALREADY CHOSEN by the user: "dark-cinematic"');
    const md = out.get('DESIGN.md')!;
    expect(md).toContain('- **Art direction:** dark-cinematic@1');
    expect(md).toContain('Big Shoulders Display'); // la pareja de la miniatura (1), no la del reintento
    expect(out.get('src/theme.css')).toContain('--brand-primary: 12 70% 48%'); // ahora con la marca
  });

  it('brief caído dos veces (R-B): la dirección elegida con colores neutros; no truena', async () => {
    vi.mocked(platformService.callForgeChat).mockResolvedValueOnce({ json: async () => ({ error: 'boom' }) } as never);
    const options = buildDirectionOptions({ palette: null });
    const geo = options.find((o) => o.id === 'bold-geometric')!;
    const out = await DesignBriefService.applyChoice('p', TEMPLATE, { brief: null, options, pool: [] }, geo, undefined, () => {});
    expect(out.get('DESIGN.md')).toContain('- **Art direction:** bold-geometric@1');
    expect(out.get('src/theme.css')).toContain('design-direction:theme:start');
    expect(out.get('src/data/site.ts')).toBeTruthy();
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
    const out = await DesignBriefService.applyChoice('p', files, { brief: BRIEF, options, pool: [] }, options[0]);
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
    const out = await DesignBriefService.applyChoice('p', TEMPLATE, { brief: BRIEF, options, pool }, options[0], undefined, undefined, uploads);
    const md = out.get('DESIGN.md')!;
    expect(md).toContain('| https://cdn/hero.jpg | hero | portada | CLIENTE |');
    expect(md).not.toContain('HERO (exclusive)');
    expect(md).toContain('The CLIENT chose the hero photo');
  });
});
