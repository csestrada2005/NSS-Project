import { useCallback, useState } from 'react';

/**
 * Para botones de una lista (Aprobar, Marcar pagado, Borrar...): `run(clave, accion)` marca esa clave como ocupada mientras la acción
 * corre; el botón usa `loading={busy === clave}` y los demás `disabled={busy !== null}` para que no se pisen dos acciones a la vez.
 */
export function useBusyKey() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async <T,>(key: string, action: () => Promise<T>): Promise<T | undefined> => {
    setBusy(key);
    try { return await action(); } finally { setBusy(null); }
  }, []);
  return { busy, run };
}
