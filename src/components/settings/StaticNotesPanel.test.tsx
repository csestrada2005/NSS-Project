import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StaticNotesPanel } from './StaticNotesPanel';

vi.mock('@/services/SupabaseService', () => ({ SupabaseService: { getInstance: () => ({ getAuthHeader: async () => ({ Authorization: 'Bearer x' }) }) } }));
vi.mock('@/utils/wyrdToast', () => ({ wyrdToast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

describe('StaticNotesPanel (E3)', () => {
  beforeEach(() => { vi.restoreAllMocks(); });
  it('lee NOTAS.md, deja editar y guarda con PUT; sin cambios el botón está apagado', async () => {
    const calls: { method: string; body?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      calls.push({ method: String(init.method), body: init.body as string | undefined });
      return new Response(JSON.stringify(init.method === 'GET' ? { text: '# Reglas\n', max: 40960 } : { ok: true }), { status: 200 });
    }));
    render(<StaticNotesPanel projectId="p1" />);
    const box = (await screen.findByTestId('notes-text')) as HTMLTextAreaElement;
    expect(box.value).toBe('# Reglas\n');
    expect(screen.getByTestId('notes-save')).toBeDisabled();
    fireEvent.change(box, { target: { value: '# Reglas\nsiempre MXN' } });
    fireEvent.click(screen.getByTestId('notes-save'));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === 'PUT')!.body!)).toEqual({ text: '# Reglas\nsiempre MXN' });
  });
  it('pasado el tope de 40 KB no deja guardar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ text: '', max: 100 }), { status: 200 })));
    render(<StaticNotesPanel projectId="p1" />);
    fireEvent.change(await screen.findByTestId('notes-text'), { target: { value: 'x'.repeat(200) } });
    expect(screen.getByTestId('notes-save')).toBeDisabled();
  });
});
