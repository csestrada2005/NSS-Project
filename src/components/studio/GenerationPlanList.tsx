export interface GenerationPlan {
  lines: string[];
  /** Archivo del paso i (el progreso real llega por archivo). */
  files: string[];
  current: number;
}

/**
 * El paso en curso avanza al del archivo que reporta el progreso; nunca retrocede.
 * Un archivo fuera del plan (lo que faltaba y se construye después, 2026-10-12)
 * se añade al final con `line` y pasa a ser el paso en curso.
 */
export function advanceGenerationPlan(plan: GenerationPlan | null, file: string, line?: string): GenerationPlan | null {
  const index = plan ? plan.files.indexOf(file) : -1;
  if (plan && index < 0 && line) {
    return { lines: [...plan.lines, line], files: [...plan.files, file], current: plan.lines.length };
  }
  return plan && index > plan.current ? { ...plan, current: index } : plan;
}

/** Etapa que no es un archivo ("Revisando…", "Puliendo…"): línea nueva al final, y pasa a ser la en curso. */
export function appendGenerationStage(plan: GenerationPlan | null, key: string, line: string): GenerationPlan | null {
  if (!plan || plan.files.includes(key)) return plan;
  return { lines: [...plan.lines, line], files: [...plan.files, key], current: plan.lines.length };
}

/**
 * El paso en curso de la primera generación, bajo la barra de "Generando tu
 * proyecto…". Desde 2026-10-12 (Samuel) sólo se ve el paso que se está haciendo,
 * no la lista entera: la lista completa vive en la tarjeta del chat. Cambia con
 * una transición suave; al terminar (current = total) no muestra nada.
 */
export function GenerationPlanList({ lines, current }: { lines: string[]; current: number }) {
  const line = lines[current];
  if (!line) return null;
  return (
    <p
      key={current}
      aria-live="polite"
      data-status="current"
      className="cso-step w-72 max-w-[85vw] flex items-center justify-center gap-2 text-xs text-foreground"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-[#D62828] flex-none" />
      <span className="min-w-0">{line}</span>
    </p>
  );
}
