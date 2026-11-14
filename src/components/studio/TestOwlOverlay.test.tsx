import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TestOwlOverlay } from './TestOwlOverlay';

vi.mock('../brand/WyrdOwlLazy', () => ({ WyrdOwl: () => <div data-testid="owl" /> }));

describe('TestOwlOverlay', () => {
  it('muestra el paso actual COMPLETO (varias líneas si no cabe), Detener funciona y se puede pasar a la otra esquina', async () => {
    const onStop = vi.fn();
    render(<TestOwlOverlay step="Elegí Plata" stopping={false} onStop={onStop} />);
    expect(screen.getByTestId('owl')).toBeTruthy();
    const step = screen.getByTestId('test-owl-step');
    expect(step.textContent).toBe('Elegí Plata');
    expect(step.className).not.toContain('truncate');   // B5.1: el globo crece, sin puntos suspensivos
    const globe = step.parentElement as HTMLElement;
    expect(globe.style.maxWidth).toBe('280px');
    const box = screen.getByTestId('test-owl');
    expect(box.getAttribute('data-corner')).toBe('right');
    await userEvent.click(screen.getByRole('button', { name: /otra esquina|other corner/i }));
    expect(box.getAttribute('data-corner')).toBe('left');
    await userEvent.click(screen.getByRole('button', { name: /detener|stop/i }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });
  it('mientras se detiene no se puede volver a pulsar, y sin paso dice que está probando', () => {
    const { rerender } = render(<TestOwlOverlay step="" stopping={false} onStop={() => {}} />);
    expect(screen.getByTestId('test-owl-step').textContent).toMatch(/Probando|Testing/);
    rerender(<TestOwlOverlay step="x" stopping onStop={() => {}} />);
    expect((screen.getByRole('button', { name: /detener|stop/i }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('B5.1: un paso largo se muestra entero', () => {
    const largo = 'Revisando que el botón de registro abra la ventana y que el formulario pida el correo y la contraseña de cada cliente';
    render(<TestOwlOverlay step={largo} stopping={false} onStop={() => {}} />);
    expect(screen.getByTestId('test-owl-step').textContent).toBe(largo);
  });
});
