import { PATTERN_REGISTRY } from './registry';

// ---------------------------------------------------------------------------
// Reglas de los patrones para el Architect (2026-10-13, Calidad de la IA).
//
// Caso real (Fisio Norte 57d7d96a): el paso de la migración RECIBIÓ
// nebu-client-owned-rows ("clients never get an UPDATE policy"), pero la
// descripción que escribió el Architect decía "patients SELECT/UPDATE own
// appointments" y el Implementer obedeció la descripción. El Architect no veía
// los patrones. Ahora recibe sus 3 reglas (sin el código) para no ordenar lo
// que prohíben. Sólo los nebu-* (seguridad/arquitectura); las reglas de
// interfaz son detalle de código que no cambia el plan.
// ---------------------------------------------------------------------------

export function buildPatternRulesNote(patternIds: readonly string[]): string {
  const lines: string[] = [];
  for (const id of new Set(patternIds)) {
    if (!id.startsWith('nebu-')) continue;
    const p = PATTERN_REGISTRY.get(id);
    if (!p) continue;
    lines.push(`- ${p.id}:\n${p.rules.map((r) => `  • ${r}`).join('\n')}`);
  }
  if (lines.length === 0) return '';
  return (
    'SECURITY RULES OF THE PATTERNS THIS BUILD WILL USE — every step description (tables, columns, policies, ' +
    'what each role may do) MUST comply. The builder follows these patterns; a description that contradicts ' +
    'them (e.g. "patients UPDATE own rows", a role column on profiles) is a wrong plan.\n' +
    lines.join('\n')
  );
}
