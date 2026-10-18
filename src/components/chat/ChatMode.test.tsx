import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChatInterface } from '../ChatInterface';
import { setForgeLang } from '@/i18n/forge/lang';

// Modo Chat (2026-10-08): tercera opción del menú; y en modo Chat, la sugerencia
// (sin botón desde el 2026-10-18) se acepta con un "sí": cambia a Automático y lo construye.

describe('Modo Chat en la barra', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('el menú ofrece Chat y al elegirlo avisa al padre', async () => {
    setForgeLang('es');
    const onSendModeChange = vi.fn();
    render(
      <ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} projectId="p"
        sendMode="auto" onSendModeChange={onSendModeChange} />
    );
    await userEvent.click(screen.getByRole('button', { name: /Automático/ }));
    const chat = screen.getByRole('menuitemradio', { name: /Chat/ });
    expect(chat.textContent).toContain('Sólo responde. No cambia nada del proyecto.');
    await userEvent.click(chat);
    expect(onSendModeChange).toHaveBeenCalledWith('chat');
  });

  it('en modo Chat, la sugerencia va en el texto (sin botón) y un "sí" la manda en Automático', async () => {
    setForgeLang('es');
    const onSendModeChange = vi.fn();
    const onSend = vi.fn().mockResolvedValue({
      success: true, modifiedFiles: [],
      chatResponse: 'Los precios coinciden con el PDF.',
      suggestedAction: 'Ajusta el precio del rafting a $900',
    });
    render(
      <ChatInterface isLoading={false} onSendMessage={onSend} selectedElement={null} projectId="p"
        sendMode="chat" onSendModeChange={onSendModeChange} />
    );
    await userEvent.type(screen.getByPlaceholderText(/.+/), '¿Están bien los precios?{Enter}');
    await screen.findAllByText(/Si quieres que lo haga, dime "sí": Ajusta el precio del rafting a \$900/);
    expect(screen.queryByRole('button', { name: 'Ajusta el precio del rafting a $900' })).toBeNull();

    await userEvent.type(screen.getByPlaceholderText(/.+/), 'sí{Enter}');
    expect(onSendModeChange).toHaveBeenCalledWith('auto');
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(2));
    expect(onSend.mock.calls[1][0]).toBe('Ajusta el precio del rafting a $900');
  });
});
