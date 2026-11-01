import { describe, expect, it, vi, beforeAll } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SheetScreen, SheetLoading } from './SheetScreen';
import { setForgeLang } from '@/i18n/forge/lang';
import type { ClientSheet } from '@/utils/sheetRefiner.js';

// 6D-P/P3 (2026-10-29): pantalla «Tu Prompt».
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} } as never;
});

const sheet = (): ClientSheet => ({
  what: [{ t: 'Aseguradora para familias', o: 'cliente' }],
  facts: [{ t: 'Teléfono 55 1234 5678', o: 'archivo:brief.pdf' }],
  rules: [{ t: 'Una sola página, sin menú', o: 'cliente' }],
  exact: [{ t: 'Bienestar para tu futuro', o: 'archivo:brief.pdf' }],
  structure: [{ section: 'Hero', lines: [{ t: 'Protege lo que más quieres', o: 'propuesta' }, { t: 'Cotiza con nosotros', o: 'propuesta' }] }],
  invented: [],
  never: [{ t: 'Sin testimonios inventados', o: 'propuesta' }],
  pending: [{ t: '¿Cuál es tu horario?' }, { t: '¿Tienes dirección?' }],
});

describe('Tu Prompt (pantalla de la ficha)', () => {
  it('A7: dice qué letra libre sustituye a la de paga que pide el manual; sin sustitución no hay aviso', () => {
    setForgeLang('es');
    const { unmount } = render(<SheetScreen sheet={sheet()} fontNotes={[{ from: 'Gotham Black', paid: 'Gotham', to: 'Montserrat', weight: 900 }]} onDone={() => {}} />);
    expect(screen.getByTestId('sheet-font-note').textContent).toBe('Tu manual pide Gotham Black; usamos Montserrat 900 porque Gotham no tiene licencia web.');
    unmount();
    render(<SheetScreen sheet={sheet()} onDone={() => {}} />);
    expect(screen.queryByTestId('sheet-font-note')).toBeNull();
  });

  it('muestra el origen de cada línea y cuántos textos propuestos quedan por revisar', () => {
    setForgeLang('es');
    render(<SheetScreen sheet={sheet()} onDone={() => {}} />);
    expect(screen.getByText('Tu Prompt')).toBeTruthy();
    expect(screen.getAllByText('Lo dijiste tú').length).toBe(2);
    expect(screen.getAllByText('Viene de tu archivo').length).toBe(2);
    expect(screen.getAllByText('Te lo propongo').length).toBe(3);
    expect(screen.getByTestId('sheet-counter').textContent).toBe('3 textos propuestos por revisar');
  });

  it('editar o confirmar una propuesta la vuelve del dueño y baja el contador; el cuadro no pierde el foco al teclear', () => {
    setForgeLang('es');
    const onDone = vi.fn();
    render(<SheetScreen sheet={sheet()} onDone={onDone} />);
    const box = screen.getByDisplayValue('Protege lo que más quieres') as HTMLTextAreaElement;
    box.focus();
    fireEvent.change(box, { target: { value: 'Protege lo que más amas' } });
    expect(document.activeElement).toBe(screen.getByDisplayValue('Protege lo que más amas'));
    expect(screen.getByTestId('sheet-counter').textContent).toBe('2 textos propuestos por revisar');
    fireEvent.click(screen.getAllByText('Está bien')[0]);
    expect(screen.getByTestId('sheet-counter').textContent).toBe('1 texto propuesto por revisar');
    fireEvent.click(screen.getByRole('button', { name: /Aprobar y ver estilos/ }));
    const out = onDone.mock.calls[0][0] as ClientSheet;
    expect(out.structure[0].lines).toEqual([{ t: 'Protege lo que más amas', o: 'cliente' }, { t: 'Cotiza con nosotros', o: 'cliente' }]);
    expect(out.never[0].o).toBe('propuesta'); // la que nadie tocó sigue siendo propuesta
  });

  it('quitar una línea la saca; los Pendientes llenos entran a Datos como del dueño y los vacíos se quedan pendientes', () => {
    setForgeLang('es');
    const onDone = vi.fn();
    render(<SheetScreen sheet={sheet()} onDone={onDone} />);
    fireEvent.click(screen.getAllByLabelText('Quitar')[0]); // la primera línea (Qué es)
    fireEvent.change(screen.getAllByPlaceholderText('Tu respuesta')[0], { target: { value: 'Lunes a viernes de 9 a 6' } });
    fireEvent.click(screen.getByRole('button', { name: /Aprobar y ver estilos/ }));
    const out = onDone.mock.calls[0][0] as ClientSheet;
    expect(out.what).toEqual([]);
    expect(out.facts.map((l) => l.t)).toEqual(['Teléfono 55 1234 5678', 'Cuál es tu horario: Lunes a viernes de 9 a 6']);
    expect(out.facts[1].o).toBe('cliente');
    expect(out.pending).toEqual([{ t: '¿Tienes dirección?' }]);
  });

  it('aprobar solo cuenta una vez y todo sale en inglés con el idioma en inglés', () => {
    setForgeLang('en');
    const onDone = vi.fn();
    render(<SheetScreen sheet={sheet()} onDone={onDone} />);
    expect(screen.getByText('Your Prompt')).toBeTruthy();
    expect(screen.getAllByText('My suggestion').length).toBe(3);
    const go = screen.getByRole('button', { name: /Approve and see styles/ });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(onDone).toHaveBeenCalledTimes(1);
    setForgeLang('es');
  });

  it('la espera dice que se está armando el prompt', () => {
    setForgeLang('es');
    render(<SheetLoading />);
    expect(screen.getByRole('status').textContent).toContain('Armando tu prompt');
  });

  // Z6/G: la espera se lee desde lejos: texto del color principal (no el gris apagado) y tamaño de lectura.
  it('la espera usa texto legible, no el gris apagado', () => {
    setForgeLang('es');
    render(<SheetLoading />);
    const p = screen.getByText(/Armando tu prompt/);
    expect(p.className).toContain('text-foreground');
    expect(p.className).not.toContain('text-muted-foreground');
  });

  // Z9: idéntica a «Generando tu proyecto»: la misma barra y el paso en curso.
  it('la espera es la misma pantalla que la de generar: barra y paso en curso', () => {
    setForgeLang('es');
    render(<SheetLoading />);
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.getByText('Escribiendo tu ficha con lo que me diste')).toBeTruthy();
  });
});
