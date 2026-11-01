#!/usr/bin/env node
// Wyrd · revisión automática después de generar un sitio, desde la terminal.
// Uso: node qa/wyrd-checks.mjs <carpeta-del-proyecto> [--allow-stock]
// Sale con código 1 si hay algún ERROR. Los AVISOS no bloquean.
// Envoltorio delgado: lee la carpeta a un mapa { ruta: contenido } y llama al MISMO módulo que usa el orquestador
// (src/utils/wyrdChecks.js). Las reglas viven solo allí.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { checkProject, errorsOf } from '../src/utils/wyrdChecks.js';

const root = process.argv[2];
const allowStock = process.argv.includes('--allow-stock');
if (!root) {
  console.error('Uso: node qa/wyrd-checks.mjs <carpeta-del-proyecto> [--allow-stock]');
  process.exit(2);
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === 'node_modules' || name.startsWith('.')) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const files = new Map(
  walk(join(root, 'src'))
    .filter((f) => /\.(tsx?|css)$/.test(f))
    .map((f) => [relative(root, f).split('\\').join('/'), readFileSync(f, 'utf8')]),
);

// DESIGN.md lleva la ficha y el pool de fotos: de ahí sale la regla de stock (la misma que usa el orquestador).
if (existsSync(join(root, 'DESIGN.md'))) files.set('DESIGN.md', readFileSync(join(root, 'DESIGN.md'), 'utf8'));

const findings = checkProject(files, { allowStock });
for (const x of findings) console.log(`${x.level.padEnd(5)} [${x.rule}] ${x.file}:${x.line}  ${x.msg}`);
const errors = errorsOf(findings).length;
console.log(`\n${errors} errores, ${findings.length - errors} avisos.`);
process.exit(errors ? 1 : 0);
