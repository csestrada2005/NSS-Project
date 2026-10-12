import { Check } from 'lucide-react';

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

/**
 * El plan de la primera generación, bajo la barra de "Generando tu proyecto…"
 * (2026-10-12, "Plan más claro" bloque 2). Sólo informa: la primera generación
 * no pide aprobación (el overlay tapa la pantalla). `current` = índice del paso
 * en curso; los anteriores van con ✓ y los siguientes atenuados.
 */
export function GenerationPlanList({ lines, current }: { lines: string[]; current: number }) {
  if (lines.length === 0) return null;
  return (
    <ol
      aria-label="plan"
      className="w-72 max-w-[85vw] max-h-[32vh] overflow-y-auto flex flex-col gap-1.5 text-left text-xs"
    >
      {lines.map((line, i) => {
        const status = i < current ? 'done' : i === current ? 'current' : 'pending';
        return (
          <li
            key={i}
            data-status={status}
            className={`flex items-start gap-2 ${
              status === 'current' ? 'text-foreground' : status === 'done' ? 'text-muted-foreground' : 'text-muted-foreground/50'
            }`}
          >
            <span className="mt-0.5 w-3 h-3 flex-none flex items-center justify-center">
              {status === 'done'
                ? <Check className="w-3 h-3" />
                : <span className={`w-1.5 h-1.5 rounded-full ${status === 'current' ? 'bg-[#D62828]' : 'bg-current'}`} />}
            </span>
            <span className="min-w-0">{line}</span>
          </li>
        );
      })}
    </ol>
  );
}
