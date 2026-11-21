import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import PageLoading from '@/components/brand/PageLoading';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { getWyrdRules, saveWyrdRules } from '@/services/data/supabaseData';

const t = {
  title: { en: 'Wyrd rules', es: 'Reglas de Wyrd' },
  subtitle: { en: 'How we work in Wyrd and what must not be touched. Written by the admin.', es: 'Cómo se trabaja en Wyrd y qué no se toca. Las escribe el admin.' },
  empty: { en: 'The admin has not written the rules yet.', es: 'El admin aún no escribió las reglas.' },
  placeholder: { en: 'Write the rules for developers…', es: 'Escribe las reglas para los desarrolladores…' },
  save: { en: 'Save', es: 'Guardar' },
  saved: { en: 'Rules saved. Developers see them now.', es: 'Reglas guardadas. Los desarrolladores ya las ven.' },
  error: { en: 'Something went wrong. Try again.', es: 'Algo salió mal. Intenta de nuevo.' },
  failed: { en: 'Could not load the rules.', es: 'No se pudieron cargar las reglas.' },
};

const RulesPage = () => {
  const { lang } = useLanguage();
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [saved, setSaved] = useState<string | null | undefined>(undefined);   // undefined = cargando, null = no se pudo leer
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { getWyrdRules().then((b) => { setSaved(b); setDraft(b ?? ''); }); }, []);

  const save = async () => {
    setSaving(true);
    const ok = await saveWyrdRules(draft);
    setSaving(false);
    if (!ok) return void toast.error(t.error[lang]);
    setSaved(draft);
    toast.success(t.saved[lang]);
  };

  if (saved === undefined) return <PageLoading />;
  return (
    <div className="space-y-4 max-w-3xl mx-auto w-full pb-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{t.title[lang]}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t.subtitle[lang]}</p>
      </div>
      {saved === null ? <p className="text-sm text-muted-foreground">{t.failed[lang]}</p>
        : isAdmin ? (
          <>
            {!saved.trim() && <p className="text-sm text-muted-foreground">{t.empty[lang]}</p>}
            <textarea aria-label={t.placeholder[lang]} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t.placeholder[lang]} maxLength={20000} rows={16}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
            <Button onClick={save} disabled={saving || draft === saved}>{t.save[lang]}</Button>
          </>
        ) : saved.trim() ? <p className="whitespace-pre-wrap text-sm text-foreground rounded-lg border border-border bg-card p-4">{saved}</p>
          : <p className="text-sm text-muted-foreground">{t.empty[lang]}</p>}
    </div>
  );
};

export default RulesPage;
