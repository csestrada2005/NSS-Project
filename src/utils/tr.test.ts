import { describe, it, expect } from 'vitest';
import { tr } from './tr';

describe('tr', () => {
  it('en español traduce los textos que estaban fijos en inglés; en inglés los deja', () => {
    expect(tr('es', 'No projects yet')).toBe('Aún no hay proyectos');
    expect(tr('en', 'No projects yet')).toBe('No projects yet');
  });
  it('un texto que no está en la lista se devuelve tal cual', () => {
    expect(tr('es', 'Algo nuevo')).toBe('Algo nuevo');
  });
});
