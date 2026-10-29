import { useState } from 'react';
import { WyrdOwl } from '../brand/WyrdOwlLazy';
import { allAnswered, NO_DATA, type BriefQuestion } from '@/utils/briefQuestions.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';

/**
 * 6D-2 (2026-10-28): preguntas ANTES de proponer los estilos, para que las respuestas cambien qué estilos se recomiendan.
 * Cada una tiene 3 respuestas de la IA (la primera, recomendada) y «Otra respuesta» con texto libre; no hay botón de saltar:
 * «Continuar» se habilita al contestarlas todas.
 * 2026-10-29: respuestas como tarjetas que se tocan (el radio sigue ahí, oculto, para teclado y lectores), avance arriba y
 * botón fijo abajo. Mismo lenguaje visual que el resto de Wyrd (bg-card, border-border, primary).
 */
export function QuestionsScreen({ questions, onDone }: { questions: BriefQuestion[]; onDone: (answers: string[]) => void }) {
  const { t } = useForgeLang();
  const OTHER = 3;
  const NONE = 4; // solo preguntas de dato: «No tengo / no mostrar»
  const [picks, setPicks] = useState<{ pick: number | null; text: string }[]>(() => questions.map(() => ({ pick: null, text: '' })));
  const [sent, setSent] = useState(false);
  const answers = questions.map((q, i) => (picks[i]?.pick === NONE ? NO_DATA : picks[i]?.pick === OTHER ? picks[i].text : picks[i]?.pick != null ? q.options[picks[i].pick!] : ''));
  const answered = allAnswered(questions, answers);
  const done = answers.filter((a) => a.trim()).length;
  const setPick = (i: number, next: Partial<{ pick: number | null; text: string }>) =>
    setPicks((prev) => prev.map((p, j) => (j === i ? { ...p, ...next } : p)));

  return (
    <div className="absolute inset-0 z-40 overflow-y-auto bg-background">
      <div className="mx-auto max-w-4xl px-4 pt-8 pb-28 flex flex-col md:flex-row gap-8 items-start">
        <div className="shrink-0 mx-auto md:mx-0 md:sticky md:top-8"><WyrdOwl size={140} state="speaking" title="Wyrd" /></div>
        <div className="min-w-0 flex-1 flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold text-foreground">{t('direction.q.title')}</h2>
            <p className="text-sm text-muted-foreground">{answered ? t('direction.q.ready') : t('direction.q.hint')}</p>
            <div className="flex items-center gap-3" aria-hidden="true">
              <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${(done / Math.max(1, questions.length)) * 100}%` }} />
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">{t('direction.q.progress', { done, total: questions.length })}</span>
            </div>
          </div>
          {questions.map((q, i) => (
            <fieldset key={q.id} className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-4 min-w-0">
              <legend className="sr-only">{q.q}</legend>
              <p className="flex items-start gap-3 text-base font-medium text-foreground">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">{i + 1}</span>
                <span className="min-w-0">
                  {q.key && <span className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-primary">{t('direction.q.key')}</span>}
                  {q.q}
                </span>
              </p>
              {q.why && <p className="text-xs text-muted-foreground -mt-1 ml-9">{q.why}</p>}
              {q.kind === 'data' ? (
                <div className="flex flex-col gap-2.5">
                  <input
                    type="text"
                    value={picks[i]?.pick === OTHER ? picks[i].text : ''}
                    maxLength={300}
                    aria-label={q.q}
                    onChange={(e) => setPick(i, { pick: e.target.value.trim() ? OTHER : null, text: e.target.value })}
                    placeholder={t('direction.q.dataPlaceholder')}
                    className="rounded-lg border border-border bg-background px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3 text-sm text-foreground cursor-pointer transition-colors hover:border-primary/60 has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary">
                    <input type="radio" name={q.id} checked={picks[i]?.pick === NONE} onChange={() => setPick(i, { pick: NONE, text: '' })} className="sr-only" />
                    <span>{t('direction.q.noData')}</span>
                  </label>
                </div>
              ) : (
                <>
                {[...q.options, null].map((opt, k) => (
                  <label
                    key={k}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3 text-sm text-foreground cursor-pointer transition-colors hover:border-primary/60 has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary"
                  >
                    <input type="radio" name={q.id} checked={picks[i]?.pick === k} onChange={() => setPick(i, { pick: k })} className="sr-only" />
                    <span>{opt ?? t('direction.q.other')}</span>
                    {k === 0 && (
                      <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide rounded-full bg-primary/15 text-primary px-2 py-0.5">
                        {t('direction.recommended')}
                      </span>
                    )}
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
                    className="rounded-lg border border-border bg-background px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  />
                )}
                </>
              )}
            </fieldset>
          ))}
        </div>
      </div>
      <div className="fixed bottom-0 inset-x-0 border-t border-border bg-background/90 backdrop-blur px-4 py-3">
        <div className="mx-auto max-w-4xl flex justify-end">
          <button
            type="button"
            disabled={!answered || sent}
            onClick={() => { setSent(true); onDone(answers); }}
            className="nebu-cta px-6 py-2.5 rounded-md text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('direction.q.continue')} →
          </button>
        </div>
      </div>
    </div>
  );
}
