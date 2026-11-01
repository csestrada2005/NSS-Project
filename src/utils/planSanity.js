/**
 * planSanity — el plan no puede traer dependencias imposibles ni tocar lo que escribe Wyrd (6E-F · Y1/Y2, 2026-11-01). Sin IA.
 *
 * Priority (3.ª generación): el plan trajo «AreasSection requires [1,7]» (un paso que depende de sí mismo). El Implementer lo dejó
 * esperando para siempre, y con él a Index.tsx, sin avisar. Antes de ejecutar se limpia el plan:
 *   - un paso no puede depender de sí mismo ni de un paso que no existe;
 *   - un ciclo se rompe quitando la dependencia que lo cierra (el paso de menor orden manda);
 *   - los archivos de datos que Wyrd escribió desde la ficha (src/data/<bloque>.ts) no se planean: se quitan del plan.
 * Cada arreglo devuelve su motivo para ponerlo en la consola.
 */

const norm = (p) => String(p ?? '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');

/**
 * @template {{ order: number, requires_steps?: number[] }} S
 * @param {S[]} steps
 * @returns {{ steps: S[], fixes: { order: number, dep: number, why: 'self' | 'missing' | 'cycle' }[] }}
 */
export function sanitizeRequires(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const orders = new Set(list.map((s) => s.order));
  const fixes = [];
  const deps = new Map(list.map((s) => [s.order, []]));
  for (const s of list) {
    const seen = new Set();
    for (const d of s.requires_steps ?? []) {
      if (seen.has(d)) continue;
      seen.add(d);
      if (d === s.order) fixes.push({ order: s.order, dep: d, why: 'self' });
      else if (!orders.has(d)) fixes.push({ order: s.order, dep: d, why: 'missing' });
      else deps.get(s.order).push(d);
    }
  }
  // Ciclos: DFS en orden; la arista que vuelve a un paso en curso se quita.
  const state = new Map(); // 1 = en curso, 2 = listo
  const visit = (o) => {
    state.set(o, 1);
    for (const d of [...deps.get(o)]) {
      if (state.get(d) === 1) {
        deps.set(o, deps.get(o).filter((x) => x !== d));
        fixes.push({ order: o, dep: d, why: 'cycle' });
      } else if (!state.has(d)) visit(d);
    }
    state.set(o, 2);
  };
  for (const o of [...orders].sort((a, b) => a - b)) if (!state.has(o)) visit(o);
  if (fixes.length === 0) return { steps: list, fixes };
  return { steps: list.map((s) => ({ ...s, requires_steps: deps.get(s.order) ?? [] })), fixes };
}

/**
 * Quita del plan los pasos sobre archivos que Wyrd es dueño (y las dependencias que apuntaban a ellos).
 * @template {{ order: number, file_path: string, requires_steps?: number[] }} S
 * @param {S[]} steps
 * @param {Iterable<string>} owned
 * @returns {{ steps: S[], dropped: string[] }}
 */
export function dropOwnedSteps(steps, owned) {
  const own = new Set([...(owned ?? [])].map(norm));
  if (own.size === 0) return { steps, dropped: [] };
  const gone = new Set();
  const dropped = [];
  const kept = [];
  for (const s of steps ?? []) {
    if (s.action !== 'delete' && own.has(norm(s.file_path))) { gone.add(s.order); dropped.push(norm(s.file_path)); } else kept.push(s);
  }
  if (gone.size === 0) return { steps, dropped };
  return { steps: kept.map((s) => ({ ...s, requires_steps: (s.requires_steps ?? []).filter((o) => !gone.has(o)) })), dropped };
}
