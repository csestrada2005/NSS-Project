import { useState } from 'react';
import { WyrdOwl } from '../brand/WyrdOwlLazy';
import { allAnswered, type BriefQuestion } from '@/utils/briefQuestions.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/**
 * 6D-2 (2026-10-28): preguntas ANTES de proponer los estilos, para que las respuestas cambien qué estilos se recomiendan.
 * El búho grande a la izquierda y las preguntas en el centro. Cada una tiene 3 respuestas de la IA (la primera, recomendada) y
 * «Otra respuesta» con texto libre; no hay botón de saltar: «Continuar» se habilita al contestarlas todas.
 */
export function QuestionsScreen({ questions, onDone }: { questions: BriefQuestion[]; onDone: (answers: string[]) => void }) {
  const { t } = useForgeLang();
  const OTHER = 3;
  const [picks, setPicks] = useState<{ pick: number | null; text: string }[]>(() => questions.map(() => ({ pick: null, text: '' })));
  const [sent, setSent] = useState(false);
  const answers = questions.map((q, i) => (picks[i]?.pick === OTHER ? picks[i].text : picks[i]?.pick != null ? q.options[picks[i].pick!] : ''));
  const answered = allAnswered(questions, answers);
  const setPick = (i: number, next: Partial<{ pick: number | null; text: string }>) =>
    setPicks((prev) => prev.map((p, j) => (j === i ? { ...p, ...next } : p)));

  return (
    <div className="absolute inset-0 z-40 overflow-y-auto bg-background">
      <div className="mx-auto max-w-5xl px-4 py-8 flex flex-col md:flex-row gap-8 items-start">
        <div className="shrink-0 mx-auto md:mx-0 md:sticky md:top-8"><WyrdOwl size={200} state="speaking" title="Wyrd" /></div>
        <div className="min-w-0 flex-1 flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold text-foreground">{t('direction.q.title')}</h2>
            {!answered && <p className="text-sm text-muted-foreground">{t('direction.q.hint')}</p>}
          </div>
          {questions.map((q, i) => (
            <fieldset key={q.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
              <legend className="text-sm font-medium text-foreground px-1">{q.q}</legend>
              {[...q.options, null].map((opt, k) => (
                <label key={k} className="flex items-start gap-2 text-sm cursor-pointer">
                  <input type="radio" name={q.id} checked={picks[i]?.pick === k} onChange={() => setPick(i, { pick: k })} className="mt-1" />
                  <span className="flex flex-wrap items-center gap-2">
                    {opt ?? t('direction.q.other')}
                    {k === 0 && (
                      <span className="text-[10px] uppercase tracking-wide rounded-full bg-primary/15 text-primary px-2 py-0.5">
                        {t('direction.recommended')}
                      </span>
                    )}
                  </span>
                </label>
              ))}
              {picks[i]?.pick === OTHER && (
                <input
                  type="text"
                  autoFocus
                  value={picks[i].text}
                  maxLength={300}
                  onChange={(e) => setPick(i, { text: e.target.value })}
                  placeholder={t('direction.q.otherPlaceholder')}
                  className="ml-6 rounded-md border border-border bg-background px-3 py-1.5 text-sm"
                />
              )}
            </fieldset>
          ))}
          <button
            type="button"
            disabled={!answered || sent}
            onClick={() => { setSent(true); onDone(answers); }}
            className="self-start bg-primary text-white px-5 py-2 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('direction.q.continue')}
          </button>
        </div>
      </div>
    </div>
  );
}
