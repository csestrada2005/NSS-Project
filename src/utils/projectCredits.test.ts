import { describe, it, expect } from 'vitest';
import { parseCreditsInput, showCredits } from './projectCredits';

describe('projectCredits', () => {
  it('convierte créditos a unidades internas (1 crédito = 100), con coma o punto', () => {
    expect(parseCreditsInput('12.5')).toBe(1250);
    expect(parseCreditsInput(' 30 ')).toBe(3000);
    expect(parseCreditsInput('0,25')).toBe(25);
    expect(parseCreditsInput('0.01')).toBe(1);
  });

  it('rechaza vacío, texto, negativos, cero, más de 2 decimales y montos absurdos', () => {
    for (const bad of ['', '  ', 'abc', '-5', '0', '0.00', '1.234', '1e3', '12.', '.5', '999999999']) expect(parseCreditsInput(bad), bad).toBeNull();
  });

  it('showCredits usa la misma escala del contador del chat', () => {
    expect(showCredits(1250)).toBe('12.5');
    expect(showCredits(0)).toBe('0.0');
    expect(showCredits(5)).toBe('0.1');
  });
});
