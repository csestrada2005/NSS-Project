// La API de Supabase corta cada lectura en 1,000 filas sin avisar; un sitio puede tener hasta 3,000 archivos.
// selectAll pide por páginas (ordenadas por `path`) hasta traer todo. `build` arma la consulta de nuevo en cada página.
// Devuelve { data, error } como una consulta normal, para que cada llamador conserve su manejo de errores.
export const PAGE_ROWS = 1000;

export async function selectAll(build, page = PAGE_ROWS) {
  const rows = [];
  for (;;) {
    const { data, error } = await build().order('path').range(rows.length, rows.length + page - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if ((data ?? []).length < page) return { data: rows, error: null };
  }
}

/** Parte una lista de rutas en grupos chicos: un `.in('path', …)` con miles de rutas no cabe en la URL. */
export const chunks = (list, size = 100) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
