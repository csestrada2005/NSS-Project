import { Select } from '@/components/ui/Select';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AdminService, type TeamProfile } from '@/services/AdminService';

type Lang = 'en' | 'es';

const t = {
  reassign: { en: 'Reassign', es: 'Reasignar' },
  assign: { en: 'Assign to…', es: 'Asignar a…' },
  pick: { en: 'Choose a seller…', es: 'Elige un vendedor…' },
  reason: { en: 'Reason (optional)', es: 'Motivo (opcional)' },
  confirm: { en: 'Confirm', es: 'Confirmar' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  done: { en: 'Reassigned. Both sellers were notified.', es: 'Reasignado. Se avisó a los vendedores.' },
  failed: { en: 'Could not reassign.', es: 'No se pudo reasignar.' },
  owner: { en: 'Owner', es: 'Dueño' },
  noOwner: { en: 'In the Pool', es: 'En el Pool' },
};

/** Quién puede recibir: vendedores y admins (server/reassign.js). */
export const canReceive = (p: TeamProfile) => p.role === 'vendedor' || p.role === 'admin';

export const personName = (team: TeamProfile[], id: string | null | undefined, lang: Lang): string => {
  if (!id) return t.noOwner[lang];
  const p = team.find((x) => x.id === id);
  return p?.full_name || p?.email || '—';
};

interface Props {
  kind: 'lead' | 'deal';
  id: string;
  currentOwnerId: string | null;
  team: TeamProfile[];
  lang: Lang;
  onDone: () => void;
}

/** Línea «Dueño: X» + selector para pasar el lead o deal a otro vendedor. Sólo se monta para el admin. */
const ReassignControl = ({ kind, id, currentOwnerId, team, lang, onDone }: Props) => {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = async () => {
    setBusy(true);
    try {
      await AdminService.reassign(kind, id, pick, reason);
      toast.success(t.done[lang]);
      setOpen(false);
      setPick('');
      setReason('');
      onDone();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t.failed[lang]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted-foreground">{t.owner[lang]}: <span className="text-foreground">{personName(team, currentOwnerId, lang)}</span></span>
      {!open ? (
        <button onClick={() => setOpen(true)} className="underline text-muted-foreground hover:text-foreground">{currentOwnerId ? t.reassign[lang] : t.assign[lang]}</button>
      ) : (
        <>
          <Select value={pick} onChange={(e) => setPick(e.target.value)} disabled={busy} aria-label={t.pick[lang]} className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground">
            <option value="">{t.pick[lang]}</option>
            {team.filter((p) => canReceive(p) && p.id !== currentOwnerId).map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
          </Select>
          {pick && <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 300))} disabled={busy} placeholder={t.reason[lang]} aria-label={t.reason[lang]} className="h-7 w-48 rounded-md border border-border bg-background px-2 text-xs text-foreground" />}
          {pick && <Button size="sm" onClick={apply} loading={busy}>{t.confirm[lang]}</Button>}
          <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setPick(''); }} disabled={busy}>{t.cancel[lang]}</Button>
        </>
      )}
    </div>
  );
};

export default ReassignControl;
