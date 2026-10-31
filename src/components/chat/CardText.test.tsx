import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { ChatInterface, type Message } from '../ChatInterface';
import { UltimoMensajeCard } from './ResultCards';
import { setForgeLang, t as tr } from '@/i18n/forge/lang';

// Z9 (2026-10-31): el texto de las tarjetas del chat se pinta como lista (un punto por renglón) y en blanco legible.
const POINTS = '- Panel de administración: Leads.\n- Cambié Index.tsx.\n- Agregué la sección Áreas.\n- Conecté el formulario.';

describe('texto de las tarjetas', () => {
  afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });

  it('el aviso de una tarjeta con 4 puntos los pinta en 4 renglones (4 <li>), con el color de texto legible', () => {
    setForgeLang('es');
    const history: Message[] = [
      { role: 'user', content: 'Agrega el pago [MODE:auto]' },
      { role: 'assistant', content: 'Listo.', filesModifiedCount: 1, stepsSnapshot: ['Creando…'], warning: POINTS },
    ];
    const { container } = render(
      <ChatInterface isLoading={false} onSendMessage={() => new Promise(() => {})} selectedElement={null} projectId="p" sendMode="auto" chatHistory={history} />
    );
    const box = container.querySelector('.fc-cuerpo-md');
    expect(box).not.toBeNull();
    expect(box!.querySelectorAll('li')).toHaveLength(4);
    expect(box!.className).toContain('fc-accion-cuerpo');
  });

  it('el último mensaje con varios renglones se ve completo (sin recortar a 3 líneas)', () => {
    setForgeLang('es');
    const { container } = render(<UltimoMensajeCard text={POINTS} onOpenHistory={() => {}} />);
    const box = container.querySelector('.fc-resumen-texto') as HTMLElement;
    expect(box.className).toContain('fc-cuerpo-md');
    expect(box.style.display).not.toBe('-webkit-box');
    expect(box.textContent).toContain('Conecté el formulario.');
  });

  it('el aviso de hechos reescritos no trae ejemplos fijos (origen, tallas, materiales) que no vienen al caso', () => {
    for (const lang of ['es', 'en'] as const) {
      setForgeLang(lang);
      const msg = tr('content.factsReviewed', { count: 2 });
      expect(msg).toContain('2');
      expect(msg).not.toMatch(/origen|tallas|materiales|origin|sizes|materials/i);
    }
    setForgeLang('es');
  });
});
