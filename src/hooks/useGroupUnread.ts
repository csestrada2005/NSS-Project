import { useCallback, useEffect, useState } from 'react';
import { getUnreadCounts } from '@/services/data/supabaseData';

export const GROUPS_READ_EVENT = 'nebu:groups-read';

/** Mensajes sin leer en todos mis grupos (para el aviso del menú). Se refresca cada 30 s, al volver a la pestaña y cuando el chat marca algo leído. */
export function useGroupUnread(enabled = true) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const refresh = useCallback(() => { if (enabled) getUnreadCounts().then(setCounts); }, [enabled]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    window.addEventListener(GROUPS_READ_EVENT, refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(GROUPS_READ_EVENT, refresh);
    };
  }, [refresh]);

  return { counts, total: Object.values(counts).reduce((s, n) => s + n, 0), refresh };
}
