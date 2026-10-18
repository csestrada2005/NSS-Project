import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ChatInterface, EMPTY_CHAT_LIVE, type ChatLiveProgress, type Message } from '../ChatInterface';
import { setForgeLang } from '@/i18n/forge/lang';

// Cola de preguntas (2026-10-18, Samuel): varias preguntas en el texto de una
// tarjeta; un "sí" suelto pregunta "¿A cuál?" y un "no" a todas se contesta sin IA.

function Host({ onSend = vi.fn(), initial = [] }: { onSend?: (...args: unknown[]) => Promise<unknown>; initial?: Message[] }) {
  const [chatHistory, setChatHistory] = useState<Message[]>(initial);
  const [live, setLive] = useState<ChatLiveProgress>(EMPTY_CHAT_LIVE);
  return (
    <ChatInterface isLoading={false} onSendMessage={onSend as never} selectedElement={null} projectId="p" sendMode="auto"
      chatHistory={chatHistory} onHistoryUpdate={setChatHistory} liveProgress={live} onLiveProgressChange={setLive} />
  );
}

const questions = [
  { id: 'cart', text: '¿Tus clientes te hacen pedidos por WhatsApp? Puedo agregar un carrito que te los mande armados.', action: 'Sí, agrega el carrito para recibir pedidos por WhatsApp', short: 'el carrito' },
  { id: 'descriptions', text: '¿Quieres que te escriba descripciones para tus productos?', action: 'Sí, escríbeme descripciones para mis productos', short: 'las descripciones' },
];
const closing = 'Proyecto generado: 5 secciones. Tu sitio está listo. Cuando quieras, dime tus datos (teléfono) o agrégalos en Datos del negocio. ' +
  `1) ${questions[0].text} 2) ${questions[1].text}`;
const initial: Message[] = [{ role: 'user', content: 'Haz el sitio de mi panadería' }, { role: 'assistant', content: closing, questions }];
const type = (text: string) => userEvent.type(screen.getByRole('textbox'), `${text}{Enter}`);

describe('cola de preguntas en el chat', () => {
  afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });

  it('el cierre de la primera generación es UNA tarjeta con todo el texto (pendientes + preguntas)', () => {
    setForgeLang('es');
    render(<Host initial={initial} />);
    // Visible una sola vez (la otra copia vive en el historial oculto).
    expect(screen.getAllByText(/Tu sitio está listo/).filter((el) => !el.closest('[aria-hidden="true"]')).length).toBe(1);
    expect(screen.getAllByText(/2\) ¿Quieres que te escriba descripciones/).filter((el) => !el.closest('[aria-hidden="true"]')).length).toBe(1);
  });

  it('"sí" suelto con dos abiertas → "¿A cuál?", sin IA', async () => {
    setForgeLang('es');
    const onSend = vi.fn();
    render(<Host onSend={onSend} initial={initial} />);
    await type('sí');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getAllByText(/¿A cuál\? 1\) el carrito 2\) las descripciones/).length).toBeGreaterThan(0);
  });

  it('"no al carrito" → sin IA; la de descripciones queda en la cola y se vuelve a preguntar', async () => {
    setForgeLang('es');
    const onSend = vi.fn();
    render(<Host onSend={onSend} initial={initial} />);
    await type('no al carrito');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getAllByText(/Va, lo dejamos así\. ¿Quieres que te escriba descripciones/).length).toBeGreaterThan(0);
  });

  it('"las dos" → va al pipeline (que instala el carrito y escribe las descripciones)', async () => {
    setForgeLang('es');
    const onSend = vi.fn(async () => ({ success: true, modifiedFiles: [] }));
    render(<Host onSend={onSend} initial={initial} />);
    await type('las dos');
    expect(onSend).toHaveBeenCalled();
    expect((onSend.mock.calls[0] as unknown[])[0]).toBe('las dos');
  });
});
