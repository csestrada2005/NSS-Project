import { describe, it, expect, vi } from 'vitest';

// 6D-Z/Z2 (2026-10-31): cada archivo del paso 2 trae su papel. Lo que Wyrd decide sale de la lectura de visión (línea KIND),
// el logo llega a DESIGN.md y a site.json, y «solo de inspiración» nunca se publica.
vi.mock('./PlatformService', () => ({ platformService: { callForgeChat: vi.fn(), searchImages: vi.fn(async () => []) } }));

import { DesignBriefService, type DesignBrief } from './DesignBriefService';
import { buildDirectionOptions } from '../utils/directionProposal.js';
import { parseClientPhotos } from '../utils/clientPhotos.js';
import { kindFromReading, kindFromName, pngHasAlpha, uploadForMaterial } from '../utils/materialRoles.js';
import { IMAGE_READER_SYSTEM, buildAttachmentsNote } from '../utils/attachmentsNote.js';
import { MAX_MATERIAL_FILES, addMaterial } from '../utils/materialFiles.js';

const TEMPLATE = new Map<string, string>([
  ['src/index.css', '@import "tailwindcss";\n:root {\n}\n'],
  ['index.html', '<html><head><title>x</title></head><body></body></html>'],
]);
const BRIEF: DesignBrief = {
  brand_name: 'Priority', tagline: 'Bienestar para tu futuro', tone: 'cercano', design_direction: 'soft-organic',
  palette: [
    { var: '--brand-bg', hsl: '40 30% 96%' }, { var: '--brand-fg', hsl: '30 20% 10%' },
    { var: '--brand-primary', hsl: '12 70% 48%' }, { var: '--brand-accent', hsl: '160 40% 30%' }, { var: '--brand-muted', hsl: '30 10% 40%' },
  ],
  fonts: { heading: 'x', body: 'y' },
  directions: [{ id: 'soft-organic', font_pair: 0, why: 'cálida' }, { id: 'bold-geometric', font_pair: 1, why: 'directa' }],
  imagery: 'luz natural', imagery_keywords: ['insurance'],
};
const base = (id: string, name: string) => ({ assetId: id, url: `https://x.test/${id}.png`, name, width: 800, height: 400 });

describe('lector: la clase de cada imagen', () => {
  it('«dibujo lineal» da illustration, «fotografía» da foto, lo ambiguo da illustration', () => {
    expect(kindFromReading('A fine line drawing of a house. ALT: casa')).toBe('illustration');
    expect(kindFromReading('Dibujo lineal de una familia. ALT: familia')).toBe('illustration');
    expect(kindFromReading('Una fotografía de una familia en la sala. ALT: familia')).toBe('photo');
    expect(kindFromReading('Algo azul con formas. ALT: forma')).toBe('illustration');
  });
  it('la línea KIND manda sobre las palabras; una clase rara es illustration', () => {
    expect(kindFromReading('A photo-like render.\nKIND: logo\nALT: marca')).toBe('logo');
    expect(kindFromReading('Dibujo.\nKIND: screenshot\nALT: app')).toBe('screenshot');
    expect(kindFromReading('x\nKIND: banana\nALT: y')).toBe('illustration');
    expect(kindFromReading('x\nKIND: photo\nALT: y')).toBe('photo');
  });
  it('sin lectura no hay clase (el papel queda como hoy)', () => {
    expect(kindFromReading('')).toBeNull();
    expect(kindFromReading(undefined)).toBeNull();
    expect(uploadForMaterial(base('a', 'a.png'), undefined, null)).toMatchObject({ roles: [], note: '' });
  });
  it('SVG se decide por el nombre', () => {
    expect(kindFromName('priority-logo.svg')).toBe('logo');
    expect(kindFromName('familia.svg')).toBe('illustration');
  });
  it('el prompt del lector pide la línea KIND antes de ALT', () => {
    const lines = IMAGE_READER_SYSTEM.split('\n');
    const kind = lines.findIndex((l) => l.includes('KIND:'));
    expect(kind).toBeGreaterThan(-1);
    expect(lines[kind + 1]).toContain('ALT:');
  });
  it('PNG con canal alfa (tipo 6) es transparente; sin él, no', () => {
    const png = (type: number) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, type]);
    expect(pngHasAlpha(png(6))).toBe(true);
    expect(pngHasAlpha(png(2))).toBe(false);
    expect(pngHasAlpha(new Uint8Array([1, 2, 3]))).toBe(false);
  });
});

describe('papel elegido por el dueño', () => {
  it('Logo manda sobre la lectura; Otro guarda su nota; Inspiración no se publica', () => {
    expect(uploadForMaterial(base('l', 'l.png'), { role: 'logo' }, 'illustration')).toMatchObject({ roles: ['logo'] });
    expect(uploadForMaterial(base('o', 'o.png'), { role: 'other', note: ' foto del local ' }, 'photo')).toMatchObject({ roles: [], note: 'foto del local' });
    expect(uploadForMaterial(base('i', 'i.png'), { role: 'inspiration' }, 'photo')).toBeNull();
    expect(uploadForMaterial(base('a', 'a.png'), { role: 'auto' }, 'illustration')).toMatchObject({ roles: ['illustration'] });
  });
  it('«solo de inspiración» se lee sin dirección: la construcción no tiene cómo usarla', () => {
    const note = buildAttachmentsNote([{ kind: 'image', public_url: 'https://x.test/i.png', original_name: 'i.png', inspiration: true, text: 'Una pared azul.' }]);
    expect(note).toContain('INSPIRATION ONLY');
    expect(note).not.toContain('https://x.test/i.png');
  });
});

describe('el logo llega a DESIGN.md y a site.json', () => {
  it('un archivo con papel Logo sale con role logo en la tabla y es el logo de site.json', () => {
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    const logo = uploadForMaterial(base('lg', 'priority-logo.png'), { role: 'logo' }, null)!;
    const ill = uploadForMaterial(base('il', 'familia.png'), { role: 'auto' }, 'illustration')!;
    const out = DesignBriefService.scaffoldWith(BRIEF, options[0], [], TEMPLATE, [logo, ill]);
    const photos = parseClientPhotos(out.get('DESIGN.md'));
    expect(photos.find((p) => p.url === logo.url)?.roles).toEqual(['logo']);
    expect(photos.find((p) => p.url === ill.url)?.roles).toEqual(['illustration']);
    expect(JSON.parse(out.get('src/data/site.json')!).logo).toBe(logo.url);
  });
  it('sin papel Logo, site.json queda sin logo como hoy', () => {
    const options = buildDirectionOptions({ palette: BRIEF.palette, aiDirections: BRIEF.directions });
    const out = DesignBriefService.scaffoldWith(BRIEF, options[0], [], TEMPLATE, []);
    expect(JSON.parse(out.get('src/data/site.json')!).logo).toBeNull();
  });
});

describe('tope de archivos del paso 2', () => {
  it('caben 4 PDFs + 6 ilustraciones + 1 logo', () => {
    expect(MAX_MATERIAL_FILES).toBe(12);
    const files = [
      ...Array.from({ length: 4 }, (_, i) => ({ name: `d${i}.pdf`, type: 'application/pdf', size: 100 + i })),
      ...Array.from({ length: 7 }, (_, i) => ({ name: `i${i}.png`, type: 'image/png', size: 200 + i })),
    ];
    const r = addMaterial([], files);
    expect(r.accepted).toHaveLength(11);
    expect(r.rejected).toEqual([]);
    expect(addMaterial(r.accepted, Array.from({ length: 2 }, (_, i) => ({ name: `x${i}.png`, type: 'image/png', size: 900 + i }))).rejected).toHaveLength(1);
  });
});

