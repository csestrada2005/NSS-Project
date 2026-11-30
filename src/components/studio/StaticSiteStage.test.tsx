import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { StaticSiteStage } from './StaticSiteStage';
import type { PanelMode } from './types';

// A3 (2026-11-11): el botón Publicar de un sitio importado no hacía nada porque la rama del estudio para esos proyectos nunca dibujaba
// Ajustes. Este componente es esa decisión, probada: pedir «settings» tiene que MOSTRAR Ajustes; cerrarlo, volver al marco SIN recargarlo.
const Preview = () => <iframe title="marco" data-testid="frame" />;
const Settings = ({ onClose }: { onClose: () => void }) => <div data-testid="ajustes">Ajustes · Publicar<button onClick={onClose}>cerrar</button></div>;

function Harness({ start = 'preview' as PanelMode }) {
  const [mode, setMode] = useState<PanelMode>(start);
  return (
    <>
      <button onClick={() => setMode('settings')}>Publicar</button>
      <StaticSiteStage panelMode={mode} preview={<Preview />} settings={<Settings onClose={() => setMode('preview')} />} />
    </>
  );
}

describe('StaticSiteStage', () => {
  it('en modo vista previa muestra el marco y NO monta Ajustes', () => {
    render(<Harness />);
    expect(screen.getByTestId('frame')).toBeVisible();
    expect(screen.queryByTestId('ajustes')).toBeNull();
  });

  it('al pedir Ajustes (botón Publicar) se ven Ajustes y el marco se oculta sin desmontarse', async () => {
    render(<Harness />);
    const frame = screen.getByTestId('frame');
    await userEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    expect(screen.getByTestId('ajustes')).toBeVisible();
    expect(screen.getByTestId('ajustes')).toHaveTextContent('Publicar');
    expect(frame).not.toBeVisible();                                   // oculto…
    expect(screen.getByTestId('frame')).toBe(frame);                   // …pero el mismo nodo: no se vuelve a cargar
  });

  it('al cerrar Ajustes vuelve el MISMO marco (sin recargar) y Ajustes se desmonta', async () => {
    render(<Harness />);
    const frame = screen.getByTestId('frame');
    await userEvent.click(screen.getByRole('button', { name: 'Publicar' }));
    await userEvent.click(screen.getByRole('button', { name: 'cerrar' }));
    expect(screen.queryByTestId('ajustes')).toBeNull();
    expect(screen.getByTestId('frame')).toBe(frame);
    expect(frame).toBeVisible();
  });

  it('cualquier modo que no sea Ajustes (por ejemplo código) deja el marco a la vista', () => {
    render(<Harness start="code" />);
    expect(screen.getByTestId('frame')).toBeVisible();
    expect(screen.queryByTestId('ajustes')).toBeNull();
  });

  it('WN7: en modo código con panel, se ve el panel y el marco se oculta sin desmontarse', () => {
    const { rerender } = render(<StaticSiteStage panelMode="preview" preview={<Preview />} settings={null} code={<div data-testid="codigo" />} />);
    const frame = screen.getByTestId('frame');
    expect(screen.queryByTestId('codigo')).toBeNull();
    rerender(<StaticSiteStage panelMode="code" preview={<Preview />} settings={null} code={<div data-testid="codigo" />} />);
    expect(screen.getByTestId('codigo')).toBeVisible();
    expect(frame).not.toBeVisible();
    expect(screen.getByTestId('frame')).toBe(frame);
  });
});
