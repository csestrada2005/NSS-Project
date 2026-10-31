import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PREVIEW_CLIENT_SCRIPT } from './compiler.js';

// 6D-Z/Z5 (2026-10-31): el script que corre dentro del iframe de la vista previa arranca con los avisos pendientes APAGADOS.
function boot() {
  const listeners = [];
  const style = { id: '', textContent: '', disabled: false };
  const noop = () => {};
  const document = {
    createElement: () => style,
    head: { appendChild: noop },
    documentElement: { appendChild: noop },
    body: {},
    addEventListener: noop,
    querySelectorAll: () => [],
    getElementById: () => style,
  };
  const window = { addEventListener: (t, fn) => listeners.push([t, fn]), parent: { postMessage: noop }, location: { href: 'about:srcdoc' }, getComputedStyle: () => ({}) };
  new Function('window', 'document', PREVIEW_CLIENT_SCRIPT.replace(/^[\s\S]*?\(function\(\) \{/, '(function() {'))(window, document);
  const send = (data) => listeners.filter(([t]) => t === 'message').forEach(([, fn]) => fn({ data }));
  return { style, send };
}

test('arranca con los avisos apagados y set-pending los enciende y apaga', () => {
  const { style, send } = boot();
  assert.equal(style.id, '__wyrd-pending-off');
  assert.equal(style.disabled, false);
  assert.match(style.textContent, /\[data-pending-cta\]\{display:none!important\}/);
  assert.match(style.textContent, /\[data-pending\]\{border-bottom:0!important;font-style:normal!important\}/);
  send({ type: 'set-pending', show: true });
  assert.equal(style.disabled, true);
  send({ type: 'set-pending', show: false });
  assert.equal(style.disabled, false);
});

test('set-mode sigue funcionando junto al nuevo mensaje', () => {
  const { style, send } = boot();
  send({ type: 'set-mode', mode: 'interaction' });
  assert.equal(style.disabled, false);
});
