import { useCallback, useEffect, useState } from 'react';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import PageLoading from '@/components/brand/PageLoading';
import { useLanguage } from '@/contexts/LanguageContext';
import { AdminService, type TeamProfile } from '@/services/AdminService';
import { getAuditList } from '@/services/data/supabaseData';
import type { AuditEntry } from '@/utils/auditFormat';
import { AuditList } from '@/components/crm/AuditHistory';

const t = {
  title: { en: 'Change history', es: 'Historial de cambios' },
  subtitle: { en: 'Who moved what: reassignments, amounts, charges, team payments and roles. It can only be read: nobody can edit or delete it.', es: 'Quién movió qué: reasignaciones, montos, cobros, pagos al equipo y roles. Solo se puede leer: nadie lo edita ni lo borra.' },
  person: { en: 'Person', es: 'Persona' },
  everyone: { en: 'Everyone', es: 'Todos' },
  from: { en: 'From', es: 'Desde' },
  to: { en: 'To', es: 'Hasta' },
  apply: { en: 'Filter', es: 'Filtrar' },
  empty: { en: 'No changes in this range.', es: 'No hay cambios en este rango.' },
  failed: { en: 'Could not load the history.', es: 'No se pudo cargar el historial.' },
  limit: { en: 'Showing the latest 200.', es: 'Se muestran los últimos 200.' },
};

const AuditPage = () => {
  const { lang } = useLanguage();
  const [team, setTeam] = useState<TeamProfile[]>([]);
  const [person, setPerson] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const rows = await getAuditList({ person, from, to });
    setFailed(rows === null);
    setEntries(rows ?? []);
  }, [person, from, to]);

  useEffect(() => { load(); AdminService.getTeam().then(setTeam).catch(() => setTeam([])); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  if (entries === null) return <PageLoading />;
  return (
    <div className="space-y-6 max-w-4xl mx-auto w-full pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t.title[lang]}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t.subtitle[lang]}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-muted-foreground flex flex-col gap-1">{t.person[lang]}
          <Select value={person} onChange={(e) => setPerson(e.target.value)} className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground">
            <option value="">{t.everyone[lang]}</option>
            {team.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
          </Select>
        </label>
        <label className="text-xs text-muted-foreground flex flex-col gap-1">{t.from[lang]}<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted-foreground flex flex-col gap-1">{t.to[lang]}<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <Button onClick={load}>{t.apply[lang]}</Button>
      </div>
      {failed ? <p className="text-sm text-muted-foreground">{t.failed[lang]}</p>
        : entries.length === 0 ? <p className="text-sm text-muted-foreground">{t.empty[lang]}</p>
        : <div className="rounded-lg border border-border bg-card p-4"><AuditList entries={entries} lang={lang} />{entries.length >= 200 && <p className="text-xs text-muted-foreground mt-3">{t.limit[lang]}</p>}</div>}
    </div>
  );
};

export default AuditPage;
