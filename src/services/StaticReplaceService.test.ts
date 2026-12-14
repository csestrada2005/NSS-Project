import { describe, expect, it, vi } from 'vitest';

const status = vi.hoisted(() => vi.fn());
vi.mock('./PlatformService', () => ({ platformService: { staticReplaceStatus: status } }));

import { reconnectText, waitDesignJob, type ReplaceReport } from './StaticReplaceService';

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

describe('waitDesignJob', () => {
  const job = (state: string, done = 0) => ({ backup: null, job: { kind: 'apply', state, done, total: 3 } });
  it('sigue preguntando aunque se corte la red, da el avance y devuelve cómo terminó', async () => {
    status.mockReset().mockResolvedValueOnce(job('running', 1)).mockResolvedValueOnce(null).mockResolvedValueOnce(job('running', 2)).mockResolvedValueOnce(job('ok', 3));
    const seen: number[] = [];
    const end = await waitDesignJob('p1', (d) => seen.push(d), 0);
    expect([end.state, seen]).toEqual(['ok', [1, 2]]);
  });
  it('si el servidor contesta pero ya no conoce el trabajo, se reinició: INTERRUPTED', async () => {
    status.mockReset().mockResolvedValueOnce({ backup: null, job: null });
    await expect(waitDesignJob('p1', () => {}, 0)).rejects.toMatchObject({ code: 'INTERRUPTED' });
  });
});
