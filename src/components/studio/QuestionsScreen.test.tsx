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
    const go = () => screen.getByRole('button', { name: /Continuar/ }) as HTMLButtonElement;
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

  it('P2a: una pregunta de dato trae su porqué, campo libre y «No tengo / no mostrar»; la clave va marcada', () => {
    setForgeLang('es');
    const onDone = vi.fn();
    const data = [
      { id: 'q1', q: '¿Es pre-lanzamiento o campaña en vivo?', options: ['Pre-lanzamiento', 'En vivo', 'Ambas'], why: 'Esto define tu botón principal.', key: true as const },
      { id: 'q2', q: '¿Cuál es tu precio?', options: [], kind: 'data' as const, why: 'Define si el sitio muestra precios.' },
      { id: 'q3', q: '¿Fecha de lanzamiento?', options: [], kind: 'data' as const },
    ];
    render(<QuestionsScreen questions={data} onDone={onDone} />);
    expect(screen.getByText('La que más cambia tu sitio')).toBeTruthy();
    expect(screen.getByText('Esto define tu botón principal.')).toBeTruthy();
    expect(screen.getAllByText('Recomendada')).toHaveLength(1); // las de dato no traen opciones inventadas
    const go = () => screen.getByRole('button', { name: /Continuar/ }) as HTMLButtonElement;
    fireEvent.click(screen.getByLabelText(/Pre-lanzamiento/));
    expect(go().disabled).toBe(true);
    fireEvent.change(screen.getAllByPlaceholderText('Escríbelo aquí')[0], { target: { value: '$450' } });
    expect(go().disabled).toBe(true);
    fireEvent.click(screen.getAllByLabelText('No tengo / no mostrar')[1]);
    expect(go().disabled).toBe(false);
    fireEvent.click(go());
    expect(onDone).toHaveBeenCalledWith(['Pre-lanzamiento', '$450', '__no_data__']);
  });
});
