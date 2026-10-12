import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChatInterface, type Message } from '../ChatInterface';
import { setForgeLang } from '@/i18n/forge/lang';

// "Retomar desde aquí" tras recargar (2026-10-12): el pedido y su modo salen
// del historial, no de la memoria de la pestaña.

describe('Retomar desde aquí', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  const reloaded = (userContent: string): Message[] => [
    { role: 'user', content: 'Cambia el título [MODE:auto]' },
    { role: 'assistant', content: 'Listo.', filesModifiedCount: 1 },
    { role: 'user', content: userContent },
    { role: 'assistant', content: 'Cancelado.', cancelled: true, stepsSnapshot: ['Creando la sección…'], stepsCompletedSnapshot: 0 },
  ];

  it('tras recargar reenvía el último pedido, en el modo con que se mandó (no el actual)', async () => {
    setForgeLang('es');
    const onSend = vi.fn(() => new Promise(() => {}));
    const history: Message[] = [];
    render(
      <ChatInterface
        isLoading={false}
        onSendMessage={onSend}
        selectedElement={null}
        projectId="p"
        sendMode="auto"
        chatHistory={reloaded('Agrega testimonios [MODE:plan]')}
        onHistoryUpdate={(h) => { history.splice(0, history.length, ...h); }}
      />
    );
    await userEvent.click(screen.getByText('Retomar desde aquí'));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect((onSend.mock.calls[0] as unknown[])[0]).toBe('Agrega testimonios');
    // El eco del pedido lleva el modo original: Plan, aunque el selector diga Automático.
    expect(history[history.length - 1]).toEqual({ role: 'user', content: 'Agrega testimonios [MODE:plan]' });
  });

  it('un pedido viejo sin marca de modo se reenvía en el modo actual', async () => {
    setForgeLang('es');
    const onSend = vi.fn(() => new Promise(() => {}));
    render(
      <ChatInterface
        isLoading={false}
        onSendMessage={onSend}
        selectedElement={null}
        projectId="p"
        sendMode="auto"
        chatHistory={reloaded('Agrega testimonios')}
      />
    );
    await userEvent.click(screen.getByText('Retomar desde aquí'));
    expect((onSend.mock.calls[0] as unknown[])[0]).toBe('Agrega testimonios');
  });
});
