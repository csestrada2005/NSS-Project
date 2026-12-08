import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import { modalBackdropMotion, modalPanelMotion } from '@/components/ui/modalMotion';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

interface TeamMember {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  avatar_url: string | null;
}

interface Props {
  projectId: string;
  projectName: string;
  onClose: () => void;
}

function Avatar({ name, avatarUrl }: { name: string | null; avatarUrl?: string | null }) {
  const initials = (name ?? '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  if (avatarUrl) return <img src={avatarUrl} alt={name ?? ''} className="w-8 h-8 rounded-full object-cover shrink-0" />;
  return (
    <div className="w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-semibold shrink-0">
      {initials}
    </div>
  );
}

// Sistema (5.5): el rol no es un estado; sólo admin lleva el rojo de marca.
const ROLE_BADGE: Record<string, string> = {
  admin: 'bg-primary/15 text-primary',
  dev: 'bg-neutral-800 text-neutral-300',
};

const api = async (url: string, init: RequestInit = {}) => {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization } });
};

/** SH1: el dueño elige admins/devs del equipo; ellos ven y editan este MISMO proyecto, sin aceptar nada. */
export function ShareProjectModal({ projectId, onClose }: Props) {
  const { t } = useForgeLang();
  const url = `/api/projects/${projectId}/share`;
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [members, setMembers] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api(url);
      if (!r.ok) throw new Error(String(r.status));
      const body = await r.json();
      setTeam(body.team ?? []);
      setMembers(new Set(body.members ?? []));
    } catch {
      setFailed(true);
    }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  const toggle = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const share = async () => {
    if (picked.size === 0) return;
    setSending(true);
    try {
      const r = await api(url, { method: 'POST', body: JSON.stringify({ userIds: [...picked] }) });
      if (!r.ok) throw new Error(String(r.status));
      toast.success(t('share.sent'));
      setMembers((prev) => new Set([...prev, ...picked]));
      setPicked(new Set());
    } catch {
      toast.error(t('share.sendFailed'));
    } finally {
      setSending(false);
    }
  };

  const revoke = async (userId: string) => {
    setRemoving(userId);
    try {
      const r = await api(`${url}/${userId}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(String(r.status));
      setMembers((prev) => { const next = new Set(prev); next.delete(userId); return next; });
      toast.success(t('share.revoked'));
    } catch {
      toast.error(t('share.revokeFailed'));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <>
      <motion.div {...modalBackdropMotion} className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none p-4">
        <motion.div
          {...modalPanelMotion}
          className="nebu-modal bg-card border border-border rounded-2xl w-full max-w-lg shadow-2xl pointer-events-auto flex flex-col max-h-[90vh]"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
            <h2 className="text-sm font-semibold text-foreground">{t('dashboard.shareProject')}</h2>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
              aria-label={t('common.close')}
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
            <p className="text-xs text-muted-foreground">{t('share.hint')}</p>
            {failed ? (
              <p className="text-sm text-red-400 py-6 text-center">{t('share.loadFailed')}</p>
            ) : !team ? (
              <div className="flex justify-center py-8"><LoadingSquares size={18} /></div>
            ) : team.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">{t('share.empty')}</p>
            ) : (
              <ul className="space-y-2" data-testid="share-team">
                {team.map((p) => {
                  const has = members.has(p.id);
                  return (
                    <li key={p.id}>
                      <label className={`flex items-center gap-3 p-3 rounded-xl border border-border/50 bg-accent/50 ${has ? '' : 'cursor-pointer hover:border-primary'}`}>
                        {!has && (
                          <input
                            type="checkbox"
                            checked={picked.has(p.id)}
                            onChange={() => toggle(p.id)}
                            className="accent-primary w-4 h-4 shrink-0"
                          />
                        )}
                        <Avatar name={p.full_name} avatarUrl={p.avatar_url} />
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-medium text-foreground truncate">{p.full_name ?? t('share.unknown')}</span>
                          <span className="block text-xs text-muted-foreground truncate">{p.email}</span>
                        </span>
                        {p.role && (
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${ROLE_BADGE[p.role] ?? 'bg-accent text-muted-foreground'}`}>{p.role}</span>
                        )}
                        {has && (
                          <>
                            <span className="text-xs text-muted-foreground">{t('share.hasAccess')}</span>
                            <button
                              type="button"
                              onClick={() => revoke(p.id)}
                              disabled={removing === p.id}
                              className="text-xs text-red-400 hover:text-red-300 transition-colors px-2 py-1 rounded-lg hover:bg-red-500/10 disabled:opacity-50"
                            >
                              {t('share.revoke')}
                            </button>
                          </>
                        )}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="px-6 py-4 border-t border-border shrink-0">
            <button
              onClick={share}
              disabled={picked.size === 0 || sending}
              className="nebu-cta w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-primary hover:bg-primary/90 text-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {sending && <LoadingSquares size={14} />}
              {t('share.send')}
              {picked.size > 0 && ` (${picked.size})`}
            </button>
          </div>
        </motion.div>
      </div>
    </>
  );
}
