/**
 * indexMount — las secciones que el plan creó y nadie monta se montan en Index.tsx, sin IA (6E-F · Y1, 2026-11-01).
 *
 * Priority (3.ª generación): AreasSection se escribió pero Index.tsx quedó con la página de la plantilla; el sitio salió sin secciones.
 * Si después de ejecutar y verificar hay secciones creadas por el plan que ningún archivo importa, Index se arma con ellas en el
 * orden del plan (como App.tsx). Si Index ya monta otras, solo se agregan las que faltan antes del cierre del contenedor.
 * Solo secciones de sitio: no se tocan layout, ui, paneles ni piezas de kit.
 */

import { detectCreatedOrphans } from './orphanDetect.js';

export const INDEX_PATH = 'src/pages/Index.tsx';
const TEMPLATE_MARK = 'Welcome to Your New App';
const NOT_SECTION = /^src\/components\/(layout|ui|admin|cliente|kits)\//;

const pascal = (base) => base.replace(/(^|[-_.\s]+)(\w)/g, (_, __, c) => c.toUpperCase());

/** Cómo se importa un componente: { name, named } o null si no exporta ninguno. */
function exportOf(path, source) {
  const base = pascal(path.split('/').pop().replace(/\.(tsx|jsx)$/, ''));
  if (/export\s+default\b/.test(source)) return { name: base, named: false };
  const m = /export\s+(?:const|function)\s+([A-Z]\w*)/.exec(source);
  return m ? { name: m[1], named: true } : null;
}

/**
 * @param {{ steps: { order: number, action?: string, file_path: string }[], files: Map<string, string> }} input
 * @returns {{ files: Map<string, string>, mounted: string[] } | null} null = nada que montar (o no se pudo con seguridad)
 */
export function mountOrphanSections({ steps, files }) {
  const orphans = detectCreatedOrphans(steps, files).filter((p) => !NOT_SECTION.test(p) && /\.(tsx|jsx)$/.test(p));
  if (orphans.length === 0) return null;
  const order = new Map((steps ?? []).map((s) => [String(s.file_path ?? '').replace(/^\.?\//, ''), s.order]));
  const sections = orphans
    .map((p) => ({ path: p, exp: exportOf(p, files.get(p) ?? '') }))
    .filter((s) => s.exp)
    .sort((a, b) => (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0));
  if (sections.length === 0) return null;

  const importLine = (s) => {
    const from = `@/${s.path.replace(/^src\//, '').replace(/\.(tsx|jsx)$/, '')}`;
    return s.exp.named ? `import { ${s.exp.name} } from '${from}';` : `import ${s.exp.name} from '${from}';`;
  };
  const current = files.get(INDEX_PATH);
  let next;
  if (typeof current !== 'string' || current.includes(TEMPLATE_MARK)) {
    next = [
      ...sections.map(importLine), '',
      'const Index = () => {', '  return (', '    <>',
      ...sections.map((s) => `      <${s.exp.name} />`),
      '    </>', '  );', '};', '', 'export default Index;', '',
    ].join('\n');
  } else {
    const closers = ['</main>', '</>', '</div>'];
    const closer = closers.find((c) => current.lastIndexOf(c) !== -1);
    if (!closer) return null;
    const at = current.lastIndexOf(closer);
    const lineStart = current.lastIndexOf('\n', at) + 1;
    const indent = /^\s*/.exec(current.slice(lineStart))[0] + '  ';
    let body = current.slice(0, lineStart) + sections.map((s) => `${indent}<${s.exp.name} />\n`).join('') + current.slice(lineStart);
    const lastImport = [...body.matchAll(/^import .*$/gm)].pop();
    const pos = lastImport ? lastImport.index + lastImport[0].length : 0;
    body = body.slice(0, pos) + (pos ? '\n' : '') + sections.map(importLine).join('\n') + (pos ? '' : '\n') + body.slice(pos);
    next = body;
  }
  return { files: new Map(files).set(INDEX_PATH, next), mounted: sections.map((s) => s.path) };
}
