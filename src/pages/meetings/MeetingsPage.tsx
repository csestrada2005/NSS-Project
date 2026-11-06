import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CalendarClock, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import PageLoading from '@/components/brand/PageLoading';
import { useLanguage } from '@/contexts/LanguageContext';
import { useCachedState } from '@/utils/dataCache';
import { SupabaseService } from '@/services/SupabaseService';

type Lang = 'en' | 'es';
interface Meeting {
  id: string;
  topic: string;
  proposed_at: string;
  duration_min: number;
  status: 'pending' | 'confirmed' | 'cancelled';
  meet_url: string | null;
  mail_sent: boolean;
  requester: { name: string; email: string } | null;
}

const SLOTS = Array.from({ length: 25 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const DURATIONS = [15, 30, 45, 60];

const t = {
  title: { en: 'Meetings', es: 'Juntas' },
  subtitle: { en: 'Ask for a video call. An admin confirms it and you get a Google Meet link by email.', es: 'Pide una videollamada. Un admin la confirma y te llega el enlace de Google Meet por correo.' },
  topic: { en: 'What is it about?', es: '¿De qué trata?' },
  date: { en: 'Day', es: 'Día' },
  time: { en: 'Time', es: 'Hora' },
  length: { en: 'Length', es: 'Duración' },
  min: { en: 'min', es: 'min' },
  ask: { en: 'Request meeting', es: 'Pedir junta' },
  pickDate: { en: 'Pick a day.', es: 'Elige un día.' },
  sent: { en: 'Request sent. We will confirm it soon.', es: 'Petición enviada. La confirmamos pronto.' },
  confirmed: { en: 'Meeting confirmed.', es: 'Junta confirmada.' },
  confirmedCal: { en: 'Meeting confirmed and added to the requester\'s calendar.', es: 'Junta confirmada y agregada al calendario de quien la pidió.' },
  confirmedNoMail: { en: 'Meeting confirmed, but the email could not be sent. Share the Meet link yourself.', es: 'Junta confirmada, pero el correo no salió. Comparte tú el enlace de Meet.' },
  cancelled: { en: 'Meeting cancelled.', es: 'Junta cancelada.' },
  error: { en: 'Something went wrong. Try again.', es: 'Algo salió mal. Intenta de nuevo.' },
  loadFail: { en: 'Could not load the meetings.', es: 'No se pudieron cargar las juntas.' },
  empty: { en: 'No meetings yet.', es: 'Todavía no hay juntas.' },
  confirm: { en: 'Confirm', es: 'Confirmar' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  join: { en: 'Open Meet', es: 'Abrir Meet' },
  mailNotSent: { en: 'Confirmation email not sent', es: 'El correo de confirmación no salió' },
  status: { pending: { en: 'Waiting for an admin', es: 'Esperando a un admin' }, confirmed: { en: 'Confirmed', es: 'Confirmada' }, cancelled: { en: 'Cancelled', es: 'Cancelada' } } as Record<string, Record<Lang, string>>,
};

async function call(url: string, init: RequestInit = {}): Promise<{ ok: boolean; body: any }> {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization } });
  return { ok: r.ok, body: await r.json().catch(() => ({})) };
}

const when = (iso: string, lang: Lang) => new Date(iso).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const MeetingsPage = () => {
  const { lang } = useLanguage();
  const [data, setData] = useCachedState<{ admin: boolean; meetings: Meeting[] } | null>('meetings:list', null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const r = await call('/api/crm/meetings').catch(() => null);
    if (!r?.ok) return setFailed(true);
    setFailed(false);
    setData(r.body);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (failed && !data) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!data) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
      </div>
      <NewMeeting lang={lang} onCreated={load} />
      {data.meetings.length === 0 && <p className="text-sm text-muted-foreground py-8 text-center">{t.empty[lang]}</p>}
      <div className="space-y-2">
        {data.meetings.map((m) => <Row key={m.id} m={m} admin={data.admin} lang={lang} onChanged={load} />)}
      </div>
    </div>
  );
};

const NewMeeting = ({ lang, onCreated }: { lang: Lang; onCreated: () => void }) => {
  const [topic, setTopic] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [duration, setDuration] = useState('30');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!date) return void toast.error(t.pickDate[lang]);
    setSaving(true);
    const r = await call('/api/crm/meetings', { method: 'POST', body: JSON.stringify({ topic, proposedAt: new Date(`${date}T${time}:00`).toISOString(), durationMin: Number(duration) }) }).catch(() => null);
    setSaving(false);
    if (!r?.ok) return void toast.error(r?.body?.error || t.error[lang]);
    toast.success(t.sent[lang]);
    setTopic(''); setDate('');
    onCreated();
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3">
      <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t.topic[lang]} aria-label={t.topic[lang]} disabled={saving} maxLength={200} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t.date[lang]}</label>
          <DatePicker lang={lang} value={date} onChange={(e) => setDate(e.target.value)} disabled={saving} className="w-44" />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t.time[lang]}</label>
          <Select aria-label={t.time[lang]} value={time} onChange={(e) => setTime(e.target.value)} disabled={saving} className="h-10 rounded-md border border-border bg-background px-2 text-sm text-foreground">
            {SLOTS.map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t.length[lang]}</label>
          <Select aria-label={t.length[lang]} value={duration} onChange={(e) => setDuration(e.target.value)} disabled={saving} className="h-10 rounded-md border border-border bg-background px-2 text-sm text-foreground">
            {DURATIONS.map((d) => <option key={d} value={String(d)}>{d} {t.min[lang]}</option>)}
          </Select>
        </div>
        <Button onClick={submit} loading={saving} className="gap-1.5"><CalendarClock size={14} />{t.ask[lang]}</Button>
      </div>
    </div>
  );
};

const Row = ({ m, admin, lang, onChanged }: { m: Meeting; admin: boolean; lang: Lang; onChanged: () => void }) => {
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const pending = m.status === 'pending';
  const color = useMemo(() => (m.status === 'confirmed' ? 'text-emerald-600' : m.status === 'cancelled' ? 'text-muted-foreground' : 'text-amber-600'), [m.status]);

  const act = async (kind: 'confirm' | 'cancel') => {
    setBusy(kind);
    const r = await call(`/api/crm/meetings/${m.id}/${kind}`, { method: 'POST' }).catch(() => null);
    setBusy(null);
    if (!r?.ok) {
      toast.error(r?.body?.error || t.error[lang]);
      return onChanged();
    }
    if (kind === 'cancel') toast.success(t.cancelled[lang]);
    else if (r.body.mailSent) toast.success(r.body.clientCalendar ? t.confirmedCal[lang] : t.confirmed[lang]);
    else toast.warning(t.confirmedNoMail[lang]);
    onChanged();
  };

  return (
    <div className="rounded-lg border border-border bg-card p-3 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className={`font-medium text-foreground ${m.status === 'cancelled' ? 'line-through opacity-60' : ''}`}>{m.topic}</p>
        <p className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-3">
          <span>{when(m.proposed_at, lang)} · {m.duration_min} {t.min[lang]}</span>
          {admin && m.requester && <span>{m.requester.name}</span>}
          <span className={color}>{t.status[m.status][lang]}</span>
          {m.status === 'confirmed' && !m.mail_sent && <span className="text-amber-600">{t.mailNotSent[lang]}</span>}
        </p>
        {m.status === 'confirmed' && m.meet_url && (
          <a href={m.meet_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><Video size={14} />{t.join[lang]}</a>
        )}
      </div>
      {pending && (
        <div className="flex gap-2 shrink-0">
          {admin && <Button onClick={() => act('confirm')} loading={busy === 'confirm'} disabled={busy !== null}>{t.confirm[lang]}</Button>}
          <Button variant="outline" onClick={() => act('cancel')} loading={busy === 'cancel'} disabled={busy !== null}>{t.cancel[lang]}</Button>
        </div>
      )}
    </div>
  );
};

export default MeetingsPage;
