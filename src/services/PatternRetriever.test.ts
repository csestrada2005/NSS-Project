import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./SupabaseService', () => ({
  SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({}) }) },
}));

import { PatternRetriever } from './PatternRetriever';
import { BLOCKED_PATTERN_IDS, PATTERN_SUMMARY } from './patterns/registry';

// 2026-10-12 (P4): los patrones que pide el clasificador salen de la misma
// lista que él ve (registry.ts); la búsqueda por significado sólo rellena.

const vectorRows = [
  { name: 'Site footer', category: 'layout', description: 'd', code_example: 'c' },
  { name: 'Modal dialog with backdrop', category: 'feedback', description: 'd', code_example: 'c' },
  { name: '404 not found page', category: 'feedback', description: 'd', code_example: 'c' },
];

function mockSearch() {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const { limit } = JSON.parse(String(init?.body ?? '{}'));
    return new Response(JSON.stringify({ patterns: vectorRows.slice(0, limit) }), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('PatternRetriever', () => {
  it('lo pedido sale del catálogo del código, con sus reglas, y sin relleno', async () => {
    const fetchMock = mockSearch();
    const out = await PatternRetriever.retrieve('formulario de contacto validado', ['rhf-zod-validation']);
    expect(out).toContain('=== PATTERN: rhf-zod-validation ===');
    expect(out).toContain('RULES:');
    expect(out).not.toContain('Site footer');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sin elección del clasificador: como máximo 2 parecidos', async () => {
    const fetchMock = mockSearch();
    const out = await PatternRetriever.retrieve('un sitio para una panadería', []);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).limit).toBe(2);
    expect(out).toContain('Site footer');
    expect(out).toContain('Modal dialog');
    expect(out).not.toContain('404 not found page');
  });

  it('IDs inventados se descartan y entonces sí rellena', async () => {
    const fetchMock = mockSearch();
    const out = await PatternRetriever.retrieve('algo', ['no-existe']);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(out).not.toContain('no-existe');
  });

  it('nunca pasa de 6000 caracteres', async () => {
    mockSearch();
    const ids = ['rhf-zod-validation', 'multistep-form-session-persist', 'high-fidelity-motion-system'];
    const out = await PatternRetriever.retrieve('todo', ids);
    expect(out.length).toBeLessThanOrEqual(6000);
    expect(out.length).toBeGreaterThan(0);
  });
});

describe('patrones bloqueados (revisión Nebu, 2026-10-12)', () => {
  it('el clasificador no los ve', () => {
    for (const id of BLOCKED_PATTERN_IDS) expect(PATTERN_SUMMARY).not.toContain(`[${id}]`);
  });

  it('aunque se pidan, no se entregan', async () => {
    mockSearch();
    const out = await PatternRetriever.retrieve('tienda', ['shopify-storefront-cart-flow', 'supabase-pgvector-rag-storage']);
    expect(out).not.toContain('shopify-storefront-cart-flow');
    expect(out).not.toContain('supabase-pgvector-rag-storage');
  });
});
