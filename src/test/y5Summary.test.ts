import { describe, it, expect, beforeEach } from 'vitest';
import { setForgeLang } from '@/i18n/forge/lang';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildGenerationSummary } from '@/utils/generationSummary';
import { mountOrphanSections } from '../utils/indexMount.js';

// 6E-F · Y5: «Proyecto generado: N secciones» cuenta las que quedaron montadas, no las creadas. Archivos reales del zip de la 3.ª generación.
const GEN3 = join(process.cwd(), 'server', 'fixtures', 'priority', 'gen3') + '/';
const read = (n: string) => readFileSync(GEN3 + n, 'utf8');

describe('Y5 · conteo de secciones montadas', () => {
  beforeEach(() => setForgeLang('es'));
  const sections = readdirSync(GEN3).filter((n) => n.endsWith('Section.tsx'));
  const paths = sections.map((n) => `src/components/sections/${n}`);
  const files = new Map<string, string>([['src/pages/Index.tsx', read('Index.tsx')], ['src/App.tsx', read('App.tsx')]]);
  for (const n of sections) files.set(`src/components/sections/${n}`, read(n));

  it('5 secciones creadas y ninguna montada: no se dice «5 secciones»', () => {
    expect(buildGenerationSummary(paths, files)).toBeNull();
    // sin mapa de archivos se cuenta como siempre (compatibilidad)
    expect(buildGenerationSummary(paths)).toBe('Proyecto generado: 5 secciones.');
  });

  it('con Index armado por Wyrd, las 5 quedan montadas y se cuentan', () => {
    const steps = paths.map((p, i) => ({ order: i + 1, action: 'create', file_path: p, requires_steps: [] as number[] }));
    const mounted = mountOrphanSections({ steps, files });
    expect(buildGenerationSummary(paths, mounted!.files)).toBe('Proyecto generado: 5 secciones.');
  });

  it('solo una montada: cuenta 1', () => {
    const one = new Map(files).set('src/pages/Index.tsx', "import HeroSection from '@/components/sections/HeroSection';\nexport default function Index() { return <HeroSection />; }\n");
    expect(buildGenerationSummary(paths, one)).toBe('Proyecto generado: 1 sección.');
  });
});
