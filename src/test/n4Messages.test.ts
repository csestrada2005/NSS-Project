import { describe, it, expect, beforeEach } from 'vitest';
import { setForgeLang, t, tn } from '@/i18n/forge/lang';
import { doneChangedMessage } from '../utils/changedNames';
import { buildGenerationSummary } from '../utils/generationSummary';
import { pendingFieldsList } from '../utils/siteFactsText';

// N4 (2026-10-31, notas 5 y 6 de Samuel): el chat dice qué cambió en cada archivo, y el cierre de la primera generación es corto.
beforeEach(() => setForgeLang('es'));

const step = (file_path: string, summary?: string) => ({ file_path, summary });

describe('nota 6 · «Cambié N archivos» dice qué se hizo', () => {
  it('lista una frase por archivo', () => {
    const msg = doneChangedMessage(
      ['src/components/sections/HeroSection.tsx', 'src/components/layout/Footer.tsx'],
      [step('src/components/sections/HeroSection.tsx', 'Cambia el título y el botón principal.'), step('src/components/layout/Footer.tsx', 'Agrega el teléfono y la dirección')],
      tn, t,
    );
    expect(msg).toBe('Listo. Cambié 2 archivos:\n- HeroSection: Cambia el título y el botón principal\n- Footer: Agrega el teléfono y la dirección');
  });

  it('un archivo sin frase sale solo con su nombre', () => {
    const msg = doneChangedMessage(['src/a/HeroSection.tsx', 'src/a/Extra.tsx'], [step('src/a/HeroSection.tsx', 'Cambia el título')], tn, t);
    expect(msg).toBe('Listo. Cambié 2 archivos:\n- HeroSection: Cambia el título\n- Extra');
  });

  it('más de 6 archivos: los 6 primeros y «…y N más»', () => {
    const paths = Array.from({ length: 8 }, (_, i) => `src/components/sections/S${i}.tsx`);
    const msg = doneChangedMessage(paths, paths.map((p, i) => step(p, `Frase ${i}`)), tn, t);
    const lines = msg.split('\n');
    expect(lines[0]).toBe('Listo. Cambié 8 archivos:');
    expect(lines).toHaveLength(1 + 6 + 1);
    expect(lines.at(-1)).toBe('- …y 2 más');
  });

  it('sin ninguna frase (reparaciones, sin plan) queda el mensaje de siempre', () => {
    expect(doneChangedMessage(['src/a/HeroSection.tsx'], undefined, tn, t)).toBe('Listo. Cambié 1 archivo: HeroSection');
    expect(doneChangedMessage(['src/a/HeroSection.tsx', 'src/a/Footer.tsx'], [step('src/a/Other.tsx', 'x')], tn, t)).toBe('Listo. Cambié 2 archivos: HeroSection, Footer');
  });

  it('en inglés', () => {
    setForgeLang('en');
    const msg = doneChangedMessage(['src/a/HeroSection.tsx'], [step('src/a/HeroSection.tsx', 'Changes the headline')], tn, t);
    expect(msg).toBe('Done. I changed 1 file:\n- HeroSection: Changes the headline');
  });
});

describe('nota 5 · el cierre de la primera generación es corto', () => {
  const FILES = [
    'src/components/sections/HeroSection.tsx', 'src/components/sections/ServiciosSection.tsx', 'src/components/sections/SobreNosotrosSection.tsx',
    'src/components/sections/ContactoSection.tsx', 'src/pages/Index.tsx', 'src/pages/Reservar.tsx', 'src/pages/MisReservas.tsx',
    'src/pages/AdminClientas.tsx', 'src/pages/Reservas.tsx',
  ];

  it('el resumen son solo los conteos', () => {
    expect(buildGenerationSummary(FILES)).toBe('Proyecto generado: 4 secciones y 4 páginas.');
    expect(buildGenerationSummary(['src/components/sections/HeroSection.tsx'])).toBe('Proyecto generado: 1 sección.');
    expect(buildGenerationSummary(['DESIGN.md'])).toBeNull();
  });

  it('el ejemplo de reservas del check cabe en 6 líneas y menos de la mitad del largo de antes', () => {
    const bullets = [
      t('content.examples.story'),
      t('products.savedAsSaid'),
      t('modules.accountsReady'),
      t('panels.both', { admin: 'Reservas', client: 'Mis reservas' }),
      t('adminPanel.removed', { names: 'AdminReservas' }),
      tn('facts.pendingAfterBuild', 7, { list: pendingFieldsList(['phone', 'whatsapp', 'email', 'address', 'hours', 'social', 'logo']) }),
    ];
    const message = [buildGenerationSummary(FILES), ...bullets.map((b) => `- ${b}`), t('products.offerDescriptions')].join('\n');
    expect(message.split('\n').length).toBeLessThanOrEqual(8);
    expect(message.length).toBeLessThan(750); // antes: cerca de 1,500
    expect(message).not.toMatch(/mientras no estén canceladas|sustituyó la de Wyrd|HeroSection, ServiciosSection|Entra desde/);
    expect(message).toContain('Ajustes → Base de datos → Roles');
    expect(message).toContain('Datos del negocio');
    expect(message).toContain('¿Quieres que te escriba descripciones');
  });
});
