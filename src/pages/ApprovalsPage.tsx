import { useCachedState, hasCached } from '@/utils/dataCache';
import { useState, useEffect } from 'react';
import { CheckCircle, XCircle, Shield } from 'lucide-react';
import { AdminService, type PendingProfile } from '@/services/AdminService';
import { useLanguage } from '@/contexts/LanguageContext';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import LoadingSquares from '@/components/brand/LoadingSquares';

const T = {
  title: { es: 'Aprobaciones', en: 'Approvals' },
  subtitle: { es: 'Solicitudes de rol de personas nuevas del equipo', en: 'Role requests from new team members' },
  empty: { es: 'Todo al día', en: 'All caught up' },
  emptyHint: { es: 'No hay solicitudes pendientes', en: 'No pending approval requests' },
  approve: { es: 'Aprobar', en: 'Approve' },
  reject: { es: 'Rechazar', en: 'Reject' },
  loadError: { es: 'No se pudieron cargar las solicitudes', en: 'Failed to load pending users' },
  approveError: { es: 'No se pudo aprobar', en: 'Failed to approve user' },
  rejectError: { es: 'No se pudo rechazar', en: 'Failed to reject user' },
  unknown: { es: 'Sin nombre', en: 'Unknown' },
} as const;

function getInitials(name: string | null): string {
  if (!name) return '?';
  return name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
}

/** Aprobaciones de rol (sólo admin; la ruta la cierra roleAccess y el servidor lo vuelve a comprobar). */
const ApprovalsPage = () => {
  const { lang } = useLanguage();
  const [pendingUsers, setPendingUsers] = useCachedState<PendingProfile[]>('approvals:pending', []);
  const [loading, setLoading] = useState(() => !hasCached('approvals:pending'));
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Todo por el servidor (AdminService): la base ya no deja escribir `role` desde el navegador.
  useEffect(() => {
    AdminService.getPendingUsers()
      .then(setPendingUsers)
      .catch((e) => { console.error('[ApprovalsPage] fetch error:', e); toast.error(T.loadError[lang]); })
      .finally(() => setLoading(false));
  }, [lang]);

  const decide = async (user: PendingProfile, decision: 'approve' | 'reject') => {
    if (decision === 'approve' && !user.pending_role) return;
    setProcessingId(user.id);
    try {
      await AdminService.decideRole(user.id, decision);
      setPendingUsers((prev) => prev.filter((u) => u.id !== user.id));
      const name = user.full_name ?? (lang === 'es' ? 'la persona' : 'user');
      toast.success(
        decision === 'approve'
          ? (lang === 'es' ? `Aprobado: ${name} como ${user.pending_role}` : `Approved ${name} as ${user.pending_role}`)
          : (lang === 'es' ? `Se rechazó la solicitud de ${name}` : `Rejected ${name}'s request`),
      );
    } catch (e) {
      console.error(`[ApprovalsPage] ${decision} error:`, e);
      toast.error(decision === 'approve' ? T.approveError[lang] : T.rejectError[lang]);
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center gap-3">
        <Shield size={22} className="text-primary" />
        <div>
          <h1 className="text-2xl font-bold text-foreground">{T.title[lang]}</h1>
          <p className="text-sm text-muted-foreground mt-1">{T.subtitle[lang]}</p>
        </div>
        {pendingUsers.length > 0 && (
          <span className="ml-auto min-w-[24px] h-6 flex items-center justify-center text-xs font-bold rounded-full bg-primary text-primary-foreground px-2">
            {pendingUsers.length}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16"><LoadingSquares size={32} /></div>
      ) : pendingUsers.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center gap-3 border border-border rounded-xl">
          <CheckCircle size={28} className="text-emerald-500" />
          <p className="text-sm font-medium text-foreground">{T.empty[lang]}</p>
          <p className="text-xs text-muted-foreground">{T.emptyHint[lang]}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {pendingUsers.map((user) => {
            const isProcessing = processingId === user.id;
            return (
              <div key={user.id} className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center gap-4">
                {user.avatar_url ? (
                  <img src={user.avatar_url} alt={user.full_name ?? ''} className="w-10 h-10 rounded-full object-cover shrink-0" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-semibold shrink-0">
                    {getInitials(user.full_name)}
                  </div>
                )}
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-medium text-foreground truncate">{user.full_name ?? T.unknown[lang]}</p>
                  <p className="text-xs text-muted-foreground truncate">{user.email}</p>
                </div>
                {user.pending_role && (
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium border border-border text-foreground">{user.pending_role}</span>
                )}
                <div className="flex gap-2">
                  <Button size="sm" disabled={isProcessing || !user.pending_role} onClick={() => decide(user, 'approve')}>
                    {isProcessing ? <LoadingSquares size={12} /> : <CheckCircle size={14} />}
                    {T.approve[lang]}
                  </Button>
                  <Button size="sm" variant="outline" disabled={isProcessing} onClick={() => decide(user, 'reject')}>
                    <XCircle size={14} />
                    {T.reject[lang]}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ApprovalsPage;
