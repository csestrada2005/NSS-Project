import { describe, expect, it, vi, beforeAll } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QuestionsScreen } from './QuestionsScreen';
import { setForgeLang } from '@/i18n/forge/lang';

// 6D-2 (2026-10-28): pantalla de preguntas antes de los estilos.
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} } as never;
});

const questions = [
  { id: 'q1', q: '¿Aceptas reservas en línea?', options: ['Sí, en línea', 'Solo por teléfono', 'Ambas'] },
  { id: 'q2', q: '¿Cómo quieres llamar a tus clientes?', options: ['Pacientes', 'Clientes', 'Socios'] },
];

describe('Preguntas antes de los estilos', () => {
  it('sin saltar: Continuar se habilita al contestar todas y la respuesta escrita viaja', () => {
    setForgeLang('es');
    const onDone = vi.fn();
    render(<QuestionsScreen questions={questions} onDone={onDone} />);
    expect(screen.queryByText(/salta/i)).toBeNull();
    expect(screen.getAllByText('Otra respuesta')).toHaveLength(2);
    expect(screen.getAllByText('Recomendada')).toHaveLength(2);
    expect(screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0);
    const go = () => screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement;
    expect(go().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Sí, en línea/));
    expect(go().disabled).toBe(true);
    fireEvent.click(screen.getAllByLabelText('Otra respuesta')[1]);
    expect(go().disabled).toBe(true); // "otra respuesta" vacía no cuenta
    fireEvent.change(screen.getByPlaceholderText('Escribe tu propia respuesta'), { target: { value: 'Alumnos' } });
    expect(go().disabled).toBe(false);
    fireEvent.click(go());
    fireEvent.click(go());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(['Sí, en línea', 'Alumnos']);
  });
});
