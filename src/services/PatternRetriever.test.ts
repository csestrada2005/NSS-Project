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
    const set = await PatternRetriever.retrieve('formulario de contacto validado', ['rhf-zod-validation']);
    expect(set.blocks.map((b) => b.id)).toEqual(['rhf-zod-validation']);
    expect(set.blocks[0].text).toContain('=== PATTERN: rhf-zod-validation ===');
    expect(set.blocks[0].text).toContain('RULES:');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sin elección del clasificador: como máximo 2 parecidos', async () => {
    const fetchMock = mockSearch();
    const set = await PatternRetriever.retrieve('un sitio para una panadería', []);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).limit).toBe(2);
    expect(set.blocks.map((b) => b.id)).toEqual(['vector:Site footer', 'vector:Modal dialog with backdrop']);
  });

  it('IDs inventados se descartan y entonces sí rellena', async () => {
    const fetchMock = mockSearch();
    const set = await PatternRetriever.retrieve('algo', ['no-existe']);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(set.blocks.some((b) => b.id === 'no-existe')).toBe(false);
  });

  it('T3: sin tope de 3 para el pedido; seguridad primero; cada paso bajo 7000 caracteres', async () => {
    mockSearch();
    const ids = ['supabase-react-auth-context', 'rhf-zod-validation', 'nebu-roles-has-role', 'nebu-public-form-safe',
      'nebu-client-owned-rows', 'nebu-admin-user-management', 'saas-protected-dashboard-shell'];
    const set = await PatternRetriever.retrieve('clínica', ids);
    // 7 pedidos + nebu-password-recovery, que acompaña siempre al login (2026-10-14).
    expect(set.blocks.length).toBe(8);
    expect(set.blocks.map((b) => b.id)).toContain('nebu-password-recovery');
    expect(set.blocks[0].id).toBe('nebu-roles-has-role');
    const migration = set.forStep('supabase/migrations/20261012_init.sql', 'tables with RLS');
    expect(migration.ids.slice(0, 2)).toEqual(['nebu-roles-has-role', 'nebu-public-form-safe']);
    expect(migration.text.length).toBeLessThanOrEqual(7000);
    expect(set.forStep('supabase/functions/admin-users/index.ts', 'create accounts').ids).toContain('nebu-admin-user-management');
  });
});

describe('patrones bloqueados (revisión Nebu, 2026-10-12)', () => {
  it('el clasificador no los ve', () => {
    for (const id of BLOCKED_PATTERN_IDS) expect(PATTERN_SUMMARY).not.toContain(`[${id}]`);
  });

  it('aunque se pidan, no se entregan', async () => {
    mockSearch();
    const set = await PatternRetriever.retrieve('tienda', ['shopify-storefront-cart-flow', 'supabase-pgvector-rag-storage']);
    expect(set.blocks.some((b) => b.id === 'shopify-storefront-cart-flow' || b.id === 'supabase-pgvector-rag-storage')).toBe(false);
  });
});
