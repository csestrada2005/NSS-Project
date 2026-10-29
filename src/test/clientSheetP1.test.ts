import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeFetch, type FakeFetchControl } from './fakeFetch';
import { Architect } from '@/services/Architect';
import type { Intent } from '@/services/IntentClassifier';
import { sheetChrome, exactTexts, exactTextsNote, chromePathsSkipped, clientSheetText } from '@/utils/clientSheet.js';
import { missingRequiredPaths } from '@/utils/planGuard.js';

// 6D-P/P1 (2026-10-29): «la ficha manda». Sin generar: el LLM es el falso y se lee el prompt del Architect.

const ARCHITECT = 'software architect for a React + TypeScript + Tailwind web builder';
const systemOf = (b: Record<string, unknown>) =>
  typeof b.system === 'string' ? b.system : Array.isArray(b.system) ? b.system.map((x) => (x as { text?: string }).text ?? '').join('\n') : '';

const INTENT: Intent = { type: 'new_feature', affected_files: [], needs_new_files: true, risk: 'low', reasoning: '' };

// El texto de las reglas de menú y pie TAL COMO está hoy (HEAD antes de P1). Si cambia sin ficha, este test falla.
const TODAY = {
  header: '- Your plan MUST include a step with action "modify" on src/components/layout/Header.tsx that makes the navbar reflect: (1) the brand name from the design brief, (2) nav links whose anchors/routes point ONLY to sections this same plan creates (respect the navigation contract), and (3) the primary CTA. This step is REQUIRED, not optional.',
  footer: '- Your plan MUST ALSO include a SEPARATE step with action "modify" on src/components/layout/Footer.tsx that reflects: (1) the brand name and tagline (<SiteFact field="name" /> / "tagline"), (2) the SAME anchors/links as this plan\'s navigation contract (the footer nav must resolve to sections this plan creates, exactly like the header), and (3) the contact data (address, phone, email, business hours, social) with <SiteFact> — NEVER as literals. This step is REQUIRED, not optional.',
  fold: '- Do NOT fold Header or Footer changes into another step\'s description — layout components get their own steps with their own file_path; a mention inside another step\'s description does not write the file.',
  always: '- The Header and Footer steps are ALWAYS required in initial builds and must never be consolidated away.',
};

// Ficha tipo JJLL: una sola pantalla, sin menú.
const sheet = (rules: string, exact = '- «Bienestar para tu futuro»\n- ¿Qué necesitas proteger, revisar o construir?') =>
  `## Ficha del cliente\n\n### Qué es\nUna aseguradora.\n\n### Reglas obligatorias\n${rules}\n\n### Textos exactos\n${exact}\n\n### No hacer\n- Sin testimonios inventados.\n`;
const DESIGN = '## Brand\nPriority\n\n';
const JJLL = DESIGN + sheet('1. Una sola página, sin menú.\n2. El pie lleva el contacto.');

let control: FakeFetchControl;
const architectSystem = async (designContext: string, isInitialBuild = true) => {
  const before = control.forgeBodies.length;
  await Architect.plan('Haz el sitio', '', INTENT, designContext, '', '', isInitialBuild);
  const calls = control.forgeBodies.slice(before).filter((b) => systemOf(b).includes(ARCHITECT));
  expect(calls.length).toBeGreaterThan(0);
  return systemOf(calls[0]);
};

describe('P1: la ficha manda', () => {
  beforeEach(() => {
    control = installFakeFetch();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { control.restore(); vi.restoreAllMocks(); });

  it('sin ficha: las reglas de menú y pie son las de hoy, palabra por palabra', async () => {
    const sys = await architectSystem(DESIGN);
    for (const line of Object.values(TODAY)) expect(sys).toContain(line);
    expect(sys).not.toContain('NO menu');
    expect(sys).not.toContain('NO footer');
  });

  it('sin ficha, una ficha que no habla de menú o pie deja el prompt idéntico', async () => {
    const withSheet = await architectSystem(DESIGN + sheet('1. Hablar en tono cercano.'));
    for (const line of Object.values(TODAY)) expect(withSheet).toContain(line);
    expect(withSheet).not.toContain('NO menu');
    expect(withSheet).not.toContain('NO footer');
  });

  it('ficha tipo JJLL «sin menú»: la obligación del menú desaparece y la del pie sigue', async () => {
    const sys = await architectSystem(JJLL);
    expect(sys).not.toContain(TODAY.header);
    expect(sys).not.toContain(TODAY.always);
    expect(sys).toContain('NO menu');
    expect(sys).toContain(TODAY.footer);
    expect(sys).toContain('Footer.tsx');
  });

  it('«sin pie» quita la obligación del pie y deja la del menú', async () => {
    const sys = await architectSystem(DESIGN + sheet('1. Sin pie de página.'));
    expect(sys).toContain(TODAY.header);
    expect(sys).not.toContain(TODAY.footer);
    expect(sys).toContain('NO footer');
  });

  it('fuera del primer build las reglas no aparecen (con o sin ficha)', async () => {
    expect(await architectSystem(JJLL, false)).not.toContain('INITIAL-BUILD LAYOUT RULE');
  });
});

describe('P1: lectura de la ficha', () => {
  it('sin ficha no dispensa nada ni trae textos', () => {
    expect(sheetChrome(DESIGN)).toEqual({ present: false, noHeader: false, noFooter: false });
    expect(chromePathsSkipped(DESIGN)).toEqual([]);
    expect(exactTextsNote(DESIGN)).toBe('');
    expect(exactTexts('')).toEqual([]);
    expect(clientSheetText(undefined)).toBe('');
  });

  it('«sin menú» solo cuenta en Reglas obligatorias o No hacer, no en un texto del sitio', () => {
    expect(sheetChrome(JJLL)).toEqual({ present: true, noHeader: true, noFooter: false });
    const mention = DESIGN + sheet('1. Tono cercano.', '- Entra sin menú ni vueltas');
    expect(sheetChrome(mention).noHeader).toBe(false);
    expect(sheetChrome(DESIGN + sheet('1. Tono cercano.').replace('Sin testimonios inventados.', 'Sin menú.')).noHeader).toBe(true);
    expect(sheetChrome(DESIGN + sheet('1. Whole page with no menu.')).noHeader).toBe(true);
  });

  it('el guard del plan no pide el Header cuando la ficha lo dispensa, y lo sigue pidiendo si no', () => {
    const plan = [{ file_path: 'src/components/layout/Footer.tsx' }, { file_path: 'src/pages/Index.tsx' }];
    expect(missingRequiredPaths(plan)).toEqual(['src/components/layout/Header.tsx']);
    expect(missingRequiredPaths(plan, chromePathsSkipped(JJLL))).toEqual([]);
    expect(missingRequiredPaths(plan, chromePathsSkipped(DESIGN))).toEqual(['src/components/layout/Header.tsx']);
  });

  it('los textos exactos llegan como «no reescribir», uno por línea, y solo con ficha', () => {
    expect(exactTexts(JJLL)).toEqual(['«Bienestar para tu futuro»', '¿Qué necesitas proteger, revisar o construir?']);
    const note = exactTextsNote(JJLL);
    expect(note).toContain('never reword');
    expect(note).toContain('- «Bienestar para tu futuro»');
  });
});
