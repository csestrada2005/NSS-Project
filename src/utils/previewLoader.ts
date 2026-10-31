/**
 * N6: carga de las vistas previas de /forge, una por tarjeta y bajo demanda. La lista de proyectos llega sin el HTML compilado (pesa mucho);
 * cada tarjeta lo pide cuando entra en pantalla. Máximo `concurrency` peticiones a la vez, y lo ya pedido (mismo proyecto y misma
 * versión `updated_at`) se guarda: al volver a /forge no se pide de nuevo.
 */
export function createPreviewLoader(fetchOne: (projectId: string) => Promise<string | null>, concurrency = 3) {
  const cache = new Map<string, Promise<string | null>>();
  const waiting: Array<() => void> = [];
  let active = 0;

  const next = () => {
    while (active < concurrency && waiting.length > 0) waiting.shift()!();
  };

  const run = (projectId: string) =>
    new Promise<string | null>((resolve) => {
      const start = () => {
        active++;
        fetchOne(projectId)
          .catch(() => null)
          .then(resolve)
          .finally(() => { active--; next(); });
      };
      waiting.push(start);
      next();
    });

  return {
    load(projectId: string, version: string): Promise<string | null> {
      const key = `${projectId}:${version}`;
      let hit = cache.get(key);
      if (!hit) {
        hit = run(projectId);
        cache.set(key, hit);
        // Un fallo no se guarda: el próximo intento vuelve a pedir.
        void hit.then((v) => { if (v === null) cache.delete(key); });
      }
      return hit;
    },
    clear() { cache.clear(); },
  };
}
