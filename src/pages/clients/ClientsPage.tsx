import { useCachedState } from '@/utils/dataCache';
import PageLoading from '@/components/brand/PageLoading';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { AdminService } from '@/services/AdminService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import { createDirectClient, getWonDealsForClients, type WonDealClient } from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Clients', es: 'Clientes' },
  subtitle: { en: 'Won deals and their client. Invite the client so they get their panel and only see their project.', es: 'Deals ganados y su cliente. Invita al cliente para que tenga su panel y solo vea su proyecto.' },
  deal: { en: 'Deal', es: 'Deal' },
  contact: { en: 'Contact', es: 'Contacto' },
  client: { en: 'Client panel', es: 'Panel del cliente' },
  none: { en: 'No panel yet', es: 'Sin panel' },
  invite: { en: 'Invite client', es: 'Invitar cliente' },
  resend: { en: 'Resend access', es: 'Reenviar acceso' },
  email: { en: 'Client email', es: 'Correo del cliente' },
  name: { en: 'Name (optional)', es: 'Nombre (opcional)' },
  send: { en: 'Send invitation', es: 'Enviar invitación' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  sent: { en: 'Invitation sent.', es: 'Invitación enviada.' },
  hint: { en: 'The client gets an email to set up access and will only see this project.', es: 'El cliente recibe un correo para entrar y solo verá este proyecto.' },
  mailRequired: { en: 'Write a valid email.', es: 'Escribe un correo válido.' },
  addPartner: { en: 'Add another person', es: 'Agregar otra persona' },
  partner: { en: 'Also sees the panel', es: 'También ve el panel' },
  partnerEmail: { en: 'Email of the other person', es: 'Correo de la otra persona' },
  partnerHint: { en: 'They get their own access and see this same panel: progress, changes, files and payments. Only this project.', es: 'Recibe su propio acceso y ve este mismo panel: avances, cambios, archivos y pagos. Solo este proyecto.' },
  remove: { en: 'Remove', es: 'Quitar' },
  removeConfirm: { en: 'Remove this person from the panel? They will stop seeing the project right away.', es: '¿Quitar a esta persona del panel? Deja de ver el proyecto de inmediato.' },
  removed: { en: 'Removed from the panel.', es: 'Se quitó del panel.' },
  removeFail: { en: 'Could not remove the person.', es: 'No se pudo quitar a la persona.' },
  failed: { en: 'Could not send the invitation.', es: 'No se pudo enviar la invitación.' },
  loadFail: { en: 'Could not load the clients.', es: 'No se pudieron cargar los clientes.' },
  empty: { en: 'No won deals yet. When a seller marks a deal as won, it shows up here.', es: 'Aún no hay deals ganados. Cuando un vendedor marque uno como ganado, aparece aquí.' },

  newClient: { en: 'New client', es: 'Nuevo cliente' },
  newHint: { en: 'Quick add: a client that did not come from a lead (WhatsApp, family, migration). Price and monthly fee can be filled in later.', es: 'Alta rápida: un cliente que no vino de un lead (WhatsApp, familia, migración). El precio y la mensualidad se llenan después.' },
  newName: { en: 'Name or project', es: 'Nombre o proyecto' },
  newWants: { en: 'What they want', es: 'Qué quiere' },
  newPhone: { en: 'Phone (optional)', es: 'Teléfono (opcional)' },
  other: { en: 'Other services (anything beyond site, system and ads)', es: 'Otros servicios (algo más que página, sistema y ads)' },
  otherQuoted: { en: 'Quoted to the client ($)', es: 'Cotizado al cliente ($)' },
  otherMonthly: { en: 'Nebu keeps per month ($)', es: 'Nebu se queda al mes ($)' },
  otherNote: { en: 'Informational: it does not add to the monthly fee or the commission. If there is a real payment, create it in Finance.', es: 'Informativo: no suma a la mensualidad ni a la comisión. Si hay un pago real, créalo en Finanzas.' },
  create: { en: 'Create client', es: 'Crear cliente' },
  nameRequired: { en: 'Write a name.', es: 'Escribe un nombre.' },
  created: { en: 'Client created. Its project group is ready.', es: 'Cliente creado. Su grupo de proyecto ya existe.' },
  createFail: { en: 'Could not create the client.', es: 'No se pudo crear el cliente.' },
};

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const ClientsPage = () => {
  const { lang } = useLanguage();
  const [deals, setDeals] = useCachedState<WonDealClient[] | null>('clients:deals', null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = () => getWonDealsForClients().then((rows) => (rows === null ? setFailed(true) : (setFailed(false), setDeals(rows))));
  useEffect(() => { load(); }, []);

  if (failed && !deals) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!deals) return <PageLoading />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t.subtitle[lang]}</p>
        </div>
        {!adding && <Button onClick={() => setAdding(true)}>{t.newClient[lang]}</Button>}
      </div>
      {adding && <NewClientForm lang={lang} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {deals.length === 0 ? (
        <p className="text-sm text-muted-foreground py-10 text-center">{t.empty[lang]}</p>
      ) : (
        <div className="space-y-3">
          {deals.map((d) => (
            <DealRow key={d.id} deal={d} lang={lang} open={openId === d.id} onOpen={() => setOpenId(d.id)} onClose={() => setOpenId(null)} onDone={() => { setOpenId(null); load(); }} />
          ))}
        </div>
      )}
    </div>
  );
};

const NewClientForm = ({ lang, onClose, onDone }: { lang: Lang; onClose: () => void; onDone: () => void }) => {
  const [name, setName] = useState('');
  const [wants, setWants] = useState('');
  const [phone, setPhone] = useState('');
  const [other, setOther] = useState('');
  const [quoted, setQuoted] = useState('');
  const [keeps, setKeeps] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) return void toast.error(t.nameRequired[lang]);
    setBusy(true);
    const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
    const r = await createDirectClient({ name, wants, phone, otherServices: other, otherQuoted: num(quoted), otherMonthly: num(keeps) });
    setBusy(false);
    if (r === 'ok') { toast.success(t.created[lang]); onDone(); } else toast.error(r === 'bad_name' ? t.nameRequired[lang] : t.createFail[lang]);
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3 max-w-md">
      <p className="text-xs text-muted-foreground">{t.newHint[lang]}</p>
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.newName[lang]} aria-label={t.newName[lang]} disabled={busy} />
      <Input value={wants} onChange={(e) => setWants(e.target.value)} placeholder={t.newWants[lang]} aria-label={t.newWants[lang]} disabled={busy} />
      <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t.newPhone[lang]} aria-label={t.newPhone[lang]} disabled={busy} />
      <Input value={other} onChange={(e) => setOther(e.target.value)} placeholder={t.other[lang]} aria-label={t.other[lang]} disabled={busy} />
      {other.trim() && (
        <>
          <Input type="number" min="0" value={quoted} onChange={(e) => setQuoted(e.target.value)} placeholder={t.otherQuoted[lang]} aria-label={t.otherQuoted[lang]} disabled={busy} />
          <Input type="number" min="0" value={keeps} onChange={(e) => setKeeps(e.target.value)} placeholder={t.otherMonthly[lang]} aria-label={t.otherMonthly[lang]} disabled={busy} />
          <p className="text-xs text-muted-foreground">{t.otherNote[lang]}</p>
        </>
      )}
      <div className="flex gap-2">
        <Button onClick={save} loading={busy}>{t.create[lang]}</Button>
        <Button variant="ghost" onClick={onClose} disabled={busy}>{t.cancel[lang]}</Button>
      </div>
    </div>
  );
};

const DealRow = ({ deal, lang, open, onOpen, onClose, onDone }: { deal: WonDealClient; lang: Lang; open: boolean; onOpen: () => void; onClose: () => void; onDone: () => void }) => {
  const linked = !!deal.client_profile_id;
  // Ya con cliente: se reenvía a SU correo (el servidor sólo acepta al mismo cliente). Sin cliente: se sugiere el del contacto.
  const [email, setEmail] = useState(deal.client_email ?? deal.contact_email ?? '');
  const [name, setName] = useState(deal.client_name ?? deal.contact_name ?? '');
  const [busy, setBusy] = useState(false);
  // «Agregar otra persona» (socio): mismo formulario, correo vacío y la invitación va con partner.
  const [asPartner, setAsPartner] = useState(false);
  const openPartner = () => { setAsPartner(true); setEmail(''); setName(''); onOpen(); };
  const close = () => { setAsPartner(false); setEmail(deal.client_email ?? deal.contact_email ?? ''); setName(deal.client_name ?? deal.contact_name ?? ''); onClose(); };

  const removePartner = async (p: WonDealClient['partners'][number]) => {
    if (!(await wyrdConfirm({ message: `${t.removeConfirm[lang]} (${p.email ?? '—'})`, confirmLabel: t.remove[lang], cancelLabel: t.cancel[lang], danger: true }))) return;
    try { await AdminService.removePartner(deal.id, p.id); toast.success(t.removed[lang]); onDone(); } catch { toast.error(t.removeFail[lang]); }
  };

  const send = async () => {
    if (!EMAIL.test(email.trim())) return void toast.error(t.mailRequired[lang]);
    setBusy(true);
    try {
      await AdminService.inviteClient({ email: email.trim(), fullName: name.trim(), dealId: deal.id, ...(asPartner ? { partner: true } : {}) });
      toast.success(t.sent[lang]);
      setAsPartner(false);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t.failed[lang]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-foreground truncate">{deal.title}</p>
          <p className="text-xs text-muted-foreground truncate">{t.contact[lang]}: {deal.company || deal.contact_name || '—'}</p>
          {deal.other_services && <p className="text-xs text-muted-foreground">{deal.other_services}{deal.other_quoted != null ? ` · ${t.otherQuoted[lang]} ${deal.other_quoted}` : ''}{deal.other_monthly != null ? ` · ${t.otherMonthly[lang]} ${deal.other_monthly}` : ''}</p>}
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-xs ${linked ? 'text-foreground' : 'text-amber-500'}`}>
            {linked ? `${t.client[lang]}: ${deal.client_email ?? '✓'}` : t.none[lang]}
          </span>
          {!open && <Button size="sm" variant={linked ? 'outline' : 'default'} onClick={onOpen}>{linked ? t.resend[lang] : t.invite[lang]}</Button>}
          {!open && linked && <Button size="sm" variant="outline" onClick={openPartner}>{t.addPartner[lang]}</Button>}
        </div>
      </div>
      {deal.partners.length > 0 && (
        <ul className="space-y-1">
          {deal.partners.map((p) => (
            <li key={p.id} className="flex items-center justify-end gap-3 text-xs text-foreground">
              <span>{t.partner[lang]}: {p.email ?? p.full_name ?? '—'}</span>
              <Button size="sm" variant="ghost" onClick={() => removePartner(p)} aria-label={`${t.remove[lang]} ${p.email ?? ''}`}>{t.remove[lang]}</Button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="space-y-3 max-w-md">
          <p className="text-xs text-muted-foreground">{asPartner ? t.partnerHint[lang] : t.hint[lang]}</p>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={asPartner ? t.partnerEmail[lang] : t.email[lang]} aria-label={`${asPartner ? t.partnerEmail[lang] : t.email[lang]} ${deal.title}`} disabled={busy || (linked && !asPartner)} />
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.name[lang]} aria-label={`${t.name[lang]} ${deal.title}`} disabled={busy} />
          <div className="flex gap-2">
            <Button onClick={send} disabled={busy || !email.trim()}>{linked && !asPartner ? t.resend[lang] : t.send[lang]}</Button>
            <Button variant="ghost" onClick={close} loading={busy}>{t.cancel[lang]}</Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ClientsPage;
