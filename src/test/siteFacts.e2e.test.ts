import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeFetch, type FakeFetchControl } from './fakeFetch';
import { AIOrchestrator } from '@/services/AIOrchestrator';
import { setForgeLang } from '@/i18n/forge/lang';
import { buildSiteData, siteDataFiles, parseSiteData, SITE_JSON } from '@/utils/siteData.js';

// K3 (2026-10-17): datos del negocio dichos en el chat, de punta a punta con el
// LLM falso. El clasificador PROPONE; el candado verifica; Wyrd escribe site.json.

let control: FakeFetchControl;
const ARCHITECT = 'software architect for a React + TypeScript + Tailwind web builder';
const systemOf = (b: Record<string, unknown>) =>
  typeof b.system === 'string' ? b.system : Array.isArray(b.system) ? b.system.map((x) => (x as { text?: string }).text ?? '').join('\n') : '';
const planCalls = () => control.forgeBodies.filter((b) => systemOf(b).includes(ARCHITECT));
const logged = (spy: 'log' | 'warn') => (console[spy] as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0]));

const project = () => siteDataFiles(buildSiteData({ name: 'Pan de Casa', tagline: 'Pan de verdad', lang: 'es' }));

describe('datos del negocio desde el chat (e2e)', () => {
  let written: Map<string, string>;
  beforeEach(() => {
    control = installFakeFetch();
    setForgeLang('es');
    written = new Map();
    AIOrchestrator.setFileUpdateCallback((path, content) => { written.set(path, content); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => { control.restore(); vi.restoreAllMocks(); });

  it('K3-3: "mi WhatsApp es 33 1234 5678" → se guarda, se confirma con el valor, sin generación', async () => {
    control.classifierExtra = { facts: { whatsapp: '33 1234 5678' }, facts_only: true };
    const result = await AIOrchestrator.parseUserCommand('mi WhatsApp es 33 1234 5678', project(), null, 'k3-test');
    expect(planCalls()).toHaveLength(0);
    expect(parseSiteData(written.get(SITE_JSON))?.whatsapp).toBe('33 1234 5678');
    expect(written.get('src/data/site.ts')).toContain("whatsapp: \"33 1234 5678\"");
    expect(result.chatResponse).toBe('Listo: guardé tu WhatsApp: 33 1234 5678. Ya aparece en tu sitio. Aún faltan: teléfono, correo, dirección, horario, redes sociales y logo.');
    expect(result.siteSaved).toEqual([{ field: 'whatsapp', value: '33 1234 5678', previous: null, wasNotApplicable: false }]);
    expect(logged('log')).toContain('[Datos] guardado desde el chat: whatsapp');
  }, 15000);

  it('K3-4: "mi teléfono es el de siempre" → la IA propone un número que no está: no se guarda nada', async () => {
    control.classifierExtra = { facts: { phone: '222 123 4567' }, facts_only: true };
    const result = await AIOrchestrator.parseUserCommand('mi teléfono es el de siempre', project(), null, 'k3-test');
    expect(written.size).toBe(0);
    expect(result.siteSaved).toBeUndefined();
    expect(result.chatResponse).toMatch(/^No guardé nada/);
    expect(logged('warn')).toContain('[Datos] propuesto por la IA y NO está en el mensaje (no se guarda): phone');
    expect(planCalls()).toHaveLength(0);
  }, 15000);

  it('datos + un cambio: se guardan primero y la generación sigue', async () => {
    control.classifierExtra = { facts: { email: 'hola@pandecasa.mx' }, facts_only: false };
    const result = await AIOrchestrator.parseUserCommand('mi correo es hola@pandecasa.mx y agrega una sección de panes', project(), null, 'k3-test');
    expect(parseSiteData(written.get(SITE_JSON))?.email).toBe('hola@pandecasa.mx');
    expect(planCalls().length).toBeGreaterThan(0);
    expect(result.siteSaved?.map((s) => s.field)).toEqual(['email']);
  }, 15000);

  it('proyecto viejo (sin site.json): ni se guarda ni se corta el pedido', async () => {
    control.classifierExtra = { facts: { phone: '222 123 4567' }, facts_only: true };
    const result = await AIOrchestrator.parseUserCommand('mi teléfono es 222 123 4567', new Map(), null, 'k3-test');
    expect(written.has(SITE_JSON)).toBe(false);
    expect(result.siteSaved).toBeUndefined();
  }, 15000);
});
