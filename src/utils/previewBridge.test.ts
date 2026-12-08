import { describe, it, expect } from 'vitest';
import { acceptPreviewMessage, pageUrl } from './previewBridge';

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
  it('B5: probe-ready trae la ruta de la página; una ruta rara se ignora (el aviso sigue valiendo)', () => {
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'probe-ready', path: '/contacto.html' } }, frame)).toEqual({ kind: 'ready', path: '/contacto.html' });
    for (const path of ['//evil.test/x', 'http://evil.test/', 5, 'x'.repeat(301), undefined]) {
      expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'probe-ready', path } }, frame)).toEqual({ kind: 'ready' });
    }
  });
  it('B5: pageUrl pone la ruta en la dirección del sitio y nunca sale de su origen', () => {
    expect(pageUrl('https://tok.preview.test/', '/contacto.html')).toBe('https://tok.preview.test/contacto.html');
    expect(pageUrl('https://tok.preview.test/', '/')).toBe('https://tok.preview.test/');
    expect(pageUrl('https://tok.preview.test/', '//evil.test/x')).toBe('https://tok.preview.test/');
    expect(pageUrl('no es una url', '/a.html')).toBe('no es una url');
  });
  it('B4: probe-ready, snapshot y acción; ignora formas raras o un snapshot de más de 20 KB', () => {
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'probe-ready' } }, frame)).toEqual({ kind: 'ready' });
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'snapshot-result', id: 's', snapshot: { path: '/' } } }, frame)).toEqual({ kind: 'snapshot', id: 's', snapshot: { path: '/' } });
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'snapshot-result', id: 's', snapshot: { text: 'x'.repeat(21 * 1024) } } }, frame)).toBeNull();
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'snapshot-result', id: 's', snapshot: [] } }, frame)).toBeNull();
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'act-result', id: 'a', ok: true, note: 'n'.repeat(500) } }, frame)).toEqual({ kind: 'act', id: 'a', ok: true, note: 'n'.repeat(200) });
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'act-result', id: 'a', ok: 'si' } }, frame)).toBeNull();
    expect(acceptPreviewMessage({ source: {}, data: { wyrd: 'probe-ready' } }, frame)).toBeNull();
  });
});

describe('E1: elemento señalado', () => {
  const frame = {};
  const ok = { tag: 'button', id: 'a', classes: ['x', 'y', 'c', 'd', 'e', 'f', 'g', 'h'], text: 'Arma tu pedido '.repeat(20), path: '/', selector: 'button', html: 'h'.repeat(500), box: { x: 1.4, y: 2, w: 3, h: 4 } };
  it('recorta texto, clases y html, y redondea la caja', () => {
    const m = acceptPreviewMessage({ source: frame, data: { wyrd: 'select-result', target: ok } }, frame);
    expect(m?.kind).toBe('select');
    if (m?.kind !== 'select') return;
    expect(m.target.text.length).toBe(120);
    expect(m.target.classes).toHaveLength(6);
    expect(m.target.html).toHaveLength(300);
    expect(m.target.box.x).toBe(1);
  });
  it('rechaza etiquetas raras y mensajes de otra ventana', () => {
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'select-result', target: { ...ok, tag: '<img onerror>' } } }, frame)).toBeNull();
    expect(acceptPreviewMessage({ source: {}, data: { wyrd: 'select-result', target: ok } }, frame)).toBeNull();
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'select-end' } }, frame)).toEqual({ kind: 'selectEnd' });
    expect(acceptPreviewMessage({ source: frame, data: { wyrd: 'chat-hotkey' } }, frame)).toEqual({ kind: 'chatHotkey' });
    expect(acceptPreviewMessage({ source: {}, data: { wyrd: 'chat-hotkey' } }, frame)).toBeNull();
  });
});
