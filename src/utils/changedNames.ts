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
