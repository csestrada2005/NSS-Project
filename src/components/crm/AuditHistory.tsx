import { useState } from 'react';
import { getAuditFor } from '@/services/data/supabaseData';
import { describeAudit, type AuditEntry } from '@/utils/auditFormat';

type Lang = 'en' | 'es';

const t = {
  show: { en: 'History', es: 'Historial' },
  hide: { en: 'Hide history', es: 'Ocultar historial' },
  empty: { en: 'No changes recorded yet.', es: 'Aún no hay cambios registrados.' },
  failed: { en: 'Could not load the history.', es: 'No se pudo cargar el historial.' },
  reason: { en: 'Reason', es: 'Motivo' },
};

export const auditWhen = (iso: string, lang: Lang) => new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Renglones del historial (lo más nuevo primero). Compartido por la vista de un lead/deal y la general del admin. */
export const AuditList = ({ entries, lang }: { entries: AuditEntry[]; lang: Lang }) => (
  <ul className="space-y-1.5">
    {entries.map((e) => (
      <li key={e.id} className="text-xs text-muted-foreground">
        <span className="text-foreground/70">{auditWhen(e.at, lang)}</span> · {describeAudit(e, lang)}
        {e.subject_label ? <span className="text-foreground/80"> · {e.subject_label}</span> : null}
        {e.reason ? <span className="block pl-3 italic">{t.reason[lang]}: {e.reason}</span> : null}
      </li>
    ))}
  </ul>
);

/** «Historial» de un lead o deal: se abre al pulsar y lo pide a la base (que decide si esta persona puede verlo). */
const AuditHistory = ({ kind, id, lang }: { kind: 'lead' | 'deal'; id: string; lang: Lang }) => {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    const rows = await getAuditFor(kind, id);
    setFailed(rows === null);
    setEntries(rows);
  };

  return (
    <div className="basis-full text-xs">
      <button onClick={toggle} className="underline text-muted-foreground hover:text-foreground">{open ? t.hide[lang] : t.show[lang]}</button>
      {open && (
        <div className="mt-2 pt-2 border-t border-border">
          {failed ? <p className="text-muted-foreground">{t.failed[lang]}</p>
            : entries === null ? <p className="text-muted-foreground">…</p>
            : entries.length === 0 ? <p className="text-muted-foreground">{t.empty[lang]}</p>
            : <AuditList entries={entries} lang={lang} />}
        </div>
      )}
    </div>
  );
};

export default AuditHistory;
