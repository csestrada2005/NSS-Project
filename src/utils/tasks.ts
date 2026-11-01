// Pendientes (CRM bloque 2c-3). Puro: orden y etiqueta de fecha, sin red ni reloj.

export type TaskStatus = 'pendiente' | 'en_curso' | 'hecha' | 'cancelada';
export interface CrmTask {
  id: string;
  title: string;
  detail: string | null;
  created_by: string;
  assigned_to: string;
  status: TaskStatus;
  due_date: string | null;
  created_at: string;
  done_at: string | null;
}

const DAY = 86_400_000;
const localDay = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

/** Días hasta la fecha límite (negativo = vencida); null si no tiene. */
export function daysLeft(due: string | null, now: Date): number | null {
  if (!due) return null;
  return Math.round((localDay(due) - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / DAY);
}

/** Abiertas primero (con fecha antes que sin fecha, la más próxima arriba); luego hechas (la más reciente arriba); canceladas fuera. */
export function sortTasks(tasks: CrmTask[]): CrmTask[] {
  const open = tasks.filter((t) => t.status === 'pendiente' || t.status === 'en_curso');
  const done = tasks.filter((t) => t.status === 'hecha');
  open.sort((a, b) => (a.due_date ? localDay(a.due_date) : Infinity) - (b.due_date ? localDay(b.due_date) : Infinity) || a.created_at.localeCompare(b.created_at));
  done.sort((a, b) => (b.done_at ?? b.created_at).localeCompare(a.done_at ?? a.created_at));
  return [...open, ...done];
}
