import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ChatInterface, EMPTY_CHAT_LIVE, type ChatLiveProgress, type Message } from '../ChatInterface';
import { setForgeLang } from '@/i18n/forge/lang';
import { ddlProposedMark } from '@/utils/ddlProposalState.js';

// K3 (2026-10-17): debajo de la tarjeta del turno, lo guardado del chat y los
// pendientes de la primera generación (con Llenar datos). Sin "Deshacer" desde el
// 2026-10-18 (Samuel).

function Host({ onSend = vi.fn(), initial = [], sitePending = [], onFill }: {
  onSend?: (...args: unknown[]) => Promise<unknown>;
  initial?: Message[];
  sitePending?: string[];
  onFill?: () => void;
}) {
  const [chatHistory, setChatHistory] = useState<Message[]>(initial);
  const [live, setLive] = useState<ChatLiveProgress>(EMPTY_CHAT_LIVE);
  return (
    <ChatInterface
      isLoading={false}
      onSendMessage={onSend as never}
      selectedElement={null}
      projectId="p"
      sendMode="auto"
      chatHistory={chatHistory}
      onHistoryUpdate={setChatHistory}
      liveProgress={live}
      onLiveProgressChange={setLive}
      sitePending={sitePending}
      onOpenBusinessData={onFill}
    />
  );
}

describe('Datos del negocio en el chat', () => {
  afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });

  it('K3-1: cierre de la primera generación → los pendientes de HOY y "Llenar datos"', async () => {
    setForgeLang('es');
    const onFill = vi.fn();
    render(<Host onFill={onFill} sitePending={['phone', 'email']}
      initial={[{ role: 'user', content: 'Sitio para Pan de Casa' },
        { role: 'assistant', content: 'Proyecto generado.', pendingData: ['phone', 'whatsapp', 'email'] }]} />);
    expect(screen.getByText('Además, tu sitio tiene 2 datos pendientes: teléfono y correo. Dámelos y los lleno.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Llenar datos' }));
    expect(onFill).toHaveBeenCalled();
  });

  it('K3-1b: con migración, la tarjeta "Aplicar" arriba y los pendientes debajo, una sola vez', () => {
    setForgeLang('es');
    const migration = 'supabase/migrations/20261017000000_create_orders.sql';
    render(<Host onFill={vi.fn()} sitePending={['phone']}
      initial={[{ role: 'user', content: 'Sitio con pedidos en línea' },
        { role: 'assistant', content: `Proyecto generado.${ddlProposedMark([migration])}`, pendingData: ['phone'] }]} />);
    const apply = screen.getByRole('button', { name: /Aplicar/ });
    const pending = screen.getByText(/tu sitio tiene 1 dato pendiente: teléfono/);
    expect(apply.compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText(/dato pendiente/)).toHaveLength(1);
  });

  it('sin pendientes hoy (ya los llenó) → no hay tarjeta', () => {
    setForgeLang('es');
    render(<Host onFill={vi.fn()} sitePending={[]}
      initial={[{ role: 'user', content: 'x' }, { role: 'assistant', content: 'Proyecto generado.', pendingData: ['phone'] }]} />);
    expect(screen.queryByRole('button', { name: 'Llenar datos' })).toBeNull();
  });

  it('guardado desde el chat (sólo datos) → la respuesta lo dice; sin botón Deshacer', () => {
    setForgeLang('es');
    const saved = [{ field: 'phone', value: '222 123 4567', previous: null, wasNotApplicable: false }];
    render(<Host
      initial={[{ role: 'user', content: 'mi teléfono es 222 123 4567' },
        { role: 'assistant', content: 'Listo: guardé tu teléfono: 222 123 4567. Ya aparece en tu sitio.', reply: true, filesModifiedCount: 0, siteSaved: saved as never }]} />);
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
  });

  it('datos + cambios en un mismo mensaje → la tarjeta dice qué guardó y dónde', () => {
    setForgeLang('es');
    const saved = [{ field: 'email', value: 'hola@pandecasa.mx', previous: null, wasNotApplicable: false }];
    render(<Host
      initial={[{ role: 'user', content: 'mi correo es hola@pandecasa.mx y agrega panes' },
        { role: 'assistant', content: 'Listo. Cambié 1 archivo: Panes', filesModifiedCount: 1, siteSaved: saved as never }]} />);
    expect(screen.getByText('Guardé tu correo: hola@pandecasa.mx.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
  });
});
