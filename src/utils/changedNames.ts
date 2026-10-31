/**
 * Nombres legibles de los archivos cambiados, para los mensajes del chat:
 * "src/components/sections/FAQSection.tsx" → "FAQSection". Sin duplicados,
 * en el orden en que llegaron.
 */
export function changedNames(paths: string[]): string {
  return [...new Set(paths.map((p) => (p.split('/').pop() ?? p).replace(/\.[^./]+$/, '')))].join(', ');
}

// Lo que Wyrd regenera por su cuenta (tema, datos del sitio, carrito, kits) no es un
// cambio del pedido ni una reparación (2026-10-19, Samuel: "Cambié 2 archivos: theme…"). 2026-10-25: tampoco los módulos
// (src/modules/: LoginForm, manifiesto…): «Cambié 3 archivos: LoginForm, manifest, Mensajes» era Wyrd cuidando sus módulos.
const WYRD_OWNED = /^(DESIGN\.md|src\/theme\.css|src\/data\/(site\.json|site\.ts|catalog\.ts|checkout\.ts)|src\/components\/(SiteFact|Cart)\.tsx|src\/kits\/|src\/modules\/)/;

/** Los archivos que el usuario reconoce como "cambios del pedido". */
export function userFacingPaths(paths: string[]): string[] {
  return paths.filter((p) => !WYRD_OWNED.test(p));
}

const MAX_LISTED = 6;
const nameOf = (p: string) => (p.split('/').pop() ?? p).replace(/\.[^./]+$/, '');

/**
 * N4/6: el mensaje de «qué cambié». Si el plan trajo una frase corta por archivo (`summary`, en el idioma del usuario), se lista
 * «- Archivo: frase» (hasta 6 y «…y N más»); un archivo sin frase sale solo con su nombre. Sin ninguna frase (reparaciones,
 * caminos sin plan) queda el mensaje de siempre: «Listo. Cambié N archivos: nombres».
 */
export function doneChangedMessage(
  paths: string[],
  steps: { file_path: string; summary?: string }[] | undefined,
  // Los traductores del chat tienen la clave tipada; aquí basta con que reciban lo que se les pasa.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tn: (key: any, count: number, vars?: any) => string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t: (key: any, vars?: any) => string,
): string {
  const names = [...new Set(paths.map(nameOf))];
  const said = new Map<string, string>();
  for (const s of steps ?? []) {
    const phrase = typeof s.summary === 'string' ? s.summary.trim().replace(/\s+/g, ' ').replace(/[.。]+$/, '') : '';
    const n = nameOf(s.file_path);
    if (phrase && !said.has(n)) said.set(n, phrase);
  }
  if (!names.some((n) => said.has(n))) return tn('chat.done.changed', paths.length, { names: names.join(', ') });
  const shown = names.slice(0, MAX_LISTED);
  const lines = shown.map((n) => (said.has(n) ? `- ${n}: ${said.get(n)}` : `- ${n}`));
  if (names.length > shown.length) lines.push(`- ${t('chat.done.changedMore', { count: names.length - shown.length })}`);
  return [tn('chat.done.changedList', names.length), ...lines].join('\n');
}
