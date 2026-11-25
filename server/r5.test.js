import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('R4: los dos avisos de revisión pendiente existen en español e inglés', () => {
  for (const lang of ['es', 'en']) {
    const t = fs.readFileSync(new URL(`../src/i18n/forge/${lang}.ts`, import.meta.url), 'utf8');
    assert.match(t, /'visual\.reviewPending'/);
    assert.match(t, /'visual\.repairPending'/);
  }
});
const CSS = ':root { font-family: Inter, sans-serif; }';
const withMd = (typography) => new Map([
  ['DESIGN.md', `# Design Brief\n\n- **Art direction:** minimal-swiss@1\n\n## Typography\n\n${typography}\n`],
  ['src/index.css', CSS],
]);
