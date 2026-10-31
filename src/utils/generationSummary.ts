import { t as tNow, tn as tnNow } from '../i18n/forge/lang';

// Nombre de componente a partir de un path del proyecto: basename sin extensión
// ("src/components/HeroSection.tsx" → "HeroSection").
export function componentNameFromPath(filePath: string): string {
  const base = filePath.split('/').pop() ?? filePath;
  return base.replace(/\.[^./]+$/, '') || base;
}

// CAMBIO 5 — resumen DETERMINISTA (sin LLM) de una generación, derivado de los
// archivos modificados. Cuenta como "secciones" los componentes de contenido
// (src/components/*.tsx, excluidos los primitivos ui/layout/motion) y como
// "páginas" los archivos de src/pages/*.tsx distintos del Index por defecto.
// Devuelve null cuando no hay ni secciones ni páginas (nada que resumir).
// N4/5: solo los conteos («Proyecto generado: 4 secciones y 4 páginas.»); los nombres están en el selector de páginas.
export function buildGenerationSummary(modifiedFiles: string[]): string | null {
  const sections: string[] = [];
  const pages: string[] = [];
  for (const path of modifiedFiles) {
    if (
      path.startsWith('src/components/') &&
      path.endsWith('.tsx') &&
      !path.startsWith('src/components/ui/') &&
      !path.startsWith('src/components/layout/') &&
      !path.startsWith('src/components/motion/')
    ) {
      const name = componentNameFromPath(path);
      if (!sections.includes(name)) sections.push(name);
    } else if (path.startsWith('src/pages/') && path.endsWith('.tsx')) {
      const name = componentNameFromPath(path);
      if (name !== 'Index' && !pages.includes(name)) pages.push(name);
    }
  }

  if (sections.length === 0 && pages.length === 0) return null;

  const parts: string[] = [];
  if (sections.length > 0) parts.push(tnNow('studio.summary.sections', sections.length));
  if (pages.length > 0) parts.push(tnNow('studio.summary.pages', pages.length));
  return tNow('studio.summary.generated', { parts: parts.join(` ${tNow('studio.summary.and')} `) });
}
