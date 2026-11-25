import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMAGE_READER_SYSTEM, DOCUMENT_READER_SYSTEM } from '../src/utils/attachmentsNote.js';

// 6E · E-B: sitio claro con pocos bloques oscuros, ilustraciones con fondo blanco sin cuadros, logo claro.
const PALETTE = (bg, primary) => [
  '| Token | HSL |', '| --- | --- |',
  `| \`--brand-bg\` | \`${bg}\` |`, '| `--brand-fg` | `210 40% 10%` |', `| \`--brand-primary\` | \`${primary}\` |`,
  '| `--brand-accent` | `192 76% 63%` |', '| `--brand-muted` | `210 20% 55%` |',
].join('\n');
const design = (bg, extra = '') => `- **Art direction:** warm-institutional@1\n${PALETTE(bg, '202 69% 10%')}\n${extra}\n`;
const section = (cls) => `export default function S() { return <section className="${cls}"><h2>x</h2></section>; }\n`;

const URL_SALUD = 'https://x.supabase.co/storage/v1/object/public/p/salud.webp';
const upload = (over = {}) => ({ assetId: 'a1', url: URL_SALUD, name: 'salud.webp', width: 800, height: 600, roles: ['illustration'], note: '', ...over });

test('E-B: el lector anota el fondo de cada imagen (FOR) y el tono de cada documento (TONE)', () => {
  assert.match(IMAGE_READER_SYSTEM, /"FOR: dark"/);
  assert.match(DOCUMENT_READER_SYSTEM, /"TONE: light" or "TONE: dark"/);
  // KIND y ALT siguen siendo las dos últimas líneas
  assert.match(IMAGE_READER_SYSTEM, /Second to last line exactly "KIND/);
});
