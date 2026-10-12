import { describe, expect, it } from 'vitest';
import { tokenExpiresSoon } from './SupabaseService';

// "El gafete se renueva solo" (2026-10-13): el token de la sesión se renueva
// antes de usarlo si le queda menos de un minuto.

const jwt = (payload: object) => {
  const b64 = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `header.${b64}.signature`;
};

describe('tokenExpiresSoon', () => {
  const now = 1_800_000_000_000;

  it('caducado o a punto (menos de 60 s): hay que renovar', () => {
    expect(tokenExpiresSoon(jwt({ exp: now / 1000 - 10 }), 60_000, now)).toBe(true);
    expect(tokenExpiresSoon(jwt({ exp: now / 1000 + 30 }), 60_000, now)).toBe(true);
  });

  it('con tiempo de sobra: se usa tal cual', () => {
    expect(tokenExpiresSoon(jwt({ exp: now / 1000 + 3600 }), 60_000, now)).toBe(false);
  });

  it('ilegible o sin exp: no se sabe, se usa tal cual (el 401 lo renovará)', () => {
    expect(tokenExpiresSoon('no-es-un-jwt', 60_000, now)).toBe(false);
    expect(tokenExpiresSoon(jwt({ sub: 'x' }), 60_000, now)).toBe(false);
  });
});
