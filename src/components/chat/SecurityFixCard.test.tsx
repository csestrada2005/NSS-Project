import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChatInterface, type Message } from '../ChatInterface';
import { setForgeLang } from '@/i18n/forge/lang';

// Aviso del guard de código (2026-10-12): título honesto y botón "Arreglarlo"
// cuando Wyrd no lo arregló solo; el aviso del guard RLS (que sí corrige) no cambia.

describe('Tarjeta de seguridad', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  const history = (extra: Partial<Message>): Message[] => [
    { role: 'user', content: 'Agrega el pago [MODE:auto]' },
    { role: 'assistant', content: 'Listo.', filesModifiedCount: 1, stepsSnapshot: ['Creando el pago…'], ...extra },
  ];

  it('algo sin arreglar: "Hay algo que arreglar…" y el botón manda el arreglo', async () => {
    setForgeLang('es');
    const onSend = vi.fn(() => new Promise(() => {}));
    const { container } = render(
      <ChatInterface
        isLoading={false}
        onSendMessage={onSend}
        selectedElement={null}
        projectId="p"
        sendMode="auto"
        chatHistory={history({
          warning: 'Tu sitio tiene una clave secreta (STRIPE_SECRET_KEY) escrita dentro de su código, en pay.ts.',
          suggestedAction: 'Arregla el aviso de seguridad:\n- src/pay.ts: …',
        })}
      />
    );
    expect(container.textContent).toContain('Hay algo que arreglar antes de publicar');
    expect(container.textContent).not.toContain('Wyrd corrigió un permiso abierto');
    await userEvent.click(screen.getByText('Arreglarlo (usa créditos)'));
    expect((onSend.mock.calls[0] as unknown[])[0]).toBe('Arregla el aviso de seguridad:\n- src/pay.ts: …');
  });

  it('el guard RLS que sí corrigió: título de siempre y sin botón', () => {
    setForgeLang('es');
    const { container } = render(
      <ChatInterface
        isLoading={false}
        onSendMessage={vi.fn()}
        selectedElement={null}
        projectId="p"
        chatHistory={history({ warning: 'Cerré el permiso abierto de la tabla reseñas.' })}
      />
    );
    expect(container.textContent).toContain('Wyrd corrigió un permiso abierto');
    expect(container.textContent).not.toContain('Arreglarlo');
  });

  it('2026-10-19: el aviso va DENTRO de la tarjeta de la respuesta (la respuesta y sus preguntas se ven) y sin "Ver qué cambió"', () => {
    setForgeLang('es');
    const { container } = render(
      <ChatInterface isLoading={false} onSendMessage={vi.fn()} selectedElement={null} projectId="p"
        chatHistory={history({ content: 'Listo. Cambié 1 archivo: ContactBannerSection 1) ¿Tus clientes te hacen pedidos por WhatsApp?', warning: 'Faltó 1 paso: Footer.', warningKind: 'attention' })} />
    );
    expect(container.textContent).toContain('¿Tus clientes te hacen pedidos por WhatsApp?');
    expect(container.textContent).toContain('Hay algo que revisar');
    expect(container.textContent).not.toContain('permiso abierto');
    expect(container.textContent).not.toContain('Ver qué cambió');
  });
});
