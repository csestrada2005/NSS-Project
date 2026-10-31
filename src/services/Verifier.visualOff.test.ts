import { describe, it, expect, vi } from 'vitest';

// N3 (2026-10-31): la revisión visual está apagada: no mide, no repara, y los tres sitios que la llaman reciben «sin informe».
const { measure, available } = vi.hoisted(() => ({ measure: vi.fn(), available: vi.fn(() => true) }));
vi.mock('./PlatformService', () => ({ platformService: { callForgeChat: vi.fn(), searchImages: vi.fn(async () => []) } }));
vi.mock('./VisualReview', () => ({ VisualReview: { available, measure } }));

import { Verifier, VISUAL_REVIEW_ENABLED } from './Verifier';

describe('Verifier.reviewVisual apagada', () => {
  it('con la bandera en false devuelve los mismos archivos y ningún informe, sin pintar la página', async () => {
    expect(VISUAL_REVIEW_ENABLED).toBe(false);
    const files = new Map([['src/components/sections/HeroSection.tsx', 'export default function Hero(){ return <section/>; }']]);
    const out = await Verifier.reviewVisual(files, files, ['src/components/sections/HeroSection.tsx']);
    expect(out.files).toBe(files);
    expect(out.report).toBeNull();
    expect(measure).not.toHaveBeenCalled();
  });
});
