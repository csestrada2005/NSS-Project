import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Memoria de datos de las pantallas del CRM (2026-11-02, pedido de Samuel: «que se quedara»). Cada pantalla guarda lo último que cargó;
 * al volver se ve al instante y por detrás se piden los datos nuevos (la pantalla ya hace su propia carga al abrirse y, al llegar,
 * `set` actualiza lo que se ve y lo guardado). Vive sólo en la pestaña (se pierde con F5) y se borra al cambiar de persona o cerrar sesión.
 */
const store = new Map<string, unknown>();
let owner: string | null = null;

/** Borra todo lo guardado (cerrar sesión, cambiar de persona, y entre pruebas). */
export const clearDataCache = () => { store.clear(); owner = null; };
// Para que el archivo de preparación de las pruebas pueda vaciarla sin importar este módulo (importarlo ahí volvía intermitente otra prueba).
(globalThis as { __clearDataCache?: () => void }).__clearDataCache = clearDataCache;

/** Lee lo guardado sin hook (o `fallback`). */
export const peekCache = <T,>(key: string, fallback: T): T => (store.has(key) ? (store.get(key) as T) : fallback);

/** Guarda sin hook. */
export const putCache = (key: string, value: unknown) => { store.set(key, value); };

/** ¿Ya hay algo guardado bajo esta clave? (para no mostrar «cargando» si se puede mostrar lo de la vez pasada) */
export const hasCached = (key: string) => store.has(key);

/** Declara de quién son los datos guardados; si cambia la persona, se borra lo de la anterior. */
export const setCacheOwner = (userId: string | null) => { if (owner !== userId) { store.clear(); owner = userId; } };

/** Igual que `useState`, pero arranca con lo último guardado bajo `key` y cada cambio se guarda. */
export function useCachedState<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const read = () => (store.has(key) ? (store.get(key) as T) : initial);
  const [value, setValue] = useState<T>(read);
  const keyRef = useRef(key);

  // Si la clave cambia (otro filtro o proyecto), se muestra lo guardado de esa clave.
  useEffect(() => {
    if (keyRef.current !== key) { keyRef.current = key; setValue(read()); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const set = useCallback((v: T | ((prev: T) => T)) => {
    setValue((prev) => {
      const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
      store.set(keyRef.current, next);
      return next;
    });
  }, []);
  return [value, set];
}
