import { describe, it, expect } from 'vitest';
import { acceptPreviewMessage } from './previewBridge';

const frame = {};
describe('acceptPreviewMessage', () => {
  it('ignora mensajes que no vienen de la ventana del marco', () => {
    expect(acceptPreviewMessage({ source: {}, data: { wyrd: 'preview-report', errors: ['x'] } }, frame)).toBeNull();
    expect(acceptPreviewMessage({ source: null, data: { wyrd: 'preview-report', errors: [] } }, null)).toBeNull();
  });
  it('ignora formas raras', () => {
    for (const data of [null, 'texto', 5, {}, { wyrd: 'otra' }, { wyrd: 'preview-report', errors: 'no' }, { wyrd: 'check-results', id: 1, results: [] }, { wyrd: 'check-results', id: 'a', results: [{ type: 'click', selector: 'a', ok: 'si' }] }]) {
      expect(acceptPreviewMessage({ source: frame, data }, frame)).toBeNull();
    }
  });
  it('recorta: 10 errores, 300 caracteres, solo texto', () => {
    const m = acceptPreviewMessage({ source: frame, data: { wyrd: 'preview-report', errors: [...Array(15).fill('x'.repeat(500)), 7] } }, frame);
    expect(m).toEqual({ kind: 'report', errors: Array(10).fill('x'.repeat(300)) });
  });
  it('resultados: máximo 5, selector recortado', () => {
    const results = Array.from({ length: 8 }, () => ({ type: 'click', selector: 's'.repeat(400), ok: true }));
    const m = acceptPreviewMessage({ source: frame, data: { wyrd: 'check-results', id: 'abc', results } }, frame);
    expect(m && m.kind === 'results' && m.results.length).toBe(5);
    expect(m && m.kind === 'results' && m.results[0].selector.length).toBe(200);
  });
});
