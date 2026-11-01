import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { QUESTIONS, needsPersonality, scoreAnswers, type Answers } from '@/utils/personality';
import { saveMemberProfile } from '@/services/data/supabaseData';

type Lang = 'en' | 'es';

const t = {
  title: { en: 'Welcome to Nebu', es: 'Bienvenido a Nebu' },
  intro: { en: 'Before you start, tell us a little about you. It takes about two minutes and you only do it once.', es: 'Antes de empezar, cuéntanos un poco de ti. Toma unos dos minutos y se hace una sola vez.' },
  name: { en: 'Full name', es: 'Nombre completo' },
  age: { en: 'Age', es: 'Edad' },
  how: { en: 'How do you work?', es: '¿Cómo trabajas?' },
  howHint: { en: 'There are no right answers. We use this to pair you with the people you work best with.', es: 'No hay respuestas correctas. Lo usamos para emparejarte con las personas con las que mejor trabajas.' },
  save: { en: 'Finish and enter', es: 'Terminar y entrar' },
  needName: { en: 'Write your name.', es: 'Escribe tu nombre.' },
  needAge: { en: 'Write a valid age (14 to 100).', es: 'Escribe una edad válida (14 a 100).' },
  needAnswers: { en: 'Answer all the questions.', es: 'Contesta todas las preguntas.' },
  failed: { en: 'Could not save. Try again.', es: 'No se pudo guardar. Intenta de nuevo.' },
};

/** Encuesta de bienvenida (CRM bloque 4a): nombre y edad para todos; vendedor y dev además el cuestionario de trabajo. */
const OnboardingSurvey = ({ userId, role, initialName, onDone }: { userId: string; role: string | null | undefined; initialName?: string | null; onDone: () => void }) => {
  const { lang } = useLanguage();
  const [name, setName] = useState(initialName ?? '');
  const [age, setAge] = useState('');
  const [answers, setAnswers] = useState<Answers>({});
  const [busy, setBusy] = useState(false);
  const withQuiz = needsPersonality(role);

  const submit = async () => {
    const years = Number(age);
    if (!name.trim()) return void toast.error(t.needName[lang]);
    if (!Number.isInteger(years) || years < 14 || years > 100) return void toast.error(t.needAge[lang]);
    const axes = scoreAnswers(answers);
    if (withQuiz && !axes) return void toast.error(t.needAnswers[lang]);
    setBusy(true);
    const ok = await saveMemberProfile(userId, { fullName: name.trim(), age: years, personality: withQuiz && axes ? { version: 1, answers, axes } : {} });
    setBusy(false);
    if (!ok) return void toast.error(t.failed[lang]);
    onDone();
  };

  return (
    <div className="nebu-crm min-h-screen overflow-y-auto bg-background">
      <div className="mx-auto max-w-xl px-4 py-10 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t.title[lang]}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t.intro[lang]}</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
          <div className="space-y-1">
            <label className="text-sm font-medium text-foreground" htmlFor="ob-name">{t.name[lang]}</label>
            <Input id="ob-name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-foreground" htmlFor="ob-age">{t.age[lang]}</label>
            <Input id="ob-age" type="number" min={14} max={100} value={age} onChange={(e) => setAge(e.target.value)} disabled={busy} />
          </div>
        </div>

        {withQuiz && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-foreground">{t.how[lang]}</h2>
              <p className="text-xs text-muted-foreground">{t.howHint[lang]}</p>
            </div>
            {QUESTIONS.map((q, i) => (
              <fieldset key={q.id} className="rounded-lg border border-border bg-card p-3 space-y-2">
                <legend className="px-1 text-sm font-medium text-foreground">{i + 1}. {q.text[lang]}</legend>
                {(['a', 'b'] as const).map((side) => (
                  <label key={side} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm cursor-pointer transition-colors ${answers[q.id] === side ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                    <input type="radio" name={`q${q.id}`} checked={answers[q.id] === side} onChange={() => setAnswers((p) => ({ ...p, [q.id]: side }))} disabled={busy} className="mt-1" />
                    <span>{q[side][lang]}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        )}

        <Button onClick={submit} disabled={busy} className="w-full">{t.save[lang]}</Button>
      </div>
    </div>
  );
};

export default OnboardingSurvey;
export type { Lang };
