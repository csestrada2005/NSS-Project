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

  it('K3-1: cierre de la primera generación → celebra y luego los pendientes de HOY, con "Agregar datos"', async () => {
    setForgeLang('es');
    const onFill = vi.fn();
    render(<Host onFill={onFill} sitePending={['phone', 'email']}
      initial={[{ role: 'user', content: 'Sitio para Pan de Casa' },
        { role: 'assistant', content: 'Proyecto generado.', pendingData: ['phone', 'whatsapp', 'email'] }]} />);
    expect(screen.getByText('Tu sitio está listo. Cuando quieras, agrega tus datos (teléfono y correo) para que tus clientes te encuentren y te contacten.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Agregar datos' }));
    expect(onFill).toHaveBeenCalled();
  });

  it('K3-1b: con migración, la tarjeta "Aplicar" arriba y los pendientes debajo, una sola vez', () => {
    setForgeLang('es');
    const migration = 'supabase/migrations/20261017000000_create_orders.sql';
    render(<Host onFill={vi.fn()} sitePending={['phone']}
      initial={[{ role: 'user', content: 'Sitio con pedidos en línea' },
        { role: 'assistant', content: `Proyecto generado.${ddlProposedMark([migration])}`, pendingData: ['phone'] }]} />);
    const apply = screen.getByRole('button', { name: /Aplicar/ });
    const pending = screen.getByText(/agrega tu teléfono/);
    expect(apply.compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText(/Tu sitio está listo/)).toHaveLength(1);
  });

  it('sin pendientes hoy (ya los llenó) → no hay tarjeta', () => {
    setForgeLang('es');
    render(<Host onFill={vi.fn()} sitePending={[]}
      initial={[{ role: 'user', content: 'x' }, { role: 'assistant', content: 'Proyecto generado.', pendingData: ['phone'] }]} />);
    expect(screen.queryByRole('button', { name: 'Agregar datos' })).toBeNull();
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

// Una sola pregunta abierta por mensaje (2026-10-18, Samuel): guardada como offer
// (no como texto), con botones; un "sí"/"no" corto la responde sin IA.
describe('la pregunta abierta del mensaje', () => {
  afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });
  const offer = { text: '¿Quieres que te escriba descripciones para tus productos?', action: 'Sí, escríbeme descripciones para mis productos', label: 'Sí, escríbelas' };
  const withOffer: Message[] = [{ role: 'user', content: 'Landing para mi panadería' },
    { role: 'assistant', content: 'Proyecto generado.', filesModifiedCount: 5, offer, pendingData: ['phone'] }];

  async function type(text: string) {
    await userEvent.type(screen.getByRole('textbox'), `${text}{Enter}`);
  }

  it('"si" con la pregunta abierta → manda SU pedido explícito', async () => {
    setForgeLang('es');
    const onSend = vi.fn(async () => ({ success: true, modifiedFiles: [] }));
    render(<Host onSend={onSend} onFill={vi.fn()} sitePending={['phone']} initial={withOffer} />);
    expect(screen.getByRole('button', { name: 'Sí, escríbelas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'No, gracias' })).toBeInTheDocument();
    await type('si');
    expect(onSend).toHaveBeenCalled();
    expect((onSend.mock.calls[0] as unknown[])[0]).toBe(offer.action);
  });

  it('"no" con la pregunta abierta → se cierra sin IA', async () => {
    setForgeLang('es');
    const onSend = vi.fn();
    render(<Host onSend={onSend} initial={withOffer} />);
    await type('no gracias');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getAllByText('Va, lo dejamos así.').length).toBeGreaterThan(0);
  });

  it('botón "No, gracias" → se cierra sin IA', async () => {
    setForgeLang('es');
    const onSend = vi.fn();
    render(<Host onSend={onSend} initial={withOffer} />);
    await userEvent.click(screen.getByRole('button', { name: 'No, gracias' }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getAllByText('Va, lo dejamos así.').length).toBeGreaterThan(0);
  });

  it('"sí" SIN pregunta abierta → "¿Sí a qué?", no se adivina', async () => {
    setForgeLang('es');
    const onSend = vi.fn();
    render(<Host onSend={onSend} onFill={vi.fn()} sitePending={['phone']}
      initial={[{ role: 'user', content: 'x' }, { role: 'assistant', content: 'Proyecto generado.', filesModifiedCount: 5, pendingData: ['phone'] }]} />);
    await type('sí');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getAllByText(/¿Sí a qué\?/).length).toBeGreaterThan(0);
  });

  it('"sí, y cambia el color" ya es un pedido → va normal', async () => {
    setForgeLang('es');
    const onSend = vi.fn(async () => ({ success: true, modifiedFiles: [] }));
    render(<Host onSend={onSend} initial={withOffer} />);
    await type('sí, y además cambia el color del menú');
    expect((onSend.mock.calls[0] as unknown[])[0]).toBe('sí, y además cambia el color del menú');
  });
});
