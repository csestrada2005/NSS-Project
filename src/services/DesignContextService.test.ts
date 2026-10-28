import { describe, it, expect, vi } from 'vitest';

// R1 (2026-10-28, D2-A): con DESIGN.md la ficha del proyecto es la única fuente de diseño.
const { from } = vi.hoisted(() => ({
  from: vi.fn(() => ({ select: async () => ({ data: [], error: null }) })),
}));
vi.mock('./SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ client: { from } }) } }));

import { DesignContextService } from './DesignContextService';

describe('DesignContextService.getContext', () => {
  it('con DESIGN.md devuelve solo la ficha: no consulta las tablas de UI/UX Pro Max', async () => {
    from.mockClear();
    const files = new Map([['DESIGN.md', '# Design Brief\n- fonts: Montserrat / Nunito Sans']]);
    const ctx = await DesignContextService.getContext('seguros', files, 'p1');
    expect(ctx).toContain('PROJECT DESIGN BRIEF (mandatory)');
    expect(ctx).toContain('Montserrat');
    expect(from).not.toHaveBeenCalled();
  });

  it('sin DESIGN.md (primera generación sin ficha) sigue consultando las tablas como antes', async () => {
    from.mockClear();
    await DesignContextService.getContext('seguros', new Map(), undefined);
    expect(from).toHaveBeenCalled();
  });
});
