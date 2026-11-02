import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { getRoleInstructions, saveRoleInstructions, INSTRUCTION_ROLES, type InstructionRole } from '@/services/data/supabaseData';
import NebuLoader from '@/components/brand/NebuLoader';

const t = {
  title: { en: 'Instructions', es: 'Instrucciones' },
  subtitleAdmin: { en: 'Write what each role has to know and do. Each person only sees the text of their own role.', es: 'Escribe lo que cada rol debe saber y hacer. Cada persona solo ve el texto de su propio rol.' },
  subtitleUser: { en: 'What your role has to know and do.', es: 'Lo que tu rol debe saber y hacer.' },
  none: { en: 'The admin has not written the instructions for your role yet.', es: 'El admin aún no escribe las instrucciones de tu rol.' },
  placeholder: { en: 'Write the instructions for this role…', es: 'Escribe las instrucciones de este rol…' },
  save: { en: 'Save', es: 'Guardar' },
  saved: { en: 'Saved.', es: 'Guardado.' },
  error: { en: 'Could not save. Your text is still here.', es: 'No se pudo guardar. Tu texto sigue aquí.' },
  loadFail: { en: 'Could not load the instructions.', es: 'No se pudieron cargar las instrucciones.' },
};
const roleName: Record<string, { en: string; es: string }> = {
  vendedor: { en: 'Sales', es: 'Vendedor' }, marketing: { en: 'Marketing', es: 'Marketing' }, disenadora: { en: 'Designer', es: 'Diseñadora' },
  finanzas: { en: 'Finance', es: 'Finanzas' }, socio: { en: 'Partner', es: 'Socio' },
};

const InstructionsPage = () => {
  const { lang } = useLanguage();
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [texts, setTexts] = useState<Record<string, string> | null>(null);
  const [failed, setFailed] = useState(false);
  const [role, setRole] = useState<InstructionRole>('vendedor');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => { getRoleInstructions().then((r) => (r === null ? setFailed(true) : setTexts(r))); }, []);

  // Sin efecto que copie el texto al editor: lo escrito (edits) manda; si no hay, el guardado.
  const draft = edits[role] ?? texts?.[role] ?? '';

  const save = async () => {
    if (!user || saving) return;
    setSaving(true);
    const ok = await saveRoleInstructions(role, draft, user.id);
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    setTexts((prev) => ({ ...(prev ?? {}), [role]: draft }));
    setEdits(({ [role]: _saved, ...rest }) => rest);
    toast.success(t.saved[lang]);
  };

  if (failed) return <p className="text-sm text-muted-foreground py-10 text-center">{t.loadFail[lang]}</p>;
  if (!texts) return <div className="flex items-center justify-center py-20"><NebuLoader size={64} /></div>;

  const own = profile?.role ? texts[profile.role] : undefined;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
        <p className="text-sm text-muted-foreground mt-1">{(isAdmin ? t.subtitleAdmin : t.subtitleUser)[lang]}</p>
      </div>
      {isAdmin ? (
        <>
          <div className="flex flex-wrap gap-1 border-b border-border">
            {INSTRUCTION_ROLES.map((r) => (
              <button key={r} onClick={() => setRole(r)} className={`px-3 py-2 text-sm font-medium -mb-px border-b-2 transition-colors ${role === r ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{roleName[r][lang]}</button>
            ))}
          </div>
          <textarea aria-label={t.placeholder[lang]} value={draft} onChange={(e) => setEdits((prev) => ({ ...prev, [role]: e.target.value }))} maxLength={20000} rows={14} placeholder={t.placeholder[lang]} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
          <Button size="sm" onClick={save} disabled={saving || draft === (texts[role] ?? '')}>{t.save[lang]}</Button>
        </>
      ) : own?.trim() ? (
        <div className="rounded-lg border border-border bg-card p-4 text-sm text-foreground whitespace-pre-wrap">{own}</div>
      ) : (
        <p className="text-sm text-muted-foreground py-8 text-center">{t.none[lang]}</p>
      )}
    </div>
  );
};

export default InstructionsPage;
