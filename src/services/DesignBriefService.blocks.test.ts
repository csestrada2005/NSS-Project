import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// 6E · E-C: el molde repetido del material llega al proyecto: DESIGN.md lleva el contrato y Wyrd escribe src/data/areas.ts sin IA.
vi.mock('./PlatformService', () => ({ platformService: { callForgeChat: vi.fn(), searchImages: vi.fn(async () => []) } }));

import { DesignBriefService, type DesignBrief } from './DesignBriefService';
import { buildDirectionOptions } from '../utils/directionProposal.js';
import { detectRepeatedBlocks } from '../utils/repeatedBlocks.js';

const fx = (n: string) => fs.readFileSync(path.resolve(__dirname, `../../server/fixtures/priority/${n}.txt`), 'utf8');
const TEMPLATE = new Map<string, string>([
  ['src/index.css', '@import "tailwindcss";\n:root {\n}\n'],
  ['index.html', '<html><head><title>x</title></head><body></body></html>'],
]);

describe('applyChoice con bloques que se repiten (E-C)', () => {
  it('escribe src/data/areas.ts con los textos del material y la sección «Repeating blocks» en DESIGN.md', async () => {
    const blocks = detectRepeatedBlocks([{ name: 'Folleto', text: fx('folleto') }, { name: 'Servicios', text: fx('servicios') }]);
    const brief = {
      brand_name: 'Priority', tagline: 'x', tone: 'cercano', design_direction: 'warm-institutional',
      palette: [{ var: '--brand-bg', hsl: '0 0% 100%' }, { var: '--brand-fg', hsl: '210 40% 10%' }, { var: '--brand-primary', hsl: '202 69% 10%' }, { var: '--brand-accent', hsl: '192 76% 63%' }, { var: '--brand-muted', hsl: '210 20% 55%' }],
      fonts: { heading: 'x', body: 'y' }, directions: [{ id: 'warm-institutional', font_pair: 0, why: 'cálida' }], imagery: 'x', imagery_keywords: ['insurance'],
      repeated_blocks: blocks,
    } as unknown as DesignBrief;
    const options = buildDirectionOptions({ palette: brief.palette, aiDirections: brief.directions });
    const out = await DesignBriefService.applyChoice(TEMPLATE, { brief, options, pool: [] }, options[0],
      [{ assetId: 'a1', url: 'https://x/salud.webp', name: 'salud.webp', width: 800, height: 600, roles: ['illustration'], note: '' }]);
    const data = out.get('src/data/areas.ts')!;
    expect(data).toContain('export const areas: AreasItem[]');
    expect(data).toContain('Poder concentrarte en lo importante');
    expect(data).toContain('"image": "https://x/salud.webp"');
    const md = out.get('DESIGN.md')!;
    expect(md).toContain('## Repeating blocks');
    expect(md).toContain('src/data/areas.ts');
  });

  it('sin bloques no se escribe nada nuevo', async () => {
    const brief = {
      brand_name: 'Pan', tagline: 'x', tone: 'c', design_direction: 'soft-organic',
      palette: [{ var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' }, { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' }, { var: '--brand-muted', hsl: '30 10% 40%' }],
      fonts: { heading: 'x', body: 'y' }, directions: [{ id: 'soft-organic', font_pair: 0, why: 'c' }], imagery: 'x', imagery_keywords: ['bread'],
    } as unknown as DesignBrief;
    const options = buildDirectionOptions({ palette: brief.palette, aiDirections: brief.directions });
    const out = await DesignBriefService.applyChoice(TEMPLATE, { brief, options, pool: [] }, options[0]);
    expect([...out.keys()].some((k) => k.startsWith('src/data/') && k !== 'src/data/site.json' && k !== 'src/data/site.ts' && !k.startsWith('src/data/catalog'))).toBe(false);
    expect(out.get('DESIGN.md')).not.toContain('## Repeating blocks');
  });
});
