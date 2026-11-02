import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ChatInterface, EMPTY_CHAT_LIVE, type ChatLiveProgress, type Message } from '../ChatInterface';
import { setForgeLang } from '@/i18n/forge/lang';
import { firstGenerationBuildsDirectly, firstGenerationFailure, briefFailedTelemetry } from '@/utils/firstGeneration';

// Sin botones "Reintentar"/"Empezar de nuevo" desde el 2026-10-18 (Samuel); las
// decisiones de la primera generación siguen igual.

function Host({ onSend, initial = [] }: {
  onSend: (...args: unknown[]) => Promise<unknown>;
  initial?: Message[];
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
    />
  );
}

describe('primera generación: decisiones', () => {
  it('G-2: "Reintentar" construye directo (nunca vuelve al brief); "Empezar de nuevo" sí corre el brief', () => {
    expect(firstGenerationBuildsDirectly('build', 0, false)).toBe(true);
    expect(firstGenerationBuildsDirectly('build', 30, true)).toBe(true);
    expect(firstGenerationBuildsDirectly('brief', 30, false)).toBe(false);
    // el arranque de siempre no cambia
    expect(firstGenerationBuildsDirectly('auto', 30, false)).toBe(true);
    expect(firstGenerationBuildsDirectly('auto', 0, false)).toBe(false);
    expect(firstGenerationBuildsDirectly('auto', 30, true)).toBe(false);
  });

  it('G-4: excepción → mensaje genérico con Reintentar; sin créditos → sin botón; brief → Empezar de nuevo', () => {
    expect(firstGenerationFailure({ error: 'UNEXPECTED' }, 'build')).toEqual({ messageKey: 'chat.error.generic', errorType: 'generic', retry: 'first-generation' });
    expect(firstGenerationFailure({ error: 'INSUFFICIENT_CREDITS', errorReason: 'FREE_PROMPT_SPENT' }, 'build')).toEqual({ messageKey: 'chat.error.freeSpent', errorType: 'insufficient_credits' });
    // Créditos por proyecto (desarrollador): mensaje propio, sin botón de reintento.
    for (const reason of ['NO_PROJECT_CREDITS', 'PROJECT_REQUIRED']) {
      expect(firstGenerationFailure({ error: 'INSUFFICIENT_CREDITS', errorReason: reason }, 'build')).toEqual({ messageKey: 'chat.error.noProjectCredits', errorType: 'insufficient_credits' });
    }
    expect(firstGenerationFailure({ error: 'INSUFFICIENT_CREDITS', errorReason: 'INSUFFICIENT_BALANCE' }, 'build').messageKey).toBe('chat.error.noCredits');
    expect(firstGenerationFailure({ error: 'UNEXPECTED' }, 'brief').retry).toBe('restart');
    expect(firstGenerationFailure({ error: 'PLAN_UNREADABLE' }, 'build').messageKey).toBe('chat.error.planUnreadable');
    expect(firstGenerationFailure({ error: 'Build failed: x' }, 'build').messageKey).toBe('chat.error.firstBuildFailed');
  });
});

describe('[BRIEF_FAILED] (2026-10-16)', () => {
  it('marca limpia para forge_intent_log y el brief detenido ofrece Empezar de nuevo', () => {
    expect(briefFailedTelemetry('unreadable_Unexpected token: x', 'stopped')).toBe('[BRIEF_FAILED:unreadable_Unexpected_token_x:stopped]');
    expect(briefFailedTelemetry('respuesta vacía', 'recovered')).toBe('[BRIEF_FAILED:respuesta_vacía:recovered]');
    expect(firstGenerationFailure({ error: 'BRIEF_FAILED' }, 'brief')).toEqual({ messageKey: 'chat.error.briefFailed', errorType: 'generic', retry: 'restart' });
  });
});

describe('Pregunta del final (candado de infraestructura)', () => {
  it('muestra la pregunta y el botón manda la respuesta una sola vez', async () => {
    setForgeLang('es');
    const onSend = vi.fn().mockReturnValue(new Promise(() => {}));
    render(<Host onSend={onSend} initial={[
      { role: 'user', content: 'Una panadería' },
      { role: 'assistant', content: 'Listo.', filesModifiedCount: 3,
        offer: { text: '¿Quieres que tus clientes puedan hacer pedidos en línea? Eso agrega una base de datos al proyecto.',
          action: 'Sí, quiero que mis clientes puedan hacer pedidos en línea', label: 'Sí, agregarlo' } },
    ]} />);
    expect(screen.getByText(/Eso agrega una base de datos/)).toBeTruthy();
    await userEvent.dblClick(screen.getByRole('button', { name: 'Sí, agregarlo' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0][0]).toBe('Sí, quiero que mis clientes puedan hacer pedidos en línea');
  });
});
