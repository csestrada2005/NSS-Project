import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installFakeFetch, type FakeFetchControl } from './fakeFetch';
import { AIOrchestrator } from '@/services/AIOrchestrator';
import { setForgeLang } from '@/i18n/forge/lang';
import { buildSiteData, siteDataFiles, parseSiteData, SITE_JSON, type SiteData } from '@/utils/siteData.js';
import { CART_TSX_PATH, CHECKOUT_PATH } from '@/utils/cart.js';

// K5 (2026-10-18): carrito por WhatsApp, variantes y envío, de punta a punta con el LLM falso.

let control: FakeFetchControl;
const ARCHITECT = 'software architect for a React + TypeScript + Tailwind web builder';
const systemOf = (b: Record<string, unknown>) =>
  typeof b.system === 'string' ? b.system : Array.isArray(b.system) ? b.system.map((x) => (x as { text?: string }).text ?? '').join('\n') : '';
const planCalls = () => control.forgeBodies.filter((b) => systemOf(b).includes(ARCHITECT));

const project = (extra: Partial<SiteData> = {}) =>
  siteDataFiles({ ...buildSiteData({ name: 'Pan de Casa', tagline: 'Pan de verdad', lang: 'es' }), ...extra } as SiteData);

describe('K5: carrito por WhatsApp (e2e)', () => {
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

  it('primer pedido: variantes y envío que dijo el usuario se guardan; al final, la pregunta del carrito', async () => {
    control.classifierExtra = {
      products: [{ op: 'add', name: 'Conchas', price: '$15', variants: [{ name: 'Vainilla' }, { name: 'Chocolate' }] }],
      facts: { shipping: { cost: 0 } },
      facts_only: false,
    };
    const result = await AIOrchestrator.parseUserCommand(
      'Haz el sitio de mi panadería. Vendemos conchas de vainilla y chocolate a $15, envío gratis en Puebla', project(), null, 'k5-test');
    const data = parseSiteData(written.get(SITE_JSON));
    expect(data?.products?.[0]).toMatchObject({ name: 'Conchas', price: 15, variants: [{ name: 'Vainilla', price: null }, { name: 'Chocolate', price: null }] });
    expect(data?.shipping).toEqual({ cost: 0, freeFrom: null });
    expect(written.get('src/data/catalog.ts')).toContain('= {"cost":0,"freeFrom":null};');
    expect(planCalls().length).toBeGreaterThan(0);
    // La pregunta del carrito: en el texto, sin botón, y site.json la recuerda.
    expect(result.offer).toMatchObject({ typed: true, action: 'Sí, agrega el carrito para recibir pedidos por WhatsApp' });
    expect(result.notice).toContain('¿Tus clientes te hacen pedidos por WhatsApp?');
    expect(data?.cart).toBe('offered');
  }, 20000);

  it('envío por chat en España: el monto va con €, nunca con "$"', async () => {
    control.classifierExtra = { facts: { shipping: { cost: '4,50', free_from: '30' } }, facts_only: true };
    const result = await AIOrchestrator.parseUserCommand('el envío cuesta 4,50 y es gratis desde 30 euros',
      project({ address: { street: null, city: 'Madrid', country: 'España' } }), null, 'k5-test');
    expect(parseSiteData(written.get(SITE_JSON))?.shipping).toEqual({ cost: 4.5, freeFrom: 30 });
    expect(result.chatResponse).toContain('tu envío: €4,50, gratis desde €30');
    expect(result.chatResponse).not.toContain('$');
    expect(planCalls()).toHaveLength(0);
  }, 20000);

  it('"sí" a la pregunta: Wyrd instala Cart.tsx + checkout.ts, "pedidos" queda con evidencia, sin base ni cobro', async () => {
    control.classifierExtra = {
      facts: null, facts_only: false,
      infra: [{ kind: 'payments', quote: 'el carrito para recibir pedidos por WhatsApp' }, { kind: 'data', quote: 'recibir pedidos por WhatsApp' }],
    };
    const files = project({ products: [{ id: 'concha', name: 'Concha', description: null, price: 15, category: null, photo: null }], cart: 'offered' });
    await AIOrchestrator.parseUserCommand('Sí, agrega el carrito para recibir pedidos por WhatsApp', files, null, 'k5-test');
    const data = parseSiteData(written.get(SITE_JSON));
    expect(data?.cart).toBe('yes');
    expect(data?.stated).toContain('orders');
    expect(written.has(CART_TSX_PATH) && written.has(CHECKOUT_PATH)).toBe(true);
    const plan = planCalls();
    expect(plan.length).toBeGreaterThan(0);
    expect(JSON.stringify(plan[0])).toContain('<AddToCart product={p} />');
    expect([...written.keys()].some((p) => p.startsWith('supabase/'))).toBe(false);
  }, 20000);
});
