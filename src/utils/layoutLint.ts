// E2a: revisión de acomodo. La sonda mide la página (texto NO confiable); aquí se recorta, se compara el antes con el después
// y se arma el texto para el arreglo. Solo cuentan los hallazgos NUEVOS: lo que ya estaba mal antes no dispara nada.
export const LINT_TYPES = ['pageOverflow', 'offscreen', 'clipped', 'overlap', 'brokenImage', 'blurry', 'contrast'] as const;
export type LintType = (typeof LINT_TYPES)[number];
export interface LintFinding { type: LintType; /** Ancho de la ventana donde se midió (px). */ width: number; tag: string; text: string; selector: string; measure: string }

const MOBILE_MAX = 420;
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** Lo que dijo la sonda → hallazgos válidos (máx. 10). */
export function cleanFindings(raw: unknown, width: unknown): LintFinding[] {
  const w = typeof width === 'number' && Number.isFinite(width) ? Math.round(width) : 0;
  return (Array.isArray(raw) ? raw : []).slice(0, 10).flatMap((x) => {
    const d = x as Record<string, unknown> | null;
    if (!d || typeof d.type !== 'string' || !(LINT_TYPES as readonly string[]).includes(d.type) || typeof d.tag !== 'string' || !/^[a-z][a-z0-9-]{0,30}$/.test(d.tag)) return [];
    return [{ type: d.type as LintType, width: w, tag: d.tag, text: clip(d.text, 60), selector: clip(d.selector, 160), measure: clip(d.measure, 60) }];
  });
}

export const keyOf = (f: LintFinding) => `${f.type}|${f.width <= MOBILE_MAX ? 'm' : 'd'}|${f.tag}|${f.text}`;

/** Los hallazgos de `after` que no estaban en `before` (misma clase, mismo tamaño de pantalla, mismo elemento). */
export function newFindings(before: LintFinding[], after: LintFinding[]): LintFinding[] {
  const had = new Set(before.map(keyOf));
  return after.filter((f) => !had.has(keyOf(f)));
}

/** Una línea para el modelo (arreglo automático). */
export const lintLine = (f: LintFinding) =>
  `- layout ${f.type} at ${f.width}px: <${f.tag}>${f.text ? ` "${f.text}"` : ''}${f.measure ? ` (${f.measure})` : ''}`;
