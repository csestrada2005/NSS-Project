import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '@tailwindcss/node';
const hsl = (s) => { const [h, sat, l] = s.match(/[\d.]+/g).map(Number); return { h, s: sat, l }; };

// El preview mete el @theme en <style type="text/tailwindcss"> (el motor del
// navegador ignora @theme en un <style> normal); el publicado lo compila tal cual.
import { splitThemeBlocks } from './compiler.js';
test('el preview separa los bloques @theme del CSS normal', () => {
  const { theme, rest } = splitThemeBlocks(':root{--a:1}\n@theme { --radius-*: initial; --radius-lg: 0px; }\nh1{color:red}');
  assert.equal(theme, '@theme { --radius-*: initial; --radius-lg: 0px; }');
  assert.doesNotMatch(rest, /@theme/);
  assert.match(rest, /h1\{color:red\}/);
});
import { toTailwindV4Css } from '../src/utils/deployTailwind.js';

const designMd = (primary) => [
  '- **Art direction:** dark-cinematic@1',
  '- **Headings:** Big Shoulders Display',
  '| Variable | HSL |', '| --- | --- |',
  '| `--brand-bg` | `160 40% 5%` |', '| `--brand-fg` | `150 15% 93%` |',
  `| \`--brand-primary\` | \`${primary}\` |`, '| `--brand-accent` | `0 72% 51%` |', '| `--brand-muted` | `150 12% 50%` |',
].join('\n');
