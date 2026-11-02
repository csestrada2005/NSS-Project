import { Select } from '@/components/ui/Select';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AdminService } from '@/services/AdminService';
import { getInvitableProjects } from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

const t = {
  button: { en: 'Invite client', es: 'Invitar cliente' },
  email: { en: 'Client email', es: 'Correo del cliente' },
  name: { en: 'Name (optional)', es: 'Nombre (opcional)' },
  project: { en: 'Project', es: 'Proyecto' },
  pick: { en: 'Choose a project…', es: 'Elige un proyecto…' },
  noProjects: { en: 'There are no projects without a client. Create one in Projects first.', es: 'No hay proyectos sin cliente. Crea uno primero en Proyectos.' },
  send: { en: 'Send invitation', es: 'Enviar invitación' },
  cancel: { en: 'Cancel', es: 'Cancelar' },
  sent: { en: 'Invitation sent.', es: 'Invitación enviada.' },
  hint: { en: 'The client gets an email to set up access and will only see this project.', es: 'El cliente recibe un correo para entrar y solo verá este proyecto.' },
  mailRequired: { en: 'Write a valid email.', es: 'Escribe un correo válido.' },
  failed: { en: 'Could not send the invitation.', es: 'No se pudo enviar la invitación.' },
};

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** Invitar a un cliente a UN proyecto (server: POST /api/admin/clients/invite). Sólo se monta para el admin. */
const InviteClient = ({ lang }: { lang: Lang }) => {
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<{ id: string; title: string }[] | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open && projects === null) getInvitableProjects().then(setProjects); }, [open, projects]);

  const reset = () => { setOpen(false); setEmail(''); setName(''); setProjectId(''); };

  const send = async () => {
    if (!EMAIL.test(email.trim()) || !projectId) return void toast.error(t.mailRequired[lang]);
    setBusy(true);
    try {
      await AdminService.inviteClient({ email: email.trim(), fullName: name.trim(), projectId });
      toast.success(t.sent[lang]);
      setProjects((prev) => (prev ?? []).filter((p) => p.id !== projectId));
      reset();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t.failed[lang]);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return <Button variant="outline" onClick={() => setOpen(true)} className="gap-1.5"><Mail size={14} />{t.button[lang]}</Button>;

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3 max-w-md">
      <p className="text-xs text-muted-foreground">{t.hint[lang]}</p>
      <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t.email[lang]} aria-label={t.email[lang]} disabled={busy} />
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.name[lang]} aria-label={t.name[lang]} disabled={busy} />
      {projects !== null && projects.length === 0 ? (
        <p className="text-sm text-amber-500">{t.noProjects[lang]}</p>
      ) : (
        <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={busy || projects === null} aria-label={t.project[lang]} className="h-10 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground">
          <option value="">{t.pick[lang]}</option>
          {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </Select>
      )}
      <div className="flex gap-2">
        <Button onClick={send} disabled={busy || !email.trim() || !projectId}>{t.send[lang]}</Button>
        <Button variant="ghost" onClick={reset} disabled={busy}>{t.cancel[lang]}</Button>
      </div>
    </div>
  );
};

export default InviteClient;
