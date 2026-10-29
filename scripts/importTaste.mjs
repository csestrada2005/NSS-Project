// 6D-L: importa Taste Skill (MIT) como DATOS. Se corre a mano, una vez: `node scripts/importTaste.mjs`.
// Sin dependencia en ejecución: deja JSON recortados en src/data/taste/ junto al aviso de licencia.
// Qué quita: los números de sus planos (px, %, clamp…); solo quedan idea, condición y tono.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMIT = '12af471';
const RAW = `https://raw.githubusercontent.com/leonxlnx/taste-skill/${COMMIT}`;
const LIB = `${RAW}/skills/taste-skill/library`;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'taste');

const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
};
const getJson = async (name) => JSON.parse(await get(`${LIB}/${name}.json`));

// Una frase con medidas (px, %, clamp, columnas, cifras) no entra: es plano, no concepto.
const hasNumbers = (s) => /\d|clamp\(|\bvw\b|\bvh\b|\bpx\b|%/i.test(s);
const tone = (text) => String(text ?? '').split(/(?<=[.!?])\s+/).filter((s) => s && !hasNumbers(s)).slice(0, 3).join(' ').trim();

// ñ y acentos: la familia debe tener subconjunto «latin» en los metadatos públicos de Google Fonts.
async function hasLatin(family) {
  const slug = family.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const dir of ['ofl', 'apache', 'ufl']) {
    try {
      const meta = await get(`https://raw.githubusercontent.com/google/fonts/main/${dir}/${slug}/METADATA.pb`);
      return /subsets:\s*"latin"/.test(meta);
    } catch { /* probar el siguiente directorio */ }
  }
  return false; // sin dato: queda fuera, no dentro
}

const [directions, palettes, heroes, type, license] = await Promise.all([
  getJson('directions'), getJson('palettes'), getJson('heroes'), getJson('type'), get(`${RAW}/LICENSE`),
]);

const outDirections = directions.map((d) => ({
  id: d.id, name: d.name, tones: d.tones, sectors: d.sectors, needs: d.needs,
  typeClasses: d.typeClasses, paletteTags: d.paletteTags, idea: tone(d.idea),
}));

const outPalettes = palettes.map((p) => ({
  id: p.id, name: p.name, tags: p.tags,
  colors: { bg: p.bg, surface: p.surface, ink: p.ink, muted: p.muted, accent: p.accent, accentInk: p.accentInk },
  note: tone(p.note),
}));

const outHeroes = heroes.map((h) => ({
  id: h.id, name: h.name, archetype: h.archetype, directions: h.directions, needs: h.needs, idea: tone(h.blueprint),
}));

const googlePairs = type.filter((t) => t.display?.source === 'google' && t.text?.source === 'google');
const outFonts = [];
const droppedFonts = [];
for (const t of googlePairs) {
  const ok = (await hasLatin(t.display.family)) && (await hasLatin(t.text.family));
  if (!ok) { droppedFonts.push(t.id); continue; }
  outFonts.push({
    id: t.id, class: t.class,
    heading: { family: t.display.family, weights: t.display.weights },
    body: { family: t.text.family, weights: t.text.weights },
  });
}

await mkdir(OUT, { recursive: true });
// .js (no .json) para importarlo igual desde Vite y desde las pruebas de Node.
const write = (name, data) => writeFile(join(OUT, name.replace('.json', '.js')),
  `// Generado por scripts/importTaste.mjs (Taste Skill, MIT, commit ${COMMIT}). No editar a mano.\nexport default ${JSON.stringify(data, null, 2)};\n`);
await Promise.all([
  write('directions.json', outDirections), write('palettes.json', outPalettes),
  write('heroes.json', outHeroes), write('fonts.json', outFonts),
  writeFile(join(OUT, 'LICENSE-taste-skill.txt'),
    `Datos importados de https://github.com/leonxlnx/taste-skill (commit ${COMMIT}) con scripts/importTaste.mjs.\n` +
    `Se quitaron las medidas de sus planos. Licencia original (MIT):\n\n${license}`),
]);
console.log(`directions ${outDirections.length} · palettes ${outPalettes.length} · heroes ${outHeroes.length} · fonts ${outFonts.length}/${googlePairs.length} (fuera: ${droppedFonts.join(', ') || 'ninguna'})`);
