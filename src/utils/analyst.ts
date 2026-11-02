// Agente analista (pantalla del admin). Puro: cómo se agrupan y ocultan los hallazgos y cuántas corridas quedan.

export type FindingSection = 'urgente' | 'costos' | 'mejorar' | 'datos' | 'escapando';
export interface AnalystFinding { key: string; section: FindingSection; severity: 1 | 2 | 3; title: string; detail: string }

export const MAX_RUNS_PER_DAY = 5;
export const SECTION_ORDER: FindingSection[] = ['urgente', 'costos', 'mejorar', 'datos', 'escapando'];
export const SECTION_TITLES: Record<FindingSection, { en: string; es: string }> = {
  urgente: { en: 'Urgent', es: 'Urgente' },
  costos: { en: 'Where to cut costs', es: 'Dónde bajar costos' },
  mejorar: { en: 'What to improve', es: 'Qué mejorar' },
  datos: { en: 'Odd data or errors', es: 'Datos raros o errores' },
  escapando: { en: 'What is slipping through', es: 'Lo que se está escapando' },
};

/** Agrupa por sección (en el orden del reporte, sin secciones vacías) y aparta los atendidos. */
export function groupFindings(findings: AnalystFinding[], dismissed: Set<string>): { sections: { section: FindingSection; items: AnalystFinding[] }[]; hidden: AnalystFinding[] } {
  const open = findings.filter((f) => !dismissed.has(f.key));
  return {
    sections: SECTION_ORDER.map((section) => ({ section, items: open.filter((f) => f.section === section).sort((a, b) => b.severity - a.severity) })).filter((s) => s.items.length > 0),
    hidden: findings.filter((f) => dismissed.has(f.key)),
  };
}

/** Corridas que quedan según los reportes de las últimas 24 h (el servidor es quien manda; esto sólo lo muestra). */
export function runsLeftClient(createdAts: string[], now: Date): { left: number; nextAt: Date | null } {
  const recent = createdAts.map((iso) => new Date(iso).getTime()).filter((t) => now.getTime() - t < 86_400_000).sort((a, b) => a - b);
  const left = Math.max(0, MAX_RUNS_PER_DAY - recent.length);
  return { left, nextAt: left === 0 ? new Date(recent[0] + 86_400_000) : null };
}
