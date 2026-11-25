import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// Archivos reales de Priority (ronda 3, priority_3.zip) con los 13 errores conocidos.
const ROOT = join(process.cwd(), 'server', 'fixtures', 'priority', 'p3');
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const load = () => new Map(walk(ROOT).map((f) => [relative(ROOT, f).split(sep).join('/'), readFileSync(f, 'utf8')]));

// Bloque 2 (corrección): UNA bandera de stock para el generador (pool) y el revisor (foto-stock), leída de la ficha.
import { sheetAllowsStock } from '../src/utils/clientSheet.js';
const FICHA = (rules) => `## Ficha del cliente\n\n### Reglas obligatorias\n${rules}\n\n### Textos exactos\n- x\n`;
const POOL = '\n## Approved Image Pool\n\n| URL | alt |\n| https://images.unsplash.com/photo-1?fit=max | a |\n\n## Otro\n';
const HERO = (url) => `export const H = () => <img src="${url}" alt="x" />;`;

test('sheetAllowsStock: la ficha de priority_3 prohíbe stock; sin ficha o sin mención se permite', () => {
  assert.equal(sheetAllowsStock(readFileSync(join(ROOT, 'DESIGN.md'), 'utf8')), false);
  assert.equal(sheetAllowsStock(FICHA('- No usar fotografía de stock')), false);
  assert.equal(sheetAllowsStock(FICHA('- Una sola página, sin menú')), true);
  assert.equal(sheetAllowsStock('# DESIGN.md sin ficha'), true);
});
