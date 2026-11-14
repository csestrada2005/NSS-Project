import { describe, it, expect } from 'vitest';
import { staticVerbKey } from './staticVerb';
import { es } from '@/i18n/forge/es';
import { en } from '@/i18n/forge/en';

describe('staticVerbKey', () => {
  it('un retoque normal → Pensando; nunca «Aplicando el cambio» ni «Creando»', () => {
    const k = staticVerbKey({ message: 'cambia el título' });
    expect(k).toBe('studio.static.thinking');
    expect([es[k], en[k]]).toEqual(['Pensando…', 'Thinking…']);
    expect(en[k]).not.toMatch(/Creat/);
  });
  it('una prueba → Probando', () => {
    const k = staticVerbKey({ message: 'Probar: el carrito' });
    expect([es[k], en[k]]).toEqual(['Probando…', 'Testing…']);
  });
  it('sin la prueba encendida, «Probar: …» es un retoque más', () => {
    expect(staticVerbKey({ message: 'Probar: el carrito', testOn: false })).toBe('studio.static.thinking');
  });
  it('el arreglo automático de B3 y el botón Arreglar → Arreglando', () => {
    for (const a of [{ message: 'x', repair: true }, { message: 'Arregla lo que falló en la prueba:', isFix: true }]) {
      const k = staticVerbKey(a);
      expect([es[k], en[k]]).toEqual(['Arreglando…', 'Fixing…']);
    }
  });
  it('el carril generated conserva sus verbos', () => {
    expect(es['chat.verb.create']).toBe('Creando');
    expect(es['chat.verb.modify']).toBe('Actualizando');
    expect(es['chat.verb.delete']).toBe('Borrando');
  });
});
