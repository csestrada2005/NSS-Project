// Wyrd · revisión automática después de generar un sitio (qa/WYRD_REFINADOR_Y_GENERADOR.md, sección C).
// UN solo lugar para las reglas: funciones puras que reciben un mapa { ruta: contenido } y regresan los hallazgos.
// Las usan el orquestador (con finalFiles) y el CLI qa/wyrd-checks.mjs (con una carpeta leída a un mapa). Nada de disco ni de red.
// Regla nueva = se agrega aquí, con su test; nunca en otra copia.

import { sheetAllowsStock } from './clientSheet.js';

/** Las URLs del «Approved Image Pool» de DESIGN.md (sin parámetros): lo único de stock que se acepta cuando la ficha no lo prohíbe. */
function poolUrls(designMd) {
  const at = designMd.indexOf('## Approved Image Pool');
  if (at === -1) return new Set();
  const end = designMd.indexOf('\n## ', at + 5);
  return new Set((designMd.slice(at, end === -1 ? designMd.length : end).match(/https?:\/\/[^\s|)"']+/g) ?? []).map((u) => u.split('?')[0]));
}

/** Las rutas se comparan siempre con "/" (en Windows el CLI traería "\"). */
const norm = (p) => String(p).replace(/\\/g, '/');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
// Quita comentarios para no marcar texto que nunca se ve.
const stripComments = (t) =>
  t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
   .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, (m) => m.replace(/[^\n]/g, ' '))
   .replace(/(^|[^:])\/\/.*$/gm, (m, p) => p + ' '.repeat(m.length - p.length));

const PLACEHOLDER = /(Próximamente|en cuanto el cliente|pendiente de provisión|texto a definir|App Name|>\s*Home\s*<|Lorem ipsum|\bTODO\b|\bTBD\b|placeholder)/g;
const PLACEHOLDER_CI = /(próximamente|en cuanto el cliente|pendiente de provisión|texto a definir|lorem ipsum)/gi;

/**
 * @param {Map<string,string> | Record<string,string>} input  mapa de archivos del proyecto
 * @param {{ allowStock?: boolean }} [opts]  allowStock:true = no revisar stock (CLI --allow-stock). Si no, manda DESIGN.md: la ficha prohíbe stock → toda URL de stock es error; no lo prohíbe → solo vale el pool aprobado.
 * @returns {{ level: 'ERROR'|'AVISO', rule: string, file: string, line: number, msg: string }[]}
 */
export function checkProject(input, opts = {}) {
  const entries = input instanceof Map ? [...input] : Object.entries(input ?? {});
  const content = new Map(entries.map(([p, c]) => [norm(p), String(c ?? '')]));
  const files = [...content.keys()].filter((f) => f.startsWith('src/') && /\.(tsx?|css)$/.test(f)).sort();
  const read = (f) => content.get(f);
  // Los kits y componentes base los mantiene Wyrd; se revisa lo que escribe la IA.
  const generated = files.filter((f) => !/^src\/(kits|modules|components\/ui)\//.test(f));

  const findings = [];
  const add = (level, rule, file, line, msg) => findings.push({ level, rule, file, line, msg });

  // R1 · Transparencia escrita como entero: hsl(var(--x)/5) = opacidad 100 %, no 5 %.
  for (const f of generated) {
    const t = read(f);
    for (const m of t.matchAll(/hsl\(\s*var\(--[\w-]+\)\s*\/\s*(\d+(?:\.\d+)?)(%?)\s*\)/g)) {
      const n = Number(m[1]);
      if (!m[2] && n > 1) {
        add('ERROR', 'alpha-entero', f, lineOf(t, m.index),
          `${m[0]} pinta el color sólido (alpha ${n} se recorta a 1). Debe ser /${(n / 100).toFixed(2).replace(/0+$/, '')} o /${n}%.`);
      }
    }
  }

  // R2 · Fotos de stock cuando el brief las prohíbe.
  if (opts.allowStock !== true) {
    const md = content.get('DESIGN.md') ?? '';
    const forbidden = !sheetAllowsStock(md);
    const pool = forbidden ? new Set() : poolUrls(md);
    for (const f of generated) {
      const t = stripComments(read(f));
      for (const m of t.matchAll(/https?:\/\/(images\.unsplash\.com|[\w.]*pexels\.com|[\w.]*pixabay\.com|[\w.]*shutterstock\.com|[\w.]*istockphoto\.com)[^\s"'`)]*/g)) {
        if (pool.has(m[0].split('?')[0])) continue;
        add('ERROR', 'foto-stock', f, lineOf(t, m.index), forbidden
          ? `Imagen de stock (${m[1]}) y la ficha las prohíbe. Usa un asset del cliente o deja la zona sin foto.`
          : `Imagen de stock (${m[1]}) que no está en el pool aprobado de DESIGN.md. Usa una del pool, un asset del cliente o deja la zona sin foto.`);
      }
    }
  }

  // R3 · Texto interno o de plantilla visible para el público.
  // Un archivo que nadie importa no se ve en el sitio: se reporta como aviso, no como error.
  const isMounted = (f) => {
    const base = f.split('/').pop().replace(/\.tsx?$/, '');
    return /(^|\/)pages\//.test(f) || /(^|\/)App\.tsx$/.test(f) ||
      files.some((o) => o !== f && new RegExp(`from ['"][^'"]*/${base}['"]`).test(read(o)));
  };
  for (const f of generated) {
    if (f.endsWith('.css')) continue;
    const t = stripComments(read(f));
    const level = isMounted(f) ? 'ERROR' : 'AVISO';
    const seen = new Set();
    for (const m of [...t.matchAll(PLACEHOLDER), ...t.matchAll(PLACEHOLDER_CI)]) {
      if (seen.has(m.index)) continue;
      seen.add(m.index);
      // Atributos placeholder="" de inputs sí son válidos.
      if (/placeholder/i.test(m[1]) && /placeholder[=:]/i.test(t.slice(m.index, m.index + 14))) continue;
      add(level, 'texto-interno', f, lineOf(t, m.index),
        level === 'ERROR'
          ? `"${m[1]}" se vería en el sitio. Si falta el dato, la pieza no se muestra.`
          : `"${m[1]}" en un archivo que nadie monta: bórralo para que no regrese.`);
    }
  }

  // R4 · Datos con imagen que ningún componente usa (se hardcodean con llaves que no existen).
  const dataFiles = files.filter((f) => /^src\/data\/[^/]+\.ts$/.test(f));
  for (const df of dataFiles) {
    const t = read(df);
    if (!/"image"\s*:\s*"https?:/.test(t)) continue;
    const exportNames = [...t.matchAll(/export const (\w+)\s*:/g)].map((m) => m[1]);
    const consumers = generated.filter((f) => exportNames.some((n) => new RegExp(`import[^;]*\\b${n}\\b[^;]*from`).test(read(f))));
    if (consumers.length && !consumers.some((f) => /\.image\b/.test(read(f)))) {
      add('ERROR', 'imagen-sin-usar', df, 1,
        `Los registros traen "image", pero ${consumers.join(', ')} no lee .image. Usa el campo del dato; no un mapa aparte.`);
    }
    // Mapas de imágenes con llaves que no coinciden con los id del dato.
    const ids = new Set([...t.matchAll(/"id"\s*:\s*"([^"]+)"/g)].map((m) => m[1]));
    for (const c of consumers) {
      const ct = read(c);
      const map = ct.match(/const \w*IMAGES?\w*[^=]*=\s*\{([\s\S]*?)\n\};/);
      if (!map) continue;
      const keys = [...map[1].matchAll(/^\s*'?([\w-]+)'?\s*:\s*\{/gm)].map((m) => m[1]);
      const missing = keys.filter((k) => !ids.has(k));
      if (missing.length === keys.length && keys.length) {
        add('ERROR', 'llaves-imagen', c, lineOf(ct, map.index),
          `Ninguna llave del mapa (${keys.join(', ')}) coincide con los id del dato (${[...ids].join(', ')}): no se muestra ninguna imagen.`);
      }
    }
  }

  // R5 · Componentes que deben existir una sola vez y se montan en el layout y en la página.
  for (const comp of ['StickyCta', 'Header', 'Footer']) {
    const users = generated.filter((f) => new RegExp(`<${comp}[\\s>/]`).test(read(f)));
    if (users.length > 1) add('ERROR', 'duplicado', users[1], 1, `<${comp}> se monta en ${users.join(' y ')}: aparece dos veces.`);
  }

  // R6 · Botones que preseleccionan un interés que no existe en el formulario.
  const interestsFile = dataFiles.find((f) => /LEAD_INTERESTS/.test(read(f)));
  if (interestsFile) {
    const options = new Set([...read(interestsFile).matchAll(/'([^']+)'/g)].map((m) => m[1]));
    for (const f of generated) {
      const t = read(f);
      for (const m of t.matchAll(/<PreselectLink[\s\S]*?interest=\{(\w+)\.(\w+)\}/g)) {
        const field = m[2];
        for (const df of dataFiles) {
          const values = [...read(df).matchAll(new RegExp(`"${field}"\\s*:\\s*"([^"]+)"`, 'g'))].map((x) => x[1]);
          const bad = values.filter((v) => !options.has(v));
          if (values.length && bad.length) {
            add('ERROR', 'interes-invalido', f, lineOf(t, m.index),
              `interest={${m[1]}.${field}} manda ${bad.map((b) => `"${b}"`).join(', ')}, que no está en LEAD_INTERESTS: el formulario no lo marca.`);
          }
        }
      }
    }
  }

  // R7 · Campos que se leen del dato pero no existen en su tipo.
  for (const df of dataFiles) {
    const t = read(df);
    const iface = t.match(/export interface (\w+) \{([\s\S]*?)\}/);
    const arr = t.match(/export const (\w+)\s*:\s*\w+\[\]/);
    if (!iface || !arr) continue;
    const fields = new Set([...iface[2].matchAll(/^\s*(\w+)\??\s*:/gm)].map((m) => m[1]));
    for (const f of generated) {
      const ft = read(f);
      if (!new RegExp(`\\b${arr[1]}\\b`).test(ft)) continue;
      const loop = ft.match(new RegExp(`${arr[1]}\\.map\\(\\(?(\\w+)`));
      if (!loop) continue;
      for (const m of ft.matchAll(new RegExp(`\\b${loop[1]}\\.(\\w+)`, 'g'))) {
        if (!fields.has(m[1])) add('ERROR', 'campo-inexistente', f, lineOf(ft, m.index), `${loop[1]}.${m[1]} no existe en ${iface[1]}: llega undefined.`);
      }
    }
  }

  // R8 · Tipografía fuera de la marca en secciones públicas.
  for (const f of generated.filter((x) => /^src\/components\/(sections|layout)\//.test(x))) {
    const t = read(f);
    const n = (t.match(/\bfont-mono\b/g) || []).length;
    if (n) add('AVISO', 'fuente-fuera-de-marca', f, lineOf(t, t.indexOf('font-mono')), `${n} textos en font-mono; la marca solo define Montserrat y Nunito Sans.`);
  }

  // R9 · A4: un archivo que el dueño subió (tabla «Client photos» de DESIGN.md) que ningún archivo del sitio usa y que la ficha no declara
  // «No usado: <archivo> porque …» es un AVISO (no bloquea): el dueño lo lee como «No usamos tu imagen X».
  const md = content.get('DESIGN.md') ?? '';
  const photosAt = md.indexOf('## Client photos');
  if (photosAt !== -1) {
    const photosEnd = md.indexOf('\n## ', photosAt + 5);
    const urls = md.slice(photosAt, photosEnd === -1 ? md.length : photosEnd).match(/https?:\/\/[^\s|)]+/g) ?? [];
    const site = [...content].filter(([p]) => p !== 'DESIGN.md' && /^(src\/|public\/|index\.html$)/.test(p)).map(([, c]) => c).join('\n');
    const declared = [...md.matchAll(/(?:no\s+usad[oa]s?|not\s+used)\s*:\s*([^\n]+)/gi)].map((m) => m[1].toLowerCase()).join('\n');
    for (const url of new Set(urls)) {
      const base = url.split('?')[0];
      const file = decodeURIComponent(base.split('/').pop() ?? '');
      const name = file.replace(/^[0-9a-f]{8}-/i, '');
      if (!name || site.includes(base) || site.includes(file)) continue;
      if (declared.includes(name.toLowerCase())) continue;
      findings.push({ level: 'AVISO', rule: 'asset-sin-usar', file: 'DESIGN.md', line: 1, name, msg: `No usamos tu imagen ${name}: ningún archivo del sitio la usa y la ficha no dice por qué.` });
    }
  }

  const order = { ERROR: 0, AVISO: 1 };
  return findings.sort((a, b) => order[a.level] - order[b.level] || a.file.localeCompare(b.file) || a.line - b.line);
}

/** Solo los errores (los avisos no bloquean ni se mandan a corregir). */
export const errorsOf = (findings) => findings.filter((x) => x.level === 'ERROR');

/** Identidad de un hallazgo sin la línea (las líneas se mueven al corregir): sirve para saber si una vuelta metió errores NUEVOS. */
export const findingKey = (x) => `${x.rule}|${x.file}|${x.msg}`;

/** Errores de `after` que no estaban en `before`. */
export function newErrors(before, after) {
  const known = new Set(errorsOf(before).map(findingKey));
  return errorsOf(after).filter((x) => !known.has(findingKey(x)));
}

/** Los archivos subidos que el sitio no usa (avisos asset-sin-usar), por nombre. */
export const unusedAssets = (findings) => findings.filter((x) => x.rule === 'asset-sin-usar').map((x) => x.name);

/** Reglas distintas con error, en orden de aparición: el orquestador las convierte en una frase para el dueño. */
export const errorRules = (findings) => [...new Set(errorsOf(findings).map((x) => x.rule))];
