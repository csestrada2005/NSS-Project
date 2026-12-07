import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ChatInterface, EMPTY_CHAT_LIVE, type ChatLiveProgress, type Message } from '../ChatInterface';
import { setForgeLang } from '@/i18n/forge/lang';

// "Modal que corre detrás" (2026-10-12): cerrar el chat a mitad de un turno no
// borra el progreso. El host imita a StudioEngine: guarda historial y progreso
// fuera del modal, y desmonta ChatInterface al cerrarlo.

type OnProgress = (step: number, total: number, file: string, description?: string) => void;

describe('Progreso en vivo con el modal cerrado', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('al reabrir se ven los pasos (también los de mientras estuvo cerrado) y la tarjeta final los lista todos', async () => {
    setForgeLang('es');
    let progress: OnProgress = () => {};
    let finish: (v: unknown) => void = () => {};
    const onSend = vi.fn((_m, onProgress: OnProgress) => {
      progress = onProgress;
      return new Promise((resolve) => { finish = resolve; });
    });
    let history: Message[] = [];
    let setOpen: (v: boolean) => void = () => {};
    let setLoading: (v: boolean) => void = () => {};

    function Host() {
      const [open, _setOpen] = useState(true);
      const [loading, _setLoading] = useState(false);
      const [chatHistory, setChatHistory] = useState<Message[]>([]);
      const [live, setLive] = useState<ChatLiveProgress>(EMPTY_CHAT_LIVE);
      setOpen = _setOpen;
      setLoading = _setLoading;
      history = chatHistory;
      return open ? (
        <ChatInterface
          isLoading={loading}
          onSendMessage={onSend}
          selectedElement={null}
          projectId="p"
          sendMode="auto"
          chatHistory={chatHistory}
          onHistoryUpdate={setChatHistory}
          liveProgress={live}
          onLiveProgressChange={setLive}
        />
      ) : null;
    }

    const { container } = render(<Host />);
    await userEvent.type(screen.getByPlaceholderText(/.+/), 'Agrega testimonios{Enter}');
    act(() => setLoading(true));
    act(() => progress(1, 2, 'src/components/Testimonios.tsx', 'Sección de testimonios'));
    await waitFor(() => expect(container.textContent).toContain('Sección de testimonios'));

    // Cerrar el modal; el turno sigue y avanza mientras está cerrado.
    act(() => setOpen(false));
    expect(container.textContent).toBe('');
    act(() => progress(2, 2, 'src/data/testimonios.ts', 'Datos de los clientes'));

    act(() => setOpen(true));
    // UX3: en vivo se ve solo el paso en curso (el de mientras estuvo cerrado); la lista entera queda en la tarjeta final.
    expect(container.textContent).not.toContain('Sección de testimonios');
    expect(container.textContent).toContain('Datos de los clientes');
    expect(container.textContent).toContain('Agrega testimonios');

    // Termina con el modal cerrado: el resultado guarda todos los pasos.
    act(() => setOpen(false));
    await act(async () => finish({ success: true, modifiedFiles: ['src/components/Testimonios.tsx', 'src/data/testimonios.ts'] }));
    act(() => setLoading(false));
    const last = history[history.length - 1];
    expect(last.role).toBe('assistant');
    expect(last.stepsSnapshot?.join(' | ')).toContain('Sección de testimonios');
    expect(last.stepsSnapshot?.join(' | ')).toContain('Datos de los clientes');
  });

  it('sitio importado (plainProgress): la primera línea NO repite el pedido; en el chat de siempre sí lo describe', async () => {
    setForgeLang('es');
    const run = async (plainProgress: boolean) => {
      const onSend = vi.fn(() => new Promise(() => {}));
      let setLoading: (v: boolean) => void = () => {};
      function Host() {
        const [loading, _setLoading] = useState(false);
        const [hist, setHist] = useState<Message[]>([]);
        setLoading = _setLoading;
        return <ChatInterface isLoading={loading} onSendMessage={onSend} selectedElement={null} projectId="p" sendMode="auto" chatHistory={hist} onHistoryUpdate={setHist} plainProgress={plainProgress} />;
      }
      const { container, unmount } = render(<Host />);
      await userEvent.type(screen.getByPlaceholderText(/.+/), 'cambia el título por Hola mundo{Enter}');
      await waitFor(() => expect(onSend).toHaveBeenCalled());
      act(() => setLoading(true));
      const text = container.textContent ?? '';
      unmount();
      return text;
    };
    const plain = await run(true);
    expect(plain).not.toMatch(/Cambiando/i);
    expect(plain).toContain('Entendiendo');
    const normal = await run(false);
    expect(normal).toMatch(/Cambiando/i);
  });
});
