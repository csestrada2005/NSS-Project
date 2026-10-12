import { useEffect, useState } from 'react';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { SupabaseService } from '@/services/SupabaseService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

interface Orphan {
  ref: string;
  name: string;
  status: string | null;
  createdAt: string | null;
}

/**
 * Bases `nebu-…` en Supabase que ningún proyecto usa (2026-10-13). Sólo para
 * el admin de la plataforma (el servidor también lo exige) y sólo si hay
 * alguna. No borra nada: enlaza a Supabase, donde se decide.
 */
export function OrphanDatabasesCard() {
  const { profile } = useAuth();
  const { t } = useForgeLang();
  const [orphans, setOrphans] = useState<Orphan[]>([]);
  const isAdmin = profile?.role === 'admin';

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const response = await fetch('/api/admin/orphan-databases', { headers: { Authorization } });
        if (!response.ok) return;
        const body = await response.json();
        if (!cancelled && Array.isArray(body?.orphans)) setOrphans(body.orphans);
      } catch {
        // Sin lista no se pinta nada: es un aviso, no una función crítica.
      }
    })();
    return () => { cancelled = true; };
  }, [isAdmin]);

  if (!isAdmin || orphans.length === 0) return null;

  return (
    <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4" role="status">
      <div className="flex items-center gap-2 mb-1">
        <AlertTriangle size={16} className="text-amber-500 shrink-0" />
        <h2 className="text-sm font-medium text-foreground">
          {t('orphans.title')} ({orphans.length})
        </h2>
      </div>
      <p className="text-xs text-muted-foreground mb-3">{t('orphans.body')}</p>
      <ul className="space-y-1.5">
        {orphans.map((o) => (
          <li key={o.ref} className="flex items-center justify-between gap-3 text-xs">
            <span className="font-mono text-foreground truncate">
              {o.name} · {o.ref}
              {o.status ? <span className="text-muted-foreground"> · {o.status}</span> : null}
            </span>
            <a
              href={`https://supabase.com/dashboard/project/${o.ref}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline shrink-0"
            >
              {t('orphans.open')} <ExternalLink size={12} />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
