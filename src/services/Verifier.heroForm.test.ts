import { describe, it, expect, vi, beforeEach } from 'vitest';

// 6D-4b-1: si la reparación de la portada no queda, DESIGN.md se corrige cuando lo construido es otra forma PERMITIDA; si no, se avisa.
vi.mock('./PlatformService', () => ({
  platformService: {
    callForgeChat: vi.fn(async () => { throw new Error('sin red en la prueba'); }),
    searchImages: vi.fn(async () => []),
  },
}));

import { Verifier } from './Verifier';
import { compositionMarkdown, parseComposition } from '../utils/briefComposition.js';
import { heroFormLine, parseHeroForm } from '../utils/heroForms.js';

const HERO = 'src/components/sections/HeroSection.tsx';
const textHero = 'export default function Hero(){ return (<section><h1>Pan</h1><a className="bg-primary px-6 py-3">Pedir</a></section>); }';
const fullBleedHero = 'export default function Hero(){ return (<section className="relative"><BrandPhoto src="a" className="absolute inset-0 object-cover" /><h1>Pan</h1></section>); }';
const design = (protagonist: string, form: string) => `# Design Brief\n- **Art direction:** editorial-serif@1\n${compositionMarkdown(parseComposition({
  protagonist: { kind: protagonist, why: 'x' }, signature: null, function: { kind: 'contact_only', area: null }, later: [], sections: [],
}), heroFormLine(form))}`;

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));

describe('repairDirection · forma de portada', () => {
  it('construyó otra forma permitida (big_text en vez de color_block): DESIGN.md se corrige y no queda aviso', async () => {
    const files = new Map([['DESIGN.md', design('big_text', 'color_block')], [HERO, textHero]]);
    const { files: out, report } = await Verifier.repairDirection(files, new Map(files), [HERO]);
    expect(parseHeroForm(out.get('DESIGN.md'))).toBe('big_text');
    expect(report?.heroMismatch).toBeUndefined();
  });

  it('construyó una forma NO permitida (ancho completo sin fotos): DESIGN.md no se toca y se avisa', async () => {
    const files = new Map([['DESIGN.md', design('big_text', 'color_block')], [HERO, fullBleedHero]]);
    const { files: out, report } = await Verifier.repairDirection(files, new Map(files), [HERO]);
    expect(parseHeroForm(out.get('DESIGN.md'))).toBe('color_block');
    expect(report?.heroMismatch).toEqual({ expected: 'color_block', detected: 'full_bleed' });
  });
});

// 4b-2b: si la reparación de una sección no queda, se queda la forma construida; no se repite ni se bloquea nada.
describe('repairDirection · forma de sección', () => {
  it('la marca no coincide y la reparación no queda: los archivos no cambian y el reporte no cuenta la forma como pendiente', async () => {
    const S = 'src/components/sections/Steps.tsx';
    const files = new Map([
      ['DESIGN.md', '# x\n- **Art direction:** editorial-serif@2\n'],
      [S, '/* form: table */\nexport default function S(){ return (<section>x</section>); }'],
    ]);
    const { files: out, report } = await Verifier.repairDirection(files, new Map(files), [S], undefined, '', '', { [S]: 'steps_inline' });
    expect(out.get(S)).toBe(files.get(S));
    expect(report?.found['section-form']).toBe(1);
    expect(report?.remaining['section-form']).toBeUndefined();
  });
});
