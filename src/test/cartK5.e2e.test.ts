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
    // La moneda que escribió ("$15") se guarda aunque no haya país (2026-10-19).
    expect(data?.currency).toBe('$');
    expect(written.get('src/data/catalog.ts')).toContain('{ symbol: "$", locale: "es" }');
    expect(written.get('src/data/catalog.ts')).toContain('= {"cost":0,"freeFrom":null};');
    expect(planCalls().length).toBeGreaterThan(0);
    // Cola de preguntas: el carrito y las descripciones, en ese orden; site.json recuerda el carrito.
    expect(result.questions?.map((q) => q.id)).toEqual(['cart', 'descriptions']);
    expect(result.questions?.[0].text).toContain('¿Tus clientes te hacen pedidos por WhatsApp?');
    expect(result.notice ?? '').not.toContain('¿');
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

  it('primera generación: la sugerencia de base de datos que nadie pidió ya no se ofrece (2026-10-19); quedan las preguntas', async () => {
    control.classifierExtra = {
      products: [{ op: 'add', name: 'Conchas', price: '$15' }],
      suggest: { kind: 'data', feature: 'hacer pedidos en línea' },
      facts_only: false,
    };
    const files = new Map([...project(), ['src/components/layout/Header.tsx', 'export const Header = () => <header>App Name</header>;']]);
    const result = await AIOrchestrator.parseUserCommand('Haz el sitio de mi panadería. Vendemos conchas a $15', files, null, 'k5-test');
    expect(result.offer).toBeUndefined();
    expect(result.questions?.map((q) => q.id)).toEqual(['cart', 'descriptions']);
  }, 20000);

  const queue = () => [
    { id: 'cart', text: '¿Tus clientes te hacen pedidos por WhatsApp? Puedo agregar un carrito que te los mande armados.', action: 'Sí, agrega el carrito para recibir pedidos por WhatsApp', short: 'el carrito' },
    { id: 'descriptions', text: '¿Quieres que te escriba descripciones para tus productos?', action: 'Sí, escríbeme descripciones para mis productos', short: 'las descripciones' },
  ];
  const withProducts = () => project({ products: [{ id: 'concha', name: 'Concha', description: null, price: 15, category: null, photo: null }], cart: 'offered' });

  it('"las dos": instala el carrito y escribe las descripciones en el mismo pedido; la cola queda vacía', async () => {
    control.classifierExtra = { facts: null, facts_only: false };
    AIOrchestrator.setOpenQuestions(queue());
    const result = await AIOrchestrator.parseUserCommand('las dos', withProducts(), null, 'k5-test');
    const data = parseSiteData(written.get(SITE_JSON));
    expect(data?.cart).toBe('yes');
    expect(written.has(CART_TSX_PATH)).toBe(true);
    // Las descripciones las pidió (la IA falsa responde; se intentó escribirlas).
    expect(control.forgeBodies.some((b) => systemOf(b).includes('You write short product descriptions'))).toBe(true);
    expect(result.questions).toBeUndefined();
  }, 20000);

  it('"sí al carrito": instala el carrito; la de descripciones sigue en la cola', async () => {
    control.classifierExtra = { facts: null, facts_only: false };
    AIOrchestrator.setOpenQuestions(queue());
    const result = await AIOrchestrator.parseUserCommand('sí al carrito', withProducts(), null, 'k5-test');
    expect(parseSiteData(written.get(SITE_JSON))?.cart).toBe('yes');
    expect(control.forgeBodies.some((b) => systemOf(b).includes('You write short product descriptions'))).toBe(false);
    expect(result.questions?.map((q) => q.id)).toEqual(['descriptions']);
  }, 20000);

  it('un pedido que no contesta ninguna: se hace y las preguntas siguen en la cola', async () => {
    control.classifierExtra = { facts: null, facts_only: false };
    AIOrchestrator.setOpenQuestions(queue());
    const result = await AIOrchestrator.parseUserCommand('cambia el color del botón a azul', withProducts(), null, 'k5-test');
    expect(parseSiteData(written.get(SITE_JSON))?.cart ?? 'offered').toBe('offered');
    expect(result.questions?.map((q) => q.id)).toEqual(['cart', 'descriptions']);
  }, 20000);
});
