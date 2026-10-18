import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { ChatInterface } from '../ChatInterface';
import { SupabaseService } from '@/services/SupabaseService';
import { ChatPersistenceService, pickPersistedMeta } from '@/services/ChatPersistenceService';
import { setForgeLang } from '@/i18n/forge/lang';

// "Plan más claro" bloque 1 (2026-10-12): los detalles de la tarjeta de
// resultado se guardan en `meta` y vuelven al recargar. Sin la columna `meta`,
// el texto se sigue guardando y cargando como antes.

type Row = Record<string, unknown>;

/** Cliente falso de forge_chat_messages; `noMeta` imita la DB sin la columna. */
function fakeSupabase(rows: Row[], { noMeta = false } = {}) {
  const inserts: Row[] = [];
  const selects: string[] = [];
  const metaError = { message: "Could not find the 'meta' column of 'forge_chat_messages'" };
  const client = {
    from: () => ({
      insert: async (row: Row) => {
        if (noMeta && 'meta' in row) return { error: metaError };
        inserts.push(row);
        return { error: null };
      },
      select: (columns: string) => {
        selects.push(columns);
        const result = noMeta && columns.includes('meta')
          ? { data: null, error: metaError }
          : { data: [...rows].reverse(), error: null };
        const chain = { eq: () => chain, order: () => chain, limit: async () => result };
        return chain;
      },
    }),
  };
  vi.spyOn(SupabaseService, 'getInstance').mockReturnValue({
    client,
    getSessionUser: async () => ({ id: 'u1' }),
  } as unknown as SupabaseService);
  return { inserts, selects };
}

describe('Detalles de la tarjeta que sobreviven a recargar', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('guarda sólo los detalles de la lista (sin planSteps ni claves extra)', async () => {
    const { inserts } = fakeSupabase([]);
    await ChatPersistenceService.persistMessage('p', 'assistant', 'Listo.', {
      role: 'assistant',
      content: 'Listo.',
      filesModifiedCount: 2,
      durationSeconds: 31,
      stepsSnapshot: ['Creando la sección…'],
      planSteps: [{ order: 1, description: 'x', file_path: 'a.tsx', action: 'create' }],
    });
    expect(inserts).toEqual([{
      project_id: 'p', user_id: 'u1', role: 'assistant', content: 'Listo.',
      meta: { filesModifiedCount: 2, durationSeconds: 31, stepsSnapshot: ['Creando la sección…'] },
    }]);
  });

  it('un mensaje sin detalles se guarda sin meta (como antes)', async () => {
    const { inserts } = fakeSupabase([]);
    await ChatPersistenceService.persistMessage('p', 'user', 'Hola', { role: 'user', content: 'Hola' });
    expect(inserts).toEqual([{ project_id: 'p', user_id: 'u1', role: 'user', content: 'Hola' }]);
    expect(pickPersistedMeta(undefined)).toBeNull();
  });

  it('sin la columna meta: el texto se guarda igual y el historial carga como antes', async () => {
    const { inserts, selects } = fakeSupabase([{ role: 'assistant', content: 'Viejo' }], { noMeta: true });
    await ChatPersistenceService.persistMessage('p', 'assistant', 'Listo.', { role: 'assistant', content: 'Listo.', cancelled: true });
    expect(inserts).toEqual([{ project_id: 'p', user_id: 'u1', role: 'assistant', content: 'Listo.' }]);
    const loaded = await ChatPersistenceService.loadRecent('p');
    expect(loaded).toEqual([{ role: 'assistant', content: 'Viejo' }]);
    expect(selects).toEqual(['role, content, meta, created_at', 'role, content, created_at']);
  });

  it('al recargar vuelven las tarjetas: resultado con pasos, seguridad y cancelado', async () => {
    setForgeLang('es');
    const cases: { meta: Row; expects: string[] }[] = [
      {
        meta: { filesModifiedCount: 2, durationSeconds: 31, stepsSnapshot: ['Creando la sección…', 'Guardando los datos…'] },
        expects: ['Listo. · 31s', '2 pasos completados', 'Guardando los datos…'],
      },
      {
        meta: { warning: 'La tabla reseñas quedó abierta', filesModifiedCount: 1, stepsSnapshot: ['Creando la tabla…'] },
        expects: ['Revisión de seguridad', 'La tabla reseñas quedó abierta'],
      },
      {
        meta: { cancelled: true, stepsSnapshot: ['Creando la sección…'], stepsCompletedSnapshot: 0 },
        expects: ['Wyrd paró donde iba', 'vuelve a escribirme tu pedido'],
      },
    ];
    for (const { meta, expects } of cases) {
      fakeSupabase([
        { role: 'user', content: 'Agrega reseñas', meta: null },
        // Una clave ajena en meta no se cuela al mensaje.
        { role: 'assistant', content: 'Listo.', meta: { ...meta, intruso: 'x' } },
      ]);
      const history = await ChatPersistenceService.loadRecent('p');
      expect(history[1]).not.toHaveProperty('intruso');
      const { container, unmount } = render(
        <ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} projectId="p" chatHistory={history} />
      );
      for (const text of expects) expect(container.textContent).toContain(text);
      unmount();
    }
  });

  it('mensajes viejos (meta null) se ven como hoy: sólo el texto', async () => {
    setForgeLang('es');
    fakeSupabase([
      { role: 'user', content: 'Agrega reseñas', meta: null },
      { role: 'assistant', content: 'Listo. Modificado: Reseñas', meta: null },
    ]);
    const history = await ChatPersistenceService.loadRecent('p');
    expect(history).toEqual([
      { role: 'user', content: 'Agrega reseñas' },
      { role: 'assistant', content: 'Listo. Modificado: Reseñas' },
    ]);
    const { container } = render(
      <ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} projectId="p" chatHistory={history} />
    );
    expect(container.textContent).toContain('Listo. Modificado: Reseñas');
  });
});
