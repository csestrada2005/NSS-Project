import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Button } from './button';
import { Input } from './input';

// El estilo «papel y tinta» (neoPaper.css) distingue los botones por estas marcas, no por las clases de Tailwind.
describe('marcas para el estilo', () => {
  it('Button lleva data-slot y su variante (por defecto «default»)', () => {
    render(<><Button>A</Button><Button variant="outline">B</Button><Button variant="destructive">C</Button><Button variant="ghost">D</Button></>);
    expect(screen.getByText('A').getAttribute('data-slot')).toBe('button');
    expect(['A', 'B', 'C', 'D'].map((t) => screen.getByText(t).getAttribute('data-variant'))).toEqual(['default', 'outline', 'destructive', 'ghost']);
  });

  it('con asChild la marca pasa al elemento hijo', () => {
    render(<Button asChild variant="secondary"><a href="/x">Ir</a></Button>);
    const a = screen.getByText('Ir');
    expect([a.tagName, a.getAttribute('data-slot'), a.getAttribute('data-variant')]).toEqual(['A', 'button', 'secondary']);
  });

  it('Input lleva data-slot y conserva sus clases y atributos', () => {
    render(<Input placeholder="Concepto" className="extra" />);
    const i = screen.getByPlaceholderText('Concepto');
    expect(i.getAttribute('data-slot')).toBe('input');
    expect(i.className).toContain('extra');
  });
});
