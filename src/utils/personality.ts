// Cuestionario de trabajo y emparejamiento vendedor ↔ desarrollador (CRM bloque 4). Funciones y datos puros: sin red ni reloj.
// No es un test clínico: mide CÓMO trabaja cada quien en 4 ejes (2 preguntas por eje, elegir entre dos opciones).

export type Axis = 'communication' | 'rhythm' | 'structure' | 'energy';
export type Axes = Record<Axis, number>;           // 0 = primer polo, 1 = segundo polo
export type Answers = Record<number, 'a' | 'b'>;
type L = { es: string; en: string };

export const AXES: Axis[] = ['communication', 'rhythm', 'structure', 'energy'];

/** Polos de cada eje, para mostrarlos (el valor 0 es el primero, el 1 el segundo). */
export const AXIS_POLES: Record<Axis, { name: L; low: L; high: L }> = {
  communication: { name: { es: 'Comunicación', en: 'Communication' }, low: { es: 'Directo', en: 'Direct' }, high: { es: 'Detallado', en: 'Detailed' } },
  rhythm: { name: { es: 'Ritmo', en: 'Pace' }, low: { es: 'Veloz', en: 'Fast' }, high: { es: 'Meticuloso', en: 'Meticulous' } },
  structure: { name: { es: 'Estructura', en: 'Structure' }, low: { es: 'Planificado', en: 'Planned' }, high: { es: 'Flexible', en: 'Flexible' } },
  energy: { name: { es: 'Energía', en: 'Energy' }, low: { es: 'Social', en: 'Social' }, high: { es: 'Independiente', en: 'Independent' } },
};

export interface Question { id: number; axis: Axis; text: L; a: L; b: L }

export const QUESTIONS: Question[] = [
  { id: 1, axis: 'communication', text: { es: 'Cuando hay un problema, prefieres…', en: 'When there is a problem, you prefer to…' },
    a: { es: 'Decirlo directo y resolverlo ya', en: 'Say it straight and fix it now' }, b: { es: 'Explicarlo con contexto y opciones', en: 'Explain it with context and options' } },
  { id: 2, axis: 'communication', text: { es: 'Para dar un update, lo ideal es…', en: 'For an update, the ideal is…' },
    a: { es: 'Dos líneas con lo importante', en: 'Two lines with what matters' }, b: { es: 'Un resumen completo con el detalle', en: 'A full summary with the detail' } },
  { id: 3, axis: 'rhythm', text: { es: 'Entre entregar rápido o tardar más…', en: 'Between delivering fast or taking longer…' },
    a: { es: 'Entregar rápido algo bueno y mejorarlo después', en: 'Deliver something good fast and improve it later' }, b: { es: 'Tardar más y entregarlo pulido', en: 'Take longer and deliver it polished' } },
  { id: 4, axis: 'rhythm', text: { es: 'Antes de empezar una tarea…', en: 'Before starting a task…' },
    a: { es: 'Arranco y voy ajustando', en: 'I start and adjust as I go' }, b: { es: 'Reviso todo dos veces antes', en: 'I review everything twice first' } },
  { id: 5, axis: 'structure', text: { es: 'Tu semana ideal es…', en: 'Your ideal week is…' },
    a: { es: 'Con un plan claro y fechas', en: 'With a clear plan and dates' }, b: { es: 'Abierta, según lo que vaya saliendo', en: 'Open, depending on what comes up' } },
  { id: 6, axis: 'structure', text: { es: 'Si cambian los requisitos a mitad del proyecto…', en: 'If the requirements change mid-project…' },
    a: { es: 'Me incomoda: prefiero cerrar lo acordado', en: 'It bothers me: I prefer to close what was agreed' }, b: { es: 'Me adapto sin problema', en: 'I adapt without a problem' } },
  { id: 7, axis: 'energy', text: { es: 'Para trabajar prefieres…', en: 'To work, you prefer…' },
    a: { es: 'Estar en equipo, hablando seguido', en: 'Being in a team, talking often' }, b: { es: 'Estar solo, con espacios de concentración', en: 'Being alone, with focus time' } },
  { id: 8, axis: 'energy', text: { es: 'Cuando estás atorado…', en: 'When you are stuck…' },
    a: { es: 'Pido ayuda enseguida', en: 'I ask for help right away' }, b: { es: 'Intento resolverlo solo primero', en: 'I try to solve it alone first' } },
];

/** Roles que contestan el cuestionario (los demás solo la encuesta básica). */
export const needsPersonality = (role: string | null | undefined) => role === 'vendedor' || role === 'dev';

/** Puntaje por eje: fracción de respuestas «b» entre las 2 preguntas del eje. null si falta alguna respuesta. */
export function scoreAnswers(answers: Answers): Axes | null {
  if (QUESTIONS.some((q) => answers[q.id] !== 'a' && answers[q.id] !== 'b')) return null;
  const axes = {} as Axes;
  for (const axis of AXES) {
    const qs = QUESTIONS.filter((q) => q.axis === axis);
    axes[axis] = qs.filter((q) => answers[q.id] === 'b').length / qs.length;
  }
  return axes;
}

/** ¿Es un objeto de ejes válido (4 números entre 0 y 1)? Lo que viene de la base no se da por bueno. */
export function parseAxes(value: unknown): Axes | null {
  const v = (value as { axes?: Record<string, unknown> } | null)?.axes;
  if (!v || typeof v !== 'object') return null;
  const out = {} as Axes;
  for (const axis of AXES) {
    const n = v[axis];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1) return null;
    out[axis] = n;
  }
  return out;
}

/** Peso de cada eje en la afinidad: comunicación y ritmo pesan más (son los que más fricción generan en un proyecto). */
export const WEIGHTS: Axes = { communication: 0.35, rhythm: 0.25, structure: 0.2, energy: 0.2 };

/** Afinidad 0–100 entre dos personas: se parecen en todos los ejes (decisión de Samuel: «parecidos»). */
export function affinity(a: Axes, b: Axes): number {
  return Math.round(100 * AXES.reduce((s, axis) => s + WEIGHTS[axis] * (1 - Math.abs(a[axis] - b[axis])), 0));
}

/** Máximo de proyectos abiertos que lleva un desarrollador para que se le sugiera otro. */
export const PROJECT_CAP = 3;

export interface DevCandidate { id: string; name: string; axes: Axes | null; openProjects: number }
export type Ranking =
  | { status: 'no_seller_profile' }
  | { status: 'none_available' }
  | { status: 'ranked'; list: { id: string; name: string; score: number; openProjects: number }[] };

/** Sugerencias de desarrollador para un vendedor: sin cuestionario o con la carga llena no se sugieren; mejor afinidad primero, luego menos carga, luego nombre. */
export function rankDevelopers(seller: Axes | null, devs: DevCandidate[], cap = PROJECT_CAP): Ranking {
  if (!seller) return { status: 'no_seller_profile' };
  const list = devs
    .filter((d): d is DevCandidate & { axes: Axes } => d.axes !== null && d.openProjects < cap)
    .map((d) => ({ id: d.id, name: d.name, score: affinity(seller, d.axes), openProjects: d.openProjects }))
    .sort((x, y) => y.score - x.score || x.openProjects - y.openProjects || x.name.localeCompare(y.name));
  return list.length ? { status: 'ranked', list } : { status: 'none_available' };
}

/** ¿Esta persona ya cumplió la encuesta? Básica para todos; el cuestionario además para vendedor y dev. */
export function surveyDone(row: { completed_at: string | null; personality: unknown } | null, role: string | null | undefined): boolean {
  if (!row?.completed_at) return false;
  return !needsPersonality(role) || parseAxes(row.personality) !== null;
}
