import { describe, expect, it } from 'vitest';
import { reconnectText, type ReplaceReport } from './StaticReplaceService';

const base: ReplaceReport = {
  pages: { removed: [], added: [], kept: [] },
  kept: { db: true, tables: [], ai: [], google: false, domain: null, preview: true, clientCopy: true },
  lost: [], markers: { envio: 0, cuentas: 0, pedido: 0 }, files: 1,
};

describe('reconnectText', () => {
  it('sin conexiones perdidas no escribe nada', () => expect(reconnectText(base)).toBe(''));

  it('nombra cada conexión perdida y las marcas del zip nuevo', () => {
    const text = reconnectText({
      ...base,
      lost: [{ key: 'table:mensajes', label: 'La tabla «mensajes»', kind: 'table', name: 'mensajes', filesNow: 1 }, { key: 'ai:dudas', label: 'La función de IA «dudas»', kind: 'ai', name: 'dudas', filesNow: 2 }],
      markers: { envio: 1, cuentas: 2, pedido: 3 },
    });
    expect(text).toContain('la tabla «mensajes»');
    expect(text).toContain('la función de IA «dudas»');
    expect(text).toContain('1 marca(s) «// WYRD: conectar envío»');
    expect(text).toContain('2 «// WYRD: conectar cuentas»');
    expect(text).toContain('3 «// WYRD: conectar pedido»');
    expect(text).toContain('no crees nuevas');
  });
});
