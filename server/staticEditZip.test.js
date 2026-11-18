import test from 'node:test';
import assert from 'node:assert/strict';
import { systemPrompt } from './staticEdit.js';

test('el editor manda a Ajustes → Diseño cuando le ofrecen un ZIP, con o sin fotos adjuntas', () => {
  for (const p of [systemPrompt(false), systemPrompt(true)]) assert.match(p, /Ajustes → Diseño → Reemplazar diseño/);
});
